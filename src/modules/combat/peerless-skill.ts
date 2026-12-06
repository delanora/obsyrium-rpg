import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import {
  getMulticlassFeatures,
  normalizeClassEntries,
} from "../shared/classes.js";
import { characterClassAdjustments } from "../characters/characters.dto.js";
import { spendBardDie } from "../characters/bard-resource.js";
import { withPostRollDie } from "../effects/inspiration-consumption.js";
import type { DiceRollDto } from "../dice/dice.dto.js";
import type { CombatActor } from "./combat.service.js";
import { finalizeRequestedTest } from "./requested-tests.service.js";
import { deferCuttingWordsTest } from "./cutting-words-tests.js";
export function hasPeerless(
  row: { classes: unknown; classState: unknown } & Parameters<
    typeof characterClassAdjustments
  >[0],
) {
  return (
    getMulticlassFeatures(normalizeClassEntries(row.classes)).some(
      (f) => f.id === "peerless-skill",
    ) &&
    !!characterClassAdjustments(row).resources.find(
      (r) => r.id === "bardic-inspiration" && r.remaining > 0,
    )
  );
}
export async function mayPeerless(
  db: Prisma.TransactionClient,
  id: string,
  roll: DiceRollDto,
) {
  const request = await db.combatTestRequest.findUniqueOrThrow({
    where: { id },
    include: { combatant: { include: { character: true } } },
  });
  return (
    request.kind !== "save" &&
    !roll.autoFail &&
    !roll.isPrivate &&
    !!request.combatant.character &&
    hasPeerless(request.combatant.character)
  );
}
export async function deferPeerless(
  db: Prisma.TransactionClient,
  id: string,
  roll: DiceRollDto,
) {
  if (!(await mayPeerless(db, id, roll))) return null;
  const pending = {
    ...roll,
    inspirationPending: false,
    peerlessQueued: false,
    peerlessPending: true,
  };
  await db.combatTestRequest.update({
    where: { id },
    data: {
      result: pending as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  return pending;
}
export async function decidePeerless(
  actor: CombatActor,
  combatId: string,
  id: string,
  input: {
    expectedVersion: number;
    expectedTestVersion: number;
    operationId: string;
    useInspiration: boolean;
  },
) {
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        actor: actor.userId,
        id,
        combatId,
        use: input.useInspiration,
      }),
    )
    .digest("hex");
  const result = await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM combats WHERE id=${combatId} FOR UPDATE`;
    const request = await db.combatTestRequest.findUniqueOrThrow({
        where: { id },
        include: { combat: true, combatant: { include: { character: true } } },
      }),
      row = request.combatant.character;
    if (request.combatId !== combatId || !row || row.userId !== actor.userId)
      throw new HttpError(
        "A decisão pertence ao dono do Bardo.",
        403,
        "FORBIDDEN",
      );
    const key = {
        characterId_operationId: {
          characterId: row.id,
          operationId: input.operationId,
        },
      },
      old = await db.characterOperation.findUnique({ where: key });
    if (old) {
      if (
        old.type !== "peerless-skill-decision" ||
        old.requestFingerprint !== fingerprint
      )
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      if (request.status === "cancelled")
        throw new HttpError("Teste cancelado.", 409, "CONFLICT");
      return { ...(old.result as object), replayed: true, characterId: row.id };
    }
    const pending = request.result as unknown as DiceRollDto;
    if (
      request.status !== "pending" ||
      request.version !== input.expectedTestVersion ||
      request.combat.status !== "ACTIVE" ||
      !pending?.peerlessPending ||
      row.version !== input.expectedVersion
    )
      throw new HttpError("O teste ou a ficha mudou.", 409, "CONFLICT");
    let roll = { ...pending, peerlessPending: false, peerlessQueued: false };
    if (input.useInspiration) {
      if (!hasPeerless(row))
        throw new HttpError(
          "Perícia Inigualável indisponível.",
          409,
          "FEATURE_NOT_AVAILABLE",
        );
      const die = await spendBardDie(db, row.id, input.expectedVersion);
      roll = withPostRollDie(roll, {
        ...die,
        sign: 1,
        label: "Perícia Inigualável",
      }) as typeof roll;
    }
    const final =
      (await deferCuttingWordsTest(db, id, roll, actor)) ??
      (await finalizeRequestedTest(db, id, roll));
    await db.combat.update({
      where: { id: combatId },
      data: { version: { increment: 1 } },
    });
    await db.characterOperation.create({
      data: {
        characterId: row.id,
        operationId: input.operationId,
        type: "peerless-skill-decision",
        requestFingerprint: fingerprint,
        result: { roll: final } as unknown as Prisma.InputJsonValue,
      },
    });
    return { roll: final, replayed: false, characterId: row.id };
  });
  if (!result.replayed) {
    const { publishCharacter, emitCombat, loadCombatById } = await import(
      "./combat.service.js"
    );
    const { toCombatDto } = await import("./combat.dto.js");
    const { ServerEvents } = await import("../../realtime/events.js");
    await publishCharacter(result.characterId);
    emitCombat(
      ServerEvents.COMBAT_UPDATED,
      toCombatDto(await loadCombatById(combatId), "MASTER"),
    );
    if ("roll" in result) {
      const roll = result.roll as DiceRollDto;
      if (!roll.indomitablePending && !roll.cuttingWordsPending && !roll.cuttingWordsQueued) {
        const { publishFinalRequestedRoll } = await import(
          "../dice/dice.service.js"
        );
        publishFinalRequestedRoll(roll);
      }
    }
  }
  return result;
}

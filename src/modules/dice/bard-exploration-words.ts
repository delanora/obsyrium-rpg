import { z } from "zod";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { bardStateOf } from "../shared/bard-state.js";
import {
  deriveConditionEffects,
  mechanicalStateOf,
} from "../shared/conditions.js";
import {
  normalizeClassEntries,
  getMulticlassFeatures,
  normalizeClassState,
} from "../shared/classes.js";
import { characterClassAdjustments } from "../characters/characters.dto.js";
import { spendBardDie } from "../characters/bard-resource.js";
import { withPostRollDie } from "../effects/inspiration-consumption.js";
import { loadEntity } from "../mechanical/mechanical.service.js";
import { publishCharacter } from "../combat/combat.service.js";
import {
  bardEntitySignature,
  lockBardEntity,
  writeBardState,
} from "./bard-free-rolls.js";
import type { DiceActor } from "./dice.service.js";
import type { DiceRollDto } from "./dice.dto.js";
const KIND = "bard-exploration-words";
const reference = z
  .object({
    storage: z.enum(["character", "mechanical"]),
    id: z.string().min(1),
  })
  .strict();
export const openExplorationWordsSchema = z
  .object({
    reference,
    bardId: z.string().min(1),
    expectedBardVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    confirmation: z
      .object({
        beforeVerdict: z.literal(true),
        canSee: z.literal(true),
        canHear: z.literal(true),
        withinRange: z.literal(true),
        notCharmImmune: z.literal(true),
        reactionAvailable: z.literal(true),
      })
      .strict(),
  })
  .strict();
export const decideExplorationWordsSchema = z
  .object({
    id: z.string().min(1),
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    action: z.enum(["use", "decline", "cancel"]),
  })
  .strict();
export const resetExplorationReactionSchema = z
  .object({
    bardId: z.string().min(1),
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    confirmNewReaction: z.literal(true),
  })
  .strict();
type Snapshot = {
  status: "pending" | "used" | "declined" | "cancelled";
  reference: z.infer<typeof reference>;
  entity: { kind: "character" | "creature" | "combatant"; id: string };
  bardId: string;
  bardSignature: string;
  sourceSignature: string;
  roll: DiceRollDto;
};
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function receipt(
  db: Prisma.TransactionClient,
  ref: z.infer<typeof reference>,
) {
  if (ref.storage === "character") {
    const row = await db.characterOperation.findUnique({
      where: { id: ref.id },
    });
    if (!row || row.type !== "bard-roll-start")
      throw new HttpError("Rolagem indisponível.", 404);
    return {
      entity: { kind: "character" as const, id: row.characterId },
      data: row.result as unknown as { roll: DiceRollDto; cancelled?: boolean },
    };
  }
  const row = await db.mechanicalOperation.findUnique({
      where: { id: ref.id },
    }),
    data = row?.snapshot as unknown as {
      kind?: string;
      roll: DiceRollDto;
      cancelled?: boolean;
    } | null;
  if (
    !row ||
    data?.kind !== "bard-free-start" ||
    !["character", "creature", "combatant"].includes(row.entityKind)
  )
    throw new HttpError("Rolagem indisponível.", 404);
  return {
    entity: {
      kind: row.entityKind as Snapshot["entity"]["kind"],
      id: row.entityId,
    },
    data,
  };
}
function bardEligible(
  row: Parameters<typeof characterClassAdjustments>[0] & {
    mechanicalState: unknown;
    hpCurrent: number;
  },
) {
  const state = mechanicalStateOf(row.mechanicalState),
    senses = deriveConditionEffects(state);
  return (
    getMulticlassFeatures(normalizeClassEntries(row.classes)).some(
      (f) => f.id === "cutting-words",
    ) &&
    row.hpCurrent > 0 &&
    !senses.incapacitated &&
    !bardStateOf(state.bard).soundBlocked &&
    !!characterClassAdjustments(row).resources.find(
      (r) => r.id === "bardic-inspiration" && r.remaining > 0,
    )
  );
}
export async function explorationWordsOptions(actor: DiceActor) {
  const invites = await prisma.effectOperation.findMany({
      where: { kind: KIND, snapshot: { path: ["status"], equals: "pending" } },
      orderBy: { createdAt: "asc" },
    }),
    pending = [];
  for (const invite of invites) {
    const s = invite.snapshot as unknown as Snapshot,
      bard = await prisma.character.findUnique({ where: { id: s.bardId } });
    if (!bard || (actor.role !== "MASTER" && bard.userId !== actor.userId))
      continue;
    pending.push({
      id: invite.id,
      bardId: bard.id,
      bardName: bard.name,
      version: bard.version,
      canUse: bard.userId === actor.userId,
      canCancel: actor.role === "MASTER",
      privateRoll: s.roll.isPrivate,
      label: s.roll.isPrivate
        ? "Teste reservado autorizado pelo Mestre"
        : s.roll.label,
      total: s.roll.isPrivate ? null : s.roll.total,
      natural: s.roll.isPrivate
        ? null
        : (s.roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value ??
          null),
    });
  }
  if (actor.role !== "MASTER") return { pending, bards: [], rolls: [] };
  const bards = (await prisma.character.findMany())
    .filter(
      (row) =>
        bardEligible(row) ||
        bardStateOf(mechanicalStateOf(row.mechanicalState).bard)
          .explorationReactionUsed,
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      version: row.version,
      reactionUsed: bardStateOf(mechanicalStateOf(row.mechanicalState).bard)
        .explorationReactionUsed,
    }));
  const own = await prisma.characterOperation.findMany({
      where: { type: "bard-roll-start" },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    generic = await prisma.mechanicalOperation.findMany({
      where: { snapshot: { path: ["kind"], equals: "bard-free-start" } },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
  const rolls = [
    ...own.map((row) => ({
      reference: { storage: "character" as const, id: row.id },
      data: row.result as unknown as { roll: DiceRollDto; cancelled?: boolean },
    })),
    ...generic.map((row) => ({
      reference: { storage: "mechanical" as const, id: row.id },
      data: row.snapshot as unknown as {
        roll: DiceRollDto;
        cancelled?: boolean;
      },
    })),
  ]
    .filter(
      (x) =>
        x.data.roll?.kind === "skill" &&
        !x.data.roll.bardRollPending &&
        !x.data.cancelled,
    )
    .map((x) => ({
      reference: x.reference,
      id: x.data.roll.id,
      label: x.data.roll.label,
      name: x.data.roll.actorName,
      total: x.data.roll.total,
      privateRoll: x.data.roll.isPrivate,
    }));
  return { pending, bards, rolls };
}
export async function openExplorationWords(
  actor: DiceActor,
  input: z.infer<typeof openExplorationWordsSchema>,
) {
  if (actor.role !== "MASTER")
    throw new HttpError(
      "Somente o Mestre abre a oportunidade.",
      403,
      "FORBIDDEN",
    );
  const hash = fingerprint({ kind: KIND, actor: actor.userId, input });
  const result = await prisma.$transaction(async (db) => {
    const old = await db.effectOperation.findUnique({
      where: { operationId: input.operationId },
    });
    if (old) {
      if (old.kind !== KIND || old.fingerprint !== hash)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return { id: old.id, replayed: true };
    }
    const saved = await receipt(db, input.reference);
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"bard-exploration-words"}))`;
    const replayNow = await db.effectOperation.findUnique({
      where: { operationId: input.operationId },
    });
    if (replayNow) {
      if (replayNow.kind !== KIND || replayNow.fingerprint !== hash)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return { id: replayNow.id, replayed: true };
    }
    await lockBardEntity(db, saved.entity);
    await lockBardEntity(db, { kind: "character", id: input.bardId });
    const fresh = await receipt(db, input.reference),
      roll = fresh.data.roll,
      bard = await db.character.findUniqueOrThrow({
        where: { id: input.bardId },
      }),
      source = await loadEntity(fresh.entity, db),
      performer = await loadEntity({ kind: "character", id: bard.id }, db);
    if (
      source.combat ||
      performer.combat ||
      (fresh.entity.kind === "creature" &&
        (await db.combatant.count({
          where: {
            creatureId: fresh.entity.id,
            combat: { status: { in: ["ACTIVE", "PENDING_INITIATIVE"] } },
          },
        })))
    )
      throw new HttpError(
        "Use o fluxo de decisões do combate.",
        409,
        "FEATURE_COMBAT_REQUIRED",
      );
    if (
      fresh.data.cancelled ||
      roll.kind !== "skill" ||
      roll.autoFail ||
      roll.bardRollPending ||
      roll.inspirationPending ||
      roll.peerlessPending
    )
      throw new HttpError(
        "Conclua as decisões próprias ou escolha um teste de habilidade.",
        409,
        "CONFLICT",
      );
    if (
      bard.version !== input.expectedBardVersion ||
      !bardEligible(bard) ||
      bardStateOf(performer.state.bard).explorationReactionUsed ||
      deriveConditionEffects(source.state).hearingChecksAutoFail
    )
      throw new HttpError(
        "Bardo, Reação ou audição indisponível.",
        409,
        "CUTTING_WORDS_UNAVAILABLE",
      );
    const offered = await db.effectOperation.findMany({
      where: {
        kind: KIND,
        snapshot: { path: ["roll", "id"], equals: roll.id },
      },
    });
    if (
      offered.some((row) => {
        const s = row.snapshot as unknown as Snapshot;
        return s.status === "pending" || s.bardId === bard.id;
      })
    )
      throw new HttpError(
        "O teste já tem esta oportunidade ou aguarda outra decisão.",
        409,
        "CONFLICT",
      );
    const snapshot: Snapshot = {
      status: "pending",
      reference: input.reference,
      entity: fresh.entity,
      bardId: bard.id,
      bardSignature: await bardEntitySignature(db, {
        kind: "character",
        id: bard.id,
      }),
      sourceSignature: await bardEntitySignature(db, fresh.entity),
      roll,
    };
    const created = await db.effectOperation.create({
      data: {
        operationId: input.operationId,
        kind: KIND,
        fingerprint: hash,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    return { id: created.id, replayed: false };
  });
  return result;
}
export async function decideExplorationWords(
  actor: DiceActor,
  input: z.infer<typeof decideExplorationWordsSchema>,
) {
  const hash = fingerprint({
    kind: KIND + "-decision",
    actor: actor.userId,
    input,
  });
  const result = await prisma.$transaction(async (db) => {
    const invite = await db.effectOperation.findUniqueOrThrow({
        where: { id: input.id },
      }),
      s = invite.snapshot as unknown as Snapshot;
    if (invite.kind !== KIND)
      throw new HttpError("Oportunidade indisponível.", 404);
    const bard = await db.character.findUniqueOrThrow({
      where: { id: s.bardId },
    });
    if (
      input.action === "cancel"
        ? actor.role !== "MASTER"
        : bard.userId !== actor.userId
    )
      throw new HttpError(
        "Somente o Bardo decide; o Mestre pode cancelar.",
        403,
        "FORBIDDEN",
      );
    const old = await db.effectOperation.findUnique({
      where: { operationId: input.operationId },
    });
    if (old) {
      if (old.kind !== KIND + "-decision" || old.fingerprint !== hash)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        ...(old.snapshot as unknown as {
          roll: DiceRollDto;
          privateRoll: boolean;
          bardId: string;
        }),
        replayed: true,
      };
    }
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"bard-exploration-words"}))`;
    await lockBardEntity(db, s.entity);
    await lockBardEntity(db, { kind: "character", id: s.bardId });
    const replayNow = await db.effectOperation.findUnique({
      where: { operationId: input.operationId },
    });
    if (replayNow) {
      if (
        replayNow.kind !== KIND + "-decision" ||
        replayNow.fingerprint !== hash
      )
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        ...(replayNow.snapshot as unknown as {
          roll: DiceRollDto;
          privateRoll: boolean;
          bardId: string;
        }),
        replayed: true,
      };
    }
    const current = (
        await db.effectOperation.findUniqueOrThrow({ where: { id: input.id } })
      ).snapshot as unknown as Snapshot,
      loaded = await loadEntity({ kind: "character", id: s.bardId }, db),
      row = await db.character.findUniqueOrThrow({ where: { id: s.bardId } }),
      source = await loadEntity(s.entity, db);
    if (
      current.status !== "pending" ||
      loaded.version !== input.expectedVersion
    )
      throw new HttpError("Oportunidade ou ficha mudou.", 409, "CONFLICT");
    let roll = s.roll;
    if (input.action === "use") {
      if (
        source.combat ||
        loaded.combat ||
        !bardEligible(row) ||
        bardStateOf(loaded.state.bard).explorationReactionUsed ||
        s.bardSignature !==
          (await bardEntitySignature(db, { kind: "character", id: row.id })) ||
        s.sourceSignature !== (await bardEntitySignature(db, s.entity))
      )
        throw new HttpError(
          "Contexto mudou; o Bardo pode recusar ou o Mestre cancelar.",
          409,
          "CONFLICT",
        );
      const die = await spendBardDie(db, row.id, row.version);
      roll = withPostRollDie(roll, {
        ...die,
        sign: -1,
        label: "Palavras de Interrupção",
      });
      const fresh = await loadEntity({ kind: "character", id: row.id }, db),
        state = mechanicalStateOf(fresh.state);
      state.bard = {
        ...bardStateOf(state.bard),
        explorationReactionUsed: true,
      };
      await writeBardState(db, fresh, state);
      if (s.entity.kind === "character") {
        const originals = await db.characterOperation.findMany({
          where: {
            characterId: s.entity.id,
            type: { in: ["bard-roll-start", "bard-roll-decision"] },
            result: { path: ["roll", "id"], equals: roll.id },
          },
        });
        for (const original of originals)
          await db.characterOperation.update({
            where: { id: original.id },
            data: {
              result: {
                ...(original.result as object),
                roll,
              } as unknown as Prisma.InputJsonValue,
            },
          });
      }
      const originals = await db.mechanicalOperation.findMany({
        where: {
          entityKind: s.entity.kind,
          entityId: s.entity.id,
          snapshot: { path: ["roll", "id"], equals: roll.id },
        },
      });
      for (const original of originals)
        await db.mechanicalOperation.update({
          where: { id: original.id },
          data: {
            snapshot: {
              ...(original.snapshot as object),
              roll,
            } as unknown as Prisma.InputJsonValue,
          },
        });
    }
    await db.effectOperation.update({
      where: { id: invite.id },
      data: {
        snapshot: {
          ...s,
          status:
            input.action === "use"
              ? "used"
              : input.action === "decline"
                ? "declined"
                : "cancelled",
          roll,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    const snapshot = { roll, privateRoll: roll.isPrivate, bardId: row.id };
    await db.effectOperation.create({
      data: {
        operationId: input.operationId,
        kind: KIND + "-decision",
        fingerprint: hash,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    return { ...snapshot, replayed: false };
  });
  if (!result.replayed) {
    await publishCharacter(result.bardId);
    if (input.action === "use")
      (await import("./dice.service.js")).publishFinalRequestedRoll(
        result.roll,
      );
  }
  return {
    replayed: result.replayed,
    roll: result.privateRoll && actor.role !== "MASTER" ? null : result.roll,
  };
}
export async function resetExplorationReaction(
  actor: DiceActor,
  input: z.infer<typeof resetExplorationReactionSchema>,
) {
  if (actor.role !== "MASTER")
    throw new HttpError(
      "Somente o Mestre confirma a renovação.",
      403,
      "FORBIDDEN",
    );
  const hash = fingerprint({
    kind: KIND + "-reset",
    actor: actor.userId,
    input,
  });
  const result = await prisma.$transaction(async (db) => {
    await lockBardEntity(db, { kind: "character", id: input.bardId });
    const key = {
        characterId_operationId: {
          characterId: input.bardId,
          operationId: input.operationId,
        },
      },
      old = await db.characterOperation.findUnique({ where: key });
    if (old) {
      if (old.type !== KIND + "-reset" || old.requestFingerprint !== hash)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return { replayed: true };
    }
    const loaded = await loadEntity(
      { kind: "character", id: input.bardId },
      db,
    );
    if (loaded.combat || loaded.version !== input.expectedVersion)
      throw new HttpError(
        "Confirme fora de combate e atualize a versão.",
        409,
        "CONFLICT",
      );
    const state = mechanicalStateOf(loaded.state);
    state.bard = { ...bardStateOf(state.bard), explorationReactionUsed: false };
    await writeBardState(db, loaded, state);
    await db.characterOperation.create({
      data: {
        characterId: input.bardId,
        operationId: input.operationId,
        type: KIND + "-reset",
        requestFingerprint: hash,
        result: { reset: true },
      },
    });
    return { replayed: false };
  });
  if (!result.replayed) await publishCharacter(input.bardId);
  return result;
}

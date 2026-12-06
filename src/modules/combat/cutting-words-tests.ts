import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import type { DiceRollDto } from "../dice/dice.dto.js";
import {
  loadCombatById,
  runCombatOperation,
  publishCharacter,
  type CombatActor,
} from "./combat.service.js";
import {
  toCombatDto,
  hideMasterPrivateState,
  type CombatSourced,
  type CombatDto,
} from "./combat.dto.js";
import {
  cuttingWordsFacts,
  commitCuttingWords,
  hasCuttingWordsCandidate,
  openCuttingWords,
  type CuttingWordsCardDto,
  type wordsDecisionSchema,
} from "./cutting-words.service.js";
import { withPostRollDie } from "../effects/inspiration-consumption.js";
import { weaponTargetHash } from "./weapon-inspiration.js";
import { bardicInspirationDie } from "../effects/definitions/bardic-inspiration.js";
import { appendCombatJournal } from "./combat-journal.js";
import { finalizeRequestedTest } from "./requested-tests.service.js";
import { pendingWordsTest } from "./cutting-words-checkpoint.js";
async function context(
  db: Prisma.TransactionClient,
  requestId: string,
  roll: DiceRollDto,
) {
  const request = await db.combatTestRequest.findUniqueOrThrow({
    where: { id: requestId },
  });
  if (
    request.kind === "save" ||
    request.status !== "pending" ||
    (roll.isPrivate && !roll.masterOpenedWords) ||
    roll.autoFail
  )
    return null;
  const combat = await loadCombatById(request.combatId, db),
    roller = combat.combatants.find((u) => u.id === request.combatantId);
  if (!roller || !hasCuttingWordsCandidate(combat, roller.id)) return null;
  return { request, combat, roller };
}
export async function mayQueueCuttingWordsTest(
  db: Prisma.TransactionClient,
  requestId: string,
  roll: DiceRollDto,
) {
  return !!(await context(db, requestId, roll));
}
/** O d20 permanece na solicitação original; a fila usa as Reações canônicas. */
export async function deferCuttingWordsTest(
  db: Prisma.TransactionClient,
  requestId: string,
  roll: DiceRollDto,
  actor: CombatActor,
): Promise<DiceRollDto | null> {
  const ctx = await context(db, requestId, roll);
  if (!ctx) return null;
  const { request, combat, roller } = ctx;
  if (
    !(await openCuttingWords(
      db,
      combat,
      roller.id,
      request.id,
      { actor },
      {
        testRequestId: request.id,
        sourceHash: weaponTargetHash(roller),
        turnSequence: combat.turnSequence ?? 0,
      },
    ))
  )
    return null;
  const pending = {
    ...roll,
    inspirationPending: false,
    cuttingWordsQueued: false,
    cuttingWordsPending: true,
  };
  const changed = await db.combatTestRequest.updateMany({
    where: { id: request.id, version: request.version, status: "pending" },
    data: {
      result: pending as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new HttpError("O teste mudou.", 409, "CONFLICT");
  return pending;
}
function rows(
  db: Prisma.TransactionClient | typeof prisma,
  combatId: string,
  requestId: string,
) {
  return db.reactionOpportunity.findMany({
    where: {
      combatId,
      kind: "cutting-words",
      status: "pending",
      resolution: { path: ["testRequestId"], equals: requestId },
    },
    orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
  });
}
export async function cuttingWordsTestCard(
  actor: CombatActor,
  combat: CombatSourced,
): Promise<CuttingWordsCardDto | null> {
  const request = await pendingWordsTest(prisma, combat.id);
  if (!request) return null;
  const roll = request.result as unknown as DiceRollDto;
  if (!roll.cuttingWordsPending) return null;
  const head = (await rows(prisma, combat.id, request.id))[0];
  if (!head) return null;
  const bard = combat.combatants.find((u) => u.id === head.reactorCombatantId),
    roller = combat.combatants.find((u) => u.id === request.combatantId);
  if (
    !bard?.character ||
    !roller ||
    (actor.role !== "MASTER" && head.reactorUserId !== actor.userId)
  )
    return null;
  const f = cuttingWordsFacts(combat, bard, roller);
  return {
    id: head.id,
    operationId: request.id,
    combatId: combat.id,
    combatVersion: combat.version,
    characterId: bard.character.id,
    characterVersion: bard.character.version,
    name: bard.name,
    ownerUserId: head.reactorUserId,
    rollerName: roller.name,
    attackName: roll.isPrivate
      ? "Rolagem reservada autorizada pelo Mestre"
      : roll.label,
    privateRoll: !!roll.isPrivate,
    total: roll.isPrivate ? null : roll.total,
    natural: roll.isPrivate
      ? null
      : (roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value ?? 0),
    sides: bardicInspirationDie(f.level),
    canUse:
      head.reactorUserId === actor.userId &&
      head.visibilityStatus === "known-visible" &&
      !f.blocked,
    canDecline: head.reactorUserId === actor.userId || actor.role === "MASTER",
    canConfirm:
      actor.role === "MASTER" && head.visibilityStatus !== "known-visible",
    canCancel: actor.role === "MASTER",
    needsConfirmation: head.visibilityStatus !== "known-visible",
    context: "check",
  };
}
export async function decideCuttingWordsTest(
  actor: CombatActor,
  combatId: string,
  rowId: string,
  input: z.infer<typeof wordsDecisionSchema>,
) {
  const seed = await prisma.reactionOpportunity.findUnique({
      where: { id: rowId },
    }),
    meta = seed?.resolution as { testRequestId?: string } | null;
  if (
    !seed ||
    seed.kind !== "cutting-words" ||
    seed.combatId !== combatId ||
    !meta?.testRequestId
  )
    throw new HttpError("Reação não encontrada.", 404);
  if (
    (input.action === "use" && seed.reactorUserId !== actor.userId) ||
    (input.action === "decline" &&
      actor.role !== "MASTER" &&
      seed.reactorUserId !== actor.userId) ||
    (["confirm", "cancel"].includes(input.action) && actor.role !== "MASTER")
  )
    throw new HttpError(
      "Esta decisão pertence ao Bardo ou ao Mestre indicado.",
      403,
      "FORBIDDEN",
    );
  let changedCharacter: string | null = null;
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    rowId,
    action: input.action,
    applies: input.applies,
    characterVersion: input.expectedVersion,
  };
  const outcome = await runCombatOperation<{
    combat: CombatDto;
    roll: DiceRollDto | null;
  }>(
    actor,
    operationInput,
    "cutting-words-test-decision",
    async (db, combat) => {
      const request = await db.combatTestRequest.findUniqueOrThrow({
          where: { id: meta.testRequestId! },
        }),
        roll = request.result as unknown as DiceRollDto;
      const pending = await rows(db, combatId, request.id),
        head = pending[0];
      if (
        request.combatId !== combatId ||
        request.status !== "pending" ||
        !roll?.cuttingWordsPending ||
        head?.id !== rowId
      )
        throw new HttpError("A fila do teste mudou.", 409, "CONFLICT");
      if (input.action === "cancel") {
        await db.combatTestRequest.update({
          where: { id: request.id },
          data: { status: "cancelled", version: { increment: 1 } },
        });
        await db.reactionOpportunity.updateMany({
          where: { id: { in: pending.map((r) => r.id) } },
          data: { status: "cancelled", resolvedAt: new Date() },
        });
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          roll: null as DiceRollDto | null,
        };
      }
      const bard = combat.combatants.find(
          (u) => u.id === head.reactorCombatantId,
        ),
        roller = combat.combatants.find((u) => u.id === request.combatantId);
      const evidence = head.resolution as {
        sourceHash?: string;
        turnSequence?: number;
      };
      if (
        !bard ||
        !roller ||
        evidence.turnSequence !== (combat.turnSequence ?? 0) ||
        weaponTargetHash(roller) !== evidence.sourceHash
      )
        throw new HttpError(
          "O contexto do teste mudou; o Mestre pode cancelá-lo.",
          409,
          "ATTACK_CONTEXT_CHANGED",
        );
      const f = cuttingWordsFacts(combat, bard, roller);
      if (input.action === "confirm") {
        if (input.applies === undefined || (input.applies && f.blocked))
          throw new HttpError(
            "Um fato comprovado impede esta confirmação.",
            409,
            "CUTTING_WORDS_UNAVAILABLE",
          );
        await db.reactionOpportunity.update({
          where: { id: head.id },
          data: {
            visibilityStatus: input.applies ? "known-visible" : "unknown",
            visibilityConfirmedBy: actor.userId,
          },
        });
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          roll: null as DiceRollDto | null,
        };
      }
      let modified = roll;
      if (input.action === "use") {
        if (head.visibilityStatus !== "known-visible" || f.blocked)
          throw new HttpError(
            "O Mestre precisa confirmar a elegibilidade.",
            409,
            "CUTTING_WORDS_UNAVAILABLE",
          );
        const die = await commitCuttingWords(
          db,
          bard,
          f,
          input.expectedVersion,
        );
        changedCharacter = die.characterId;
        modified = withPostRollDie(roll, {
          sides: die.sides,
          value: die.value,
          sign: -1,
          label: "Palavras de Interrupção",
        });
        await appendCombatJournal(
          {
            combatId,
            actorName: bard.name,
            action: "cutting-words",
            message: `Palavras de Interrupção: d${die.sides} = ${die.value}; subtrai do teste, antes do veredito.`,
          },
          db,
        );
      }
      await db.reactionOpportunity.update({
        where: { id: head.id },
        data: {
          status: input.action === "use" ? "resolved" : "declined",
          resolvedAt: new Date(),
        },
      });
      if (pending.length > 1) {
        const fresh = await loadCombatById(combatId, db),
          source = fresh.combatants.find((u) => u.id === roller.id)!;
        for (const next of pending.slice(1))
          await db.reactionOpportunity.update({
            where: { id: next.id },
            data: {
              resolution: {
                ...(next.resolution as object),
                sourceHash: weaponTargetHash(source),
              } as Prisma.InputJsonValue,
            },
          });
        await db.combatTestRequest.update({
          where: { id: request.id },
          data: {
            result: modified as unknown as Prisma.InputJsonValue,
            version: { increment: 1 },
          },
        });
        return {
          combat: toCombatDto(fresh, "MASTER"),
          roll: null as DiceRollDto | null,
        };
      }
      const final = await finalizeRequestedTest(db, request.id, modified);
      return {
        combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
        roll: final as DiceRollDto | null,
      };
    },
  );
  if (!outcome.replayed) {
    if (changedCharacter) await publishCharacter(changedCharacter);
    if (outcome.roll && !outcome.roll.indomitablePending) {
      const { publishFinalRequestedRoll } = await import(
        "../dice/dice.service.js"
      );
      publishFinalRequestedRoll(outcome.roll);
    }
  }
  return actor.role === "MASTER"
    ? outcome
    : {
        ...outcome,
        roll: outcome.roll?.isPrivate ? null : outcome.roll,
        combat: hideMasterPrivateState(outcome.combat),
      };
}

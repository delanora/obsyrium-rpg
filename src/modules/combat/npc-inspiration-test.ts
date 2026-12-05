import type { z } from "zod";
import type { DiceRollDto } from "../dice/dice.dto.js";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import {
  runCombatOperation,
  loadCombatById,
  type CombatActor,
} from "./combat.service.js";
import { toCombatDto } from "./combat.dto.js";
import { consumeEntityInspirationForRoll } from "../effects/inspiration-consumption.js";
import { publishEffects } from "../effects/effects.service.js";
import type {
  inspirationDecisionSchema,
  InspirationRoll,
} from "./requested-test-inspiration.js";
import { deferCuttingWordsTest } from "./cutting-words-tests.js";
import { finalizeRequestedTest } from "./requested-tests.service.js";
/** O Mestre decide pelo NPC; consentimento de personagem continua exclusivo do dono. */
export async function decideNpcTestInspiration(
  actor: CombatActor,
  combatId: string,
  requestId: string,
  input: z.infer<typeof inspirationDecisionSchema>,
) {
  if (actor.role !== "MASTER")
    throw new HttpError("Somente o Mestre decide pelo NPC.", 403, "FORBIDDEN");
  let entityId: string | null = null;
  if (input.expectedCombatVersion === undefined)
    throw new HttpError(
      "Informe a versão do combate.",
      400,
      "VALIDATION_ERROR",
    );
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    requestId,
    useInspiration: input.useInspiration,
    unitVersion: input.expectedVersion,
    testVersion: input.expectedTestVersion,
  };
  const result = await runCombatOperation(
    actor,
    operationInput,
    "npc-inspiration-test-decision",
    async (db, combat) => {
      const request = await db.combatTestRequest.findUniqueOrThrow({
          where: { id: requestId },
          include: { combatant: true },
        }),
        unit = request.combatant;
      if (
        request.combatId !== combatId ||
        unit.characterId ||
        request.status !== "pending" ||
        request.version !== input.expectedTestVersion ||
        unit.mechanicalVersion !== input.expectedVersion
      )
        throw new HttpError("O teste ou NPC mudou.", 409, "CONFLICT");
      const pending = request.result as InspirationRoll | null;
      if (!pending?.inspirationPending || !pending.inspiration)
        throw new HttpError("Não existe decisão pendente.", 409, "CONFLICT");
      let roll: DiceRollDto = { ...pending, inspirationPending: false };
      delete (roll as Partial<InspirationRoll>).inspiration;
      if (input.useInspiration)
        roll = (await consumeEntityInspirationForRoll(
          db,
          { kind: "combatant", id: unit.id },
          input.expectedVersion,
          pending.inspiration.effectId,
          roll,
        )) as InspirationRoll;
      roll =
        (await deferCuttingWordsTest(db, request.id, roll, actor)) ??
        ((await finalizeRequestedTest(
          db,
          request.id,
          roll,
        )) as InspirationRoll);
      entityId = unit.id;
      return {
        combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
        roll,
        npcInspirationRequestId: request.id,
      };
    },
  );
  if (!result.replayed) {
    if (entityId) await publishEffects([{ kind: "combatant", id: entityId }]);
    if (!result.roll.cuttingWordsPending) {
      const { publishFinalRequestedRoll } = await import(
        "../dice/dice.service.js"
      );
      publishFinalRequestedRoll(result.roll);
    }
  }
  return { roll: result.roll, replayed: !!result.replayed };
}

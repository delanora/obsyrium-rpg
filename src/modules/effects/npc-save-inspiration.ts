import { createHash, randomUUID } from "node:crypto";
import type { PendingEffectSave, Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import type { DiceActor } from "../dice/dice.service.js";
import type { DiceRollDto } from "../dice/dice.dto.js";
import type { AbilityKey } from "../shared/dnd5e.js";
import { inspirationDecisionSchema } from "../combat/requested-test-inspiration.js";
import { saveInspirationCheckpoint } from "./save-inspiration.js";
import { consumeEntityInspirationForRoll } from "./inspiration-consumption.js";
import { loadSaveDamageSource } from "../combat/save-damage-source.js";
import {
  resolveSaveDamagePending,
  publishSaveDamageResult,
} from "../spells/execution/save-damage-resolution.js";
import {
  resolvePendingEffectSave,
  publishHoldPersonResult,
} from "./hold-person.service.js";
import { publishEffects } from "./effects.service.js";
import { journalSpellSaveOutcome } from "../combat/resolution-requests.js";

/** O recibo pertence ao combate; reutiliza os mesmos finalizadores de efeito/dano. */
export async function decideNpcEffectInspiration(
  actor: DiceActor,
  seed: PendingEffectSave,
  input: z.infer<typeof inspirationDecisionSchema>,
) {
  if (actor.role !== "MASTER")
    throw new HttpError("Somente o Mestre decide pelo NPC.", 403, "FORBIDDEN");
  if (input.expectedCombatVersion === undefined)
    throw new HttpError(
      "Informe a versão do combate.",
      400,
      "VALIDATION_ERROR",
    );
  const unit = await prisma.combatant.findUnique({
    where: { id: seed.targetEntityId },
  });
  if (!unit || unit.characterId) throw new HttpError("NPC indisponível.", 404);
  const target = { kind: "combatant" as const, id: unit.id };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ actor: actor.userId, pendingId: seed.id, input }))
    .digest("hex");
  const outcome = await prisma.$transaction(
    async (db) => {
      await db.$queryRaw`SELECT id FROM combats WHERE id=${unit.combatId} FOR UPDATE`;
      const key = {
        combatId_operationId: {
          combatId: unit.combatId,
          operationId: input.operationId,
        },
      };
      const previous = await db.combatOperation.findUnique({ where: key });
      if (previous) {
        if (
          (previous.snapshot as {kind?:string}|null)?.kind !== "npc-inspiration-effect-save" ||
          previous.fingerprint !== fingerprint
        )
          throw new HttpError(
            "Chave reutilizada.",
            409,
            "IDEMPOTENCY_KEY_REUSED",
          );
        if (
          (
            await db.pendingEffectSave.findUniqueOrThrow({
              where: { id: seed.id },
            })
          ).status === "cancelled"
        )
          throw new HttpError("Salvaguarda cancelada.", 409, "CONFLICT");
        return {
          roll: (previous.snapshot as unknown as { roll: DiceRollDto }).roll,
          replayed: true,
          resolution: null,
          damageResolution: null,
        };
      }
      await db.$queryRaw`SELECT id FROM pending_effect_saves WHERE id=${seed.id} FOR UPDATE`;
      const row = await db.pendingEffectSave.findUniqueOrThrow({
          where: { id: seed.id },
        }),
        checkpoint = saveInspirationCheckpoint(row.resolutionSnapshot);
      const current = await db.combatant.findUniqueOrThrow({
          where: { id: unit.id },
        }),
        combat = await db.combat.findUniqueOrThrow({
          where: { id: unit.combatId },
        });
      if (
        row.status !== "pending" ||
        checkpoint?.version !== 1 ||
        checkpoint.combatId !== combat.id ||
        input.expectedTestVersion !== checkpoint.version ||
        current.mechanicalVersion !== input.expectedVersion ||
        combat.status !== "ACTIVE" ||
        combat.version !== input.expectedCombatVersion
      )
        throw new HttpError(
          "O NPC, combate ou salvaguarda mudou.",
          409,
          "CONFLICT",
        );
      let roll: DiceRollDto = {
        ...checkpoint.roll,
        id: randomUUID(),
        inspirationPending: false,
      };
      if (input.useInspiration)
        roll = await consumeEntityInspirationForRoll(
          db,
          target,
          input.expectedVersion,
          checkpoint.effectId,
          roll,
        );
      const sourceId = row.creatureAreaUseId ?? row.spellCastId,
        source = sourceId
          ? await loadSaveDamageSource(
              sourceId,
              db,
              row.creatureAreaUseId ? "creature-ability" : "spell",
            )
          : null;
      const isDamage =
        row.phase === "initial" &&
        source?.execution?.resolution.kind === "save-damage";
      const damageResolution = isDamage
        ? await resolveSaveDamagePending(
            row.id,
            roll.total,
            actor.displayName,
            {},
            db,
          )
        : null;
      const resolution = isDamage
        ? null
        : await resolvePendingEffectSave(
            row.id,
            roll.total,
            actor.displayName,
            db,
          );
      if (resolution?.replayed || damageResolution?.replayed)
        throw new HttpError("Salvaguarda já resolvida.", 409, "CONFLICT");
      await db.combat.update({
        where: { id: combat.id },
        data: { version: { increment: 1 } },
      });
      await db.combatOperation.create({
        data: {
          combatId: combat.id,
          operationId: input.operationId,
          fingerprint,
          snapshot: {kind:"npc-inspiration-effect-save", roll } as unknown as Prisma.InputJsonValue,
        },
      });
      return { roll, replayed: false, resolution, damageResolution };
    },
    { timeout: 15000 },
  );
  if (!outcome.replayed) {
    try {
      await publishEffects([target]);
      if (outcome.resolution)
        await publishHoldPersonResult(outcome.resolution, actor.displayName);
      if (outcome.damageResolution)
        await publishSaveDamageResult(outcome.damageResolution);
      const resolved = outcome.damageResolution ?? outcome.resolution!,
        damage = outcome.damageResolution?.snapshot;
      await journalSpellSaveOutcome({
        target,
        label: resolved.label,
        ability: seed.ability as AbilityKey,
        dc: seed.dc,
        total: outcome.roll.total,
        success: resolved.success,
        phase: seed.phase === "ongoing" ? "ongoing" : "initial",
        privateRoll: outcome.roll.isPrivate,
        actorName: outcome.roll.actorName,
        ...(!seed.creatureAreaUseId && damage && damage.finalDamage > 0
          ? {
              damage: {
                type: damage.damageType,
                raw: damage.rawDamage,
                afterSave: damage.damageAfterSave ?? damage.rawDamage,
                final: damage.finalDamage,
                rolls: damage.rolls,
              },
            }
          : {}),
      });
      const { publishFinalRequestedRoll } = await import(
        "../dice/dice.service.js"
      );
      publishFinalRequestedRoll(outcome.roll);
    } catch (error) {
      console.error(
        "[Inspiração] decisão NPC confirmada; falha na notificação:",
        error,
      );
    }
  }
  return { roll: outcome.roll, replayed: outcome.replayed };
}

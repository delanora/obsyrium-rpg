import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { HttpError } from "../../../lib/http-error.js";
import {
  cuttingWordsFacts,
  commitCuttingWords,
  type CuttingWordsCardDto,
  type wordsDecisionSchema,
} from "../../combat/cutting-words.service.js";
import {
  loadCombatById,
  runCombatOperation,
  publishCharacter,
  type CombatActor,
} from "../../combat/combat.service.js";
import {
  toCombatDto,
  hideMasterPrivateState,
  type CombatSourced,
} from "../../combat/combat.dto.js";
import { weaponTargetHash } from "../../combat/weapon-inspiration.js";
import { appendCombatJournal } from "../../combat/combat-journal.js";
import { bardicInspirationDie } from "../../effects/definitions/bardic-inspiration.js";
import { loadEntity } from "../../mechanical/mechanical.service.js";
import { getSpell } from "../../shared/spells/index.js";
import {
  magicOccurrenceLabel,
  magicSourceEntity,magicSourceUnit,loadMagicSource,
  magicCheckpoint,
  magicContextHash,
  pendingMagicAttack,
  type MagicInspirationCheckpoint,
} from "./magic-inspiration-checkpoint.js";
import { spellExecutionDefinition } from "./spell-execution-registry.js";
import {
  resolveAttackDamageSpell,
  publishAttackDamageResult,
  type AttackDamageResult,
} from "./attack-damage-resolution.js";
import { toSpellCastDto } from "./spell-cast.dto.js";
function rows(
  db: Prisma.TransactionClient | typeof prisma,
  combatId: string,
  castId: string,
) {
  return db.reactionOpportunity.findMany({
    where: {
      combatId,
      kind: "cutting-words",
      status: "pending",
      resolution: { path: ["spellCastId"], equals: castId },
    },
    orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
  });
}
async function targetRecord(
  db: Prisma.TransactionClient,
  cp: MagicInspirationCheckpoint,
) {
  return cp.target.kind === "character"
    ? db.character.findUnique({ where: { id: cp.target.id } })
    : cp.target.kind === "combatant"
      ? db.combatant.findUnique({ where: { id: cp.target.id } })
      : db.creature.findUnique({ where: { id: cp.target.id } });
}
/** Projeta a mesma fila de Reações; CA, dano e metadados da continuação ficam privados. */
export async function cuttingWordsMagicCard(
  actor: CombatActor,
  combat: CombatSourced,
): Promise<CuttingWordsCardDto | null> {
  const cast = await pendingMagicAttack(prisma, combat.id),
    cp = magicCheckpoint(cast?.resolutionSnapshot);
  if (!cast || !cp?.phase) return null;
  const head = (await rows(prisma, combat.id, cast.id))[0];
  if (!head) return null;
  const bard = combat.combatants.find((u) => u.id === head.reactorCombatantId),
    roller = magicSourceUnit(combat,cp);
  if (
    !bard?.character ||
    !roller ||
    (actor.role !== "MASTER" && head.reactorUserId !== actor.userId)
  )
    return null;
  const f = cuttingWordsFacts(combat, bard, roller);
  return {
    id: head.id,
    operationId: cast.id,
    combatId: combat.id,
    combatVersion: combat.version,
    characterId: bard.character.id,
    characterVersion: bard.character.version,
    name: bard.name,
    ownerUserId: head.reactorUserId,
    rollerName: roller.name,
    attackName:magicOccurrenceLabel(cp,getSpell(cast.spellId)?.namePt??"Ataque mágico"),
    ...(cp.rolledDamage
      ? {
          damageComponents: cp.rolledDamage.map((c, index) => ({
            index,
            type: c.type,
            total: c.rawAmount,
          })),
        }
      : {}),
    total: cp.rolledDamage
      ? cp.rolledDamage.reduce((n, c) => n + c.rawAmount, 0)
      : cp.selection.naturalRoll +
        (cast.spellAttackBonus ?? 0) +
        cp.effectBonus +
        cp.effectDice.reduce((sum, d) => sum + d.sign * d.value, 0),
    natural: cp.selection.naturalRoll,
    sides: bardicInspirationDie(f.level),
    canUse:
      head.reactorUserId === actor.userId &&
      head.visibilityStatus === "known-visible" &&
      !f.blocked &&
      (!cp.rolledDamage || cp.rolledDamage.some((c) => c.rawAmount > 0)),
    canDecline: head.reactorUserId === actor.userId || actor.role === "MASTER",
    canConfirm:
      actor.role === "MASTER" && head.visibilityStatus !== "known-visible",
    canCancel: actor.role === "MASTER",
    needsConfirmation: head.visibilityStatus !== "known-visible",
    context: cp.rolledDamage ? "damage" : "attack",
  };
}
/** Retoma o cast original, sem novo d20, economia ou consumo de espaço. */
export async function decideCuttingWordsMagic(
  actor: CombatActor,
  combatId: string,
  rowId: string,
  input: z.infer<typeof wordsDecisionSchema>,
) {
  const seed = await prisma.reactionOpportunity.findUnique({
      where: { id: rowId },
    }),
    castId = (seed?.resolution as { spellCastId?: string } | null)?.spellCastId;
  if (
    !seed ||
    seed.combatId !== combatId ||
    seed.kind !== "cutting-words" ||
    !castId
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
      "Decisão reservada ao Bardo ou Mestre indicado.",
      403,
      "FORBIDDEN",
    );
  let resolution: AttackDamageResult | null = null,
    characterId: string | null = null;
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    rowId,
    action: input.action,
    applies: input.applies,
    characterVersion: input.expectedVersion,
    damageComponentIndex: input.damageComponentIndex,
  };
  const result = await runCombatOperation(
    actor,
    operationInput,
    "cutting-words-magic-decision",
    async (db, combat) => {
      const cast = await db.spellCast.findUniqueOrThrow({
          where: { id: castId },
        }),
        cp = magicCheckpoint(cast.resolutionSnapshot),
        pending = await rows(db, combatId, castId),
        head = pending[0];
      if (
        cast.status !== "resolving" ||
        cast.combatId !== combatId ||
        !cp?.phase ||
        head?.id !== rowId
      )
        throw new HttpError("A fila da magia mudou.", 409, "CONFLICT");
      if (input.action === "cancel") {
        const cancelled = await db.spellCast.update({
          where: { id: castId },
          data: {
            status: "cancelled",
            outcome: "cancelled",
            resolutionReason: "master-cancelled-after-d20",
            resolvedAt: new Date(),
          },
        });
        await db.reactionOpportunity.updateMany({
          where: { id: { in: pending.map((r) => r.id) } },
          data: { status: "cancelled", resolvedAt: new Date() },
        });
        const dto = toSpellCastDto(cancelled);
        await finishReceipts(db, combatId, cp, dto);
        await appendCombatJournal(
          {
            combatId,
            actorName: actor.username,
            action: "cutting-words-magic-cancel",
            message:
              "Ataque mágico cancelado após o d20; custos comprometidos permanecem gastos.",
          },
          db,
        );
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          cast: dto,
        };
      }
      const bard = combat.combatants.find(
          (u) => u.id === head.reactorCombatantId,
        ),
        roller = magicSourceUnit(combat,cp),
        target = await targetRecord(db, cp),
        execution = spellExecutionDefinition(cast.spellId);
      if (
        !bard ||
        !roller ||
        (await loadMagicSource(db,cp)).version!==cp.sourceVersion ||
        !!cp.sourceStateHash&&weaponTargetHash(roller)!==cp.sourceStateHash ||
        (combat.turnSequence ?? 0) !== cp.turnSequence ||
        !target ||
        magicContextHash(target) !== cp.contextHash ||
        !execution ||
        magicContextHash(execution) !== cp.definitionHash
      )
        throw new HttpError(
          "O contexto da magia mudou; o Mestre pode cancelá-la.",
          409,
          "ATTACK_CONTEXT_CHANGED",
        );
      const targetUnit = combat.combatants.find((u) =>
        cp.target.kind === "character"
          ? u.characterId === cp.target.id
          : cp.target.kind === "creature"
            ? u.creatureId === cp.target.id
            : u.id === cp.target.id,
      );
      if (
        !cp.wordsSourceHash ||
        weaponTargetHash(roller) !== cp.wordsSourceHash ||
        (cp.wordsTargetHash &&
          (!targetUnit || weaponTargetHash(targetUnit) !== cp.wordsTargetHash))
      )
        throw new HttpError(
          "O contexto espacial mudou; o Mestre pode cancelar a magia.",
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
          cast: toSpellCastDto(cast),
        };
      }
      if (!cp.rolledDamage && input.damageComponentIndex !== undefined)
        throw new HttpError(
          "Este gatilho não permite escolher parcela de dano.",
          400,
          "VALIDATION_ERROR",
        );
      if (input.action === "use") {
        const chosen =
          input.damageComponentIndex ??
          (cp.rolledDamage?.length === 1 ? 0 : -1);
        if (
          cp.rolledDamage &&
          (!cp.rolledDamage[chosen] || cp.rolledDamage[chosen].rawAmount <= 0)
        )
          throw new HttpError(
            "Escolha uma parcela de dano disponível.",
            400,
            "DAMAGE_COMPONENT_REQUIRED",
          );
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
        characterId = die.characterId;
        if (cp.rolledDamage) {
          const component = cp.rolledDamage[chosen],
            applied = Math.min(component.rawAmount, die.value);
          component.rawAmount -= applied;
          (component.reductions ??= []).push({
            sides: die.sides,
            value: die.value,
            applied,
          });
        } else
          cp.effectDice.push({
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
            message: cp.rolledDamage
              ? `Palavras de Interrupção: d${die.sides} = ${die.value}; reduz o dano ${cp.rolledDamage[chosen].type ?? "sem tipo"} antes das resistências.`
              : `Palavras de Interrupção: d${die.sides} = ${die.value}; subtrai do ataque mágico antes do veredito.`,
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
      cp.sourceVersion=(await loadMagicSource(db,cp)).version;
      if(cp.sourceStateHash)cp.sourceStateHash=weaponTargetHash((await loadCombatById(combatId,db)).combatants.find(u=>u.id===roller.id)!);
      cp.contextHash = magicContextHash(await targetRecord(db, cp));
      const current = await loadCombatById(combatId, db);
      cp.wordsSourceHash = weaponTargetHash(
        current.combatants.find((u) => u.id === roller.id)!,
      );
      cp.wordsTargetHash = targetUnit
        ? weaponTargetHash(
            current.combatants.find((u) => u.id === targetUnit.id)!,
          )
        : null;
      cp.receipts = [...(cp.receipts ?? []), input.operationId];
      const paused = await db.spellCast.update({
        where: { id: castId },
        data: { resolutionSnapshot: cp as unknown as Prisma.InputJsonValue },
      });
      if (pending.length > 1)
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          cast: toSpellCastDto(paused),
        };
      resolution = await resolveAttackDamageSpell(
        db,
        paused,
        {
          caster: await loadEntity(
            magicSourceEntity(cp),
            db,
          ),
          assignments:await Promise.all((cp.assignments??[cp.target]).map(target=>loadEntity(target,db))),
        },
        execution,
        { inspirationContinuation: { checkpoint: cp } },
      );
      if (!resolution.snapshot.attacks.length)
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          cast: toSpellCastDto(resolution.cast),
        };
      const occurrence = resolution.snapshot.attacks[cp.index]!;
      await appendCombatJournal(
        {
          combatId,
          actorName: roller.name,
          action: "cutting-words-magic-result",
          message: `${getSpell(cast.spellId)?.namePt ?? "Ataque mágico"}: d20 ${cp.selection.naturalRoll}, total ${occurrence.attack.total} — ${occurrence.attack.hit ? "acerto" : "erro"}${occurrence.damage ? `, ${occurrence.damage.finalDamage} de dano` : ""}.`,
        },
        db,
      );
      const dto = toSpellCastDto(resolution.cast);
      await finishReceipts(db, combatId, cp, dto);
      return {
        combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
        cast: dto,
      };
    },
  );
  if (!result.replayed) {
    if (resolution) await publishAttackDamageResult(resolution);
    if (characterId) await publishCharacter(characterId);
  }
  return actor.role === "MASTER"
    ? result
    : { ...result, combat: hideMasterPrivateState(result.combat) };
}
export async function finishReceipts(
  db: Prisma.TransactionClient,
  combatId: string,
  cp: Pick<MagicInspirationCheckpoint, 'receipts'>,
  cast: ReturnType<typeof toSpellCastDto>,
) {
  for (const operationId of cp.receipts ?? []) {
    const receipt = await db.combatOperation.findUnique({
      where: { combatId_operationId: { combatId, operationId } },
    });
    if (receipt)
      await db.combatOperation.update({
        where: { id: receipt.id },
        data: {
          snapshot: {
            ...(receipt.snapshot as object),
            cast,
          } as unknown as Prisma.InputJsonValue,
        },
      });
  }
}

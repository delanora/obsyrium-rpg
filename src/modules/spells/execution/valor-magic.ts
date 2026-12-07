import { distribuirAparar, gastarAparar } from '../../combat/parry.js';
import { settleOpportunitySpell } from '../../combat/spatial/opportunity-attack.service.js';
import {weaponTargetHash} from '../../combat/weapon-inspiration.js';
import {publishEffects} from '../../effects/effects.service.js';
import type {MechanicalEntity} from '../../shared/conditions.js';
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "../../../config/prisma.js";
import { HttpError } from "../../../lib/http-error.js";
import {
  magicOccurrenceLabel,
  magicSourceUnit,loadMagicSource,
  magicCheckpoint,
  magicContextHash,
  pendingMagicAttack,
} from "./magic-inspiration-checkpoint.js";
import {
  heldValor,
  type valorDecisionSchema,
} from "../../combat/valor-inspiration.js";
import {
  loadCombatById,
  runCombatOperation,
  publishCharacter,
  type CombatActor,
} from "../../combat/combat.service.js";
import {
  combatantCanReact,
  hideMasterPrivateState,
  toCombatDto,
  type CombatSourced,
} from "../../combat/combat.dto.js";
import { economyOf, spendEconomy } from "../../shared/action-economy.js";
import { consumeEntityInspirationForRoll } from "../../effects/inspiration-consumption.js";
import type { DiceRollDto } from "../../dice/dice.dto.js";
import { loadEntity } from "../../mechanical/mechanical.service.js";
import { spellExecutionDefinition } from "./spell-execution-registry.js";
import {
  resolveAttackDamageSpell,
  publishAttackDamageResult,
  type AttackDamageResult,
} from "./attack-damage-resolution.js";
import { toSpellCastDto } from "./spell-cast.dto.js";
import { appendCombatJournal } from "../../combat/combat-journal.js";
export async function valorMagicCard(
  actor: CombatActor,
  combat: CombatSourced,
) {
  const cast = await pendingMagicAttack(prisma, combat.id),
    cp = magicCheckpoint(cast?.resolutionSnapshot);
  if (!cast || (cp?.phase !== "valor-armor" && cp?.phase !== "parry") || !cp.valor) return null;
  const v = cp.valor,
    unit = combat.combatants.find((u) => u.id === v.unitId);
  if (
    !unit ||
    (unit.character?actor.role!=="MASTER"&&unit.character.userId!==actor.userId:actor.role!=="MASTER")
  )
    return null;
  return {
    combatId: combat.id,
    combatVersion: combat.version,
    operationId: cast.id,
    characterVersion: unit.character?.version??unit.mechanicalVersion,
    beneficiaryId: unit.character?.id??unit.id,
    ownerUserId: unit.character?.userId??null,
    critical: false,
    canDecide:unit.character?unit.character.userId===actor.userId:actor.role==='MASTER',
    canCancel: actor.role === "MASTER",
    kind: cp.phase === "parry" ? "parry" as const : "armor" as const,
    sides: v.sides,
    total:
      cp.phase === "parry" ? cp.rolledDamage!.reduce((soma, parcela) => soma + parcela.rawAmount, 0) : cp.selection.naturalRoll +
      (cast.spellAttackBonus ?? 0) +
      cp.effectBonus +
      cp.effectDice.reduce((n, d) => n + d.value * d.sign, 0),
    natural: cp.apararFonteOculta && actor.role !== 'MASTER' ? 0 : cp.selection.naturalRoll,
    label: cp.apararFonteOculta && actor.role !== 'MASTER' ? 'Ataque corpo a corpo' : magicOccurrenceLabel(cp,"Ataque mágico"),
    components: cp.phase === 'parry'
      ? cp.rolledDamage!.map((parcela, index) => ({ index, type: parcela.type, total: parcela.rawAmount })) : [],
  };
}
/** Retoma o SpellCast original; não conjura nem paga seu custo novamente. */
export async function decideValorMagic(
  actor: CombatActor,
  combatId: string,
  castId: string,
  input: z.infer<typeof valorDecisionSchema>,
) {
  let resolution: AttackDamageResult | null = null,
    changedId: string | null = null;
  let changedNpc:MechanicalEntity|null=null;
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    castId,
    action: input.action,
    ...(input.damageComponentIndex !== undefined ? { parcela: input.damageComponentIndex } : {}),
    characterVersion: input.expectedVersion,
    answeringUserId: actor.userId,
  };
  const result = await runCombatOperation(
    actor,
    operationInput,
    "combat-inspiration-decision",
    async (db, combat) => {
      await db.$queryRaw`SELECT id FROM spell_casts WHERE id=${castId} FOR UPDATE`;
      const cast = await db.spellCast.findUnique({ where: { id: castId } }),
        cp = magicCheckpoint(cast?.resolutionSnapshot);
      if (
        !cast ||
        cast.combatId !== combatId ||
        cast.status !== "resolving" ||
        (cp?.phase !== "valor-armor" && cp?.phase !== "parry") ||
        !cp.valor
      )
        throw new HttpError(
          "Magia não aguarda Inspiração de Combate.",
          409,
          "CONFLICT",
        );
      const unit = combat.combatants.find((u) => u.id === cp.valor!.unitId);
      if (
        !unit ||
        (input.action==='use'&&(unit.character?unit.character.userId!==actor.userId:actor.role!=='MASTER')) ||
        (input.action!=='use'&&actor.role!=='MASTER'&&unit.character?.userId!==actor.userId)
      )
        throw new HttpError(
          "A decisão pertence ao beneficiário.",
          403,
          "FORBIDDEN",
        );
      if (input.action === "cancel") {
        if (actor.role !== "MASTER")
          throw new HttpError("Somente o Mestre cancela.", 403, "FORBIDDEN");
        const cancelled = await db.spellCast.update({
          where: { id: castId },
          data: {
            status: "cancelled",
            outcome: "cancelled",
            resolvedAt: new Date(),
            resolutionReason: "master-cancelled-after-d20",
          },
        });
        await appendCombatJournal(
          {
            combatId,
            actorName: actor.username,
            action: "combat-inspiration",
            message:
              "Ataque mágico cancelado; custos comprometidos preservados e dado defensivo não gasto.",
          },
          db,
        );
        if (cp.phase === 'parry') await settleOpportunitySpell(db, cast.id);
        return {
          combat: hideMasterPrivateState(toCombatDto(combat, "MASTER")),
          cast: toSpellCastDto(cancelled),
        };
      }
      const source=await loadMagicSource(db,cp),sourceUnit=magicSourceUnit(combat,cp);
      const record =
        cp.target.kind === "character"
          ? await db.character.findUnique({ where: { id: cp.target.id } })
          : cp.target.kind === "combatant"
            ? await db.combatant.findUnique({ where: { id: cp.target.id } })
            : await db.creature.findUnique({ where: { id: cp.target.id } });
      const execution = spellExecutionDefinition(cast.spellId);
      if (
        (unit.character?.version??unit.mechanicalVersion) !== input.expectedVersion ||
        source.version !== cp.sourceVersion ||
        !!cp.sourceStateHash&&(!sourceUnit||weaponTargetHash(sourceUnit)!==cp.sourceStateHash) ||
        combat.turnSequence !== cp.turnSequence ||
        !record ||
        magicContextHash(record) !== cp.contextHash ||
        !execution ||
        magicContextHash(execution) !== cp.definitionHash
      )
        throw new HttpError(
          "O contexto mudou; o Mestre pode cancelar.",
          409,
          "ATTACK_CONTEXT_CHANGED",
        );
      if (input.action === "use" && cp.phase === 'parry') {
        const parcelas = cp.rolledDamage!;
        distribuirAparar(parcelas, input.damageComponentIndex, 0);
        const gasto = await gastarAparar(db, unit);
        const reducoes = distribuirAparar(parcelas, input.damageComponentIndex, gasto.reducao);
        for (const { indice, abatido } of reducoes) {
          const parcela = parcelas[indice]!;
          parcela.rawAmount -= abatido;
          parcela.aparar = { faces: gasto.faces, dado: gasto.dado, destreza: gasto.destreza, abatido };
        }
        changedId = unit.characterId;
        await appendCombatJournal({ combatId, actorName: unit.name, action: 'parry',
          message: 'Aparar · d' + gasto.faces + ' (' + gasto.dado + ') + Destreza (' + gasto.destreza +
            '), redução aplicada: ' + reducoes.reduce((soma, item) => soma + item.abatido, 0) + '.' }, db);
      } else if (input.action === "use") {
        if (
          !combatantCanReact(unit) ||
          !economyOf(unit.turnEconomy).reactionAvailable ||
          !(await heldValor(db,unit.character?.id??unit.id,unit.character?{kind:'character',id:unit.character.id}:{kind:'combatant',id:unit.id}))
        )
          throw new HttpError(
            "Dado ou Reação indisponível.",
            409,
            "REACTION_UNAVAILABLE",
          );
        const original: DiceRollDto = {
          id: castId,
          actorUserId: actor.userId,
          clientId: null,
          actorName: unit.name,
          kind: "free",
          label: "Inspiração de Combate",
          dice: [],
          bonus: 0,
          total: 0,
          advantage: false,
          disadvantage: false,
          isPrivate: false,
          crit: false,
          lucky: false,
          at: new Date().toISOString(),
        };
        const inspired = await consumeEntityInspirationForRoll(
            db,
            unit.character?{kind:'character',id:unit.character.id}:{kind:'combatant',id:unit.id},
            input.expectedVersion,
            cp.valor.effectId,
            original,
          ),
          die = inspired.effectModifiers!.dice.at(-1)!;
        cp.targetAc += die.value;
        const economy = economyOf(unit.turnEconomy);
        spendEconomy(economy, "reaction");
        await db.combatant.update({
          where: { id: unit.id },
          data: { turnEconomy: economy },
        });
        if(unit.character)changedId=unit.character.id;else changedNpc={kind:'combatant',id:unit.id};
        await appendCombatJournal(
          {
            combatId,
            actorName: unit.name,
            action: "combat-inspiration",
            message: `Inspiração de Combate: d${die.sides} = ${die.value}; bônus de CA somente contra este ataque mágico.`,
          },
          db,
        );
      }
      cp.valorArmorHandled = true;
      cp.receipts = [...(cp.receipts ?? []), input.operationId];
      resolution = await resolveAttackDamageSpell(
        db,
        cast,
        {
          caster: await loadEntity(source.entity, db),
          assignments:await Promise.all((cp.assignments??[cp.target]).map(target=>loadEntity(target,db))),
        },
        execution,
        { inspirationContinuation: { checkpoint: cp } },
      );
      if (cp.phase === 'parry' && resolution.cast.status !== 'resolving') await settleOpportunitySpell(db, cast.id);
      if (resolution.snapshot.attacks.length)
        await (
          await import("./cutting-words-magic.js")
        ).finishReceipts(db, combatId, cp, toSpellCastDto(resolution.cast));
      return {
        combat: hideMasterPrivateState(
          toCombatDto(await loadCombatById(combatId, db), "MASTER"),
        ),
        ...(cp.apararFonteOculta && actor.role !== 'MASTER' ? {} : { cast: toSpellCastDto(resolution.cast) }),
      };
    },
  );
  if(changedNpc)await publishEffects([changedNpc]);
  if (changedId) await publishCharacter(changedId);
  if (resolution) await publishAttackDamageResult(resolution);
  return result;
}

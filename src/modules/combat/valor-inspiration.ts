import { apararDisponivel, distribuirAparar, gastarAparar } from './parry.js';
import {publishEffects} from '../effects/effects.service.js';
import type {MechanicalEntity} from '../shared/conditions.js';
import {bardAttackContinuation} from './bard-attack-continuation.js';
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { z } from "zod";
import { VALOR_INSPIRATION_IDS } from "../effects/definitions/bardic-inspiration.js";
import { consumeEntityInspirationForRoll } from "../effects/inspiration-consumption.js";
import { rollDie } from "../shared/dice.js";
import { economyOf, spendEconomy } from "../shared/action-economy.js";
import { appendCombatJournal } from "./combat-journal.js";
import {
  wordsCheckpoint,
  type CuttingWordsCheckpoint,
} from "./cutting-words-checkpoint.js";
import { weaponTargetHash } from "./weapon-inspiration.js";
import {
  combatantCanReact,
  toCombatDto,
  hideMasterPrivateState,
  type CombatSourced,
} from "./combat.dto.js";
import {
  resolveAttack,
  runCombatOperation,
  loadCombatById,
  publishCharacter,
  type CombatActor,
} from "./combat.service.js";
import type { DiceRollDto } from "../dice/dice.dto.js";
export const valorDecisionSchema = z
  .object({
    expectedCombatVersion: z.number().int().nonnegative(),
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    action: z.enum(["use", "decline", "cancel"]),
    damageComponentIndex: z.number().int().nonnegative().optional(),
  })
  .strict();
export async function heldValor(db: Prisma.TransactionClient, id: string,entity:MechanicalEntity={kind:'character',id}) {
  return db.effectInstance.findFirst({
    where: {
      targetEntityKind: entity.kind,
      targetEntityId: entity.id,
      status: "active",
      definitionId: { in: [...VALOR_INSPIRATION_IDS] },
    },
    orderBy: { createdAt: "asc" },
  });
}
export async function valorCard(actor: CombatActor, combat: CombatSourced) {
  const op = await prisma.combatOperation.findFirst({
    where: {
      combatId: combat.id,
      snapshot: { path: ["pendingWords", "status"], equals: "pending" },
    },
  });
  const cp = wordsCheckpoint(op?.snapshot);
  if (!op || !cp?.valor)
    return (await import("../spells/execution/valor-magic.js")).valorMagicCard(
      actor,
      combat,
    );
  const v = cp.valor,
    unit = combat.combatants.find((u) => u.id === v.unitId);
  if (
    !unit ||
    (unit.character?actor.role!=="MASTER"&&unit.character.userId!==actor.userId:actor.role!=="MASTER")
  )
    return null;
  const origemOculta = v.kind === 'parry' && actor.role !== 'MASTER' &&
    combat.combatants.some(atacante => atacante.id === cp.base.attackerId && atacante.spatialVisibility === 'master-only');
  return {
    combatId: combat.id,
    combatVersion: combat.version,
    operationId: op.operationId,
    characterVersion: unit.character?.version??unit.mechanicalVersion,
    beneficiaryId: unit.character?.id??unit.id,
    ownerUserId: unit.character?.userId??null,
    critical: !!cp.damage?.rolls.some((r) => r.crit),
    canDecide: unit.character?unit.character.userId===actor.userId:actor.role==='MASTER',
    canCancel: actor.role === "MASTER",
    kind: v.kind,
    sides: v.sides,
    total:
      v.kind === "armor"
        ? cp.base.attackTotal
        : cp.damage!.components.reduce(
            (n, c) => n + Math.max(0, c.rawAmount),
            0,
          ),
    natural: origemOculta ? 0 : cp.base.selection.naturalRoll,
    label: origemOculta ? 'Ataque corpo a corpo' : cp.base.attackName,
    components:
      cp.damage?.components.map((c, index) => ({
        index,
        type: c.type,
        total: c.rawAmount,
      })) ?? [],
  };
}
/** Uma escolha consome o MESMO dado recebido; CA cobra a Reação do beneficiário. */
export async function decideValor(
  actor: CombatActor,
  combatId: string,
  parentId: string,
  input: z.infer<typeof valorDecisionSchema>,
) {
  if (
    await prisma.spellCast.findUnique({
      where: { id: parentId },
      select: { id: true },
    })
  )
    return (
      await import("../spells/execution/valor-magic.js")
    ).decideValorMagic(actor, combatId, parentId, input);
  const op = await prisma.combatOperation.findUnique({
      where: { combatId_operationId: { combatId, operationId: parentId } },
    }),
    cp = wordsCheckpoint(op?.snapshot);
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    parentId,
    action: input.action,
    index: input.damageComponentIndex,
    characterVersion: input.expectedVersion,
    answeringUserId: actor.userId,
  };
  const old = await prisma.combatOperation.findUnique({
    where: {
      combatId_operationId: { combatId, operationId: input.operationId },
    },
  });
  const origin = await prisma.reactionOpportunity.findFirst({
    where: {
      combatId,
      kind: "combat-inspiration",
      resolution: { path: ["parentId"], equals: parentId },
    },
  });
  const sourceActor =
    cp?.actor ??
    (op?.snapshot as { valorActor?: CombatActor } | null)?.valorActor ??
    (origin?.resolution as { sourceActor?: CombatActor } | null)?.sourceActor;
  if (!sourceActor) throw new HttpError("Decisão não encontrada.", 404);
  // A sanitização do resultado é feita no mesmo helper público do combate.
  const clean = async (value: any) => {
    const { pendingWords: _checkpoint, ...safe } = value;
    const { hideTargetStats } = await import("./combat.service.js");
    return actor.role === "MASTER"
      ? safe
      : {
          ...safe,
          combat: hideMasterPrivateState(safe.combat),
          ...(safe.result ? {
            result: (origin?.resolution as { parryHidden?: boolean } | null)?.parryHidden ? null : hideTargetStats(safe.result),
          } : {}),
        };
  };
  if (old)
    return clean(
      await runCombatOperation(
        sourceActor,
        operationInput,
        "combat-inspiration-decision",
        async () => {
          throw new HttpError("Decisão encerrada.", 409);
        },
      ),
    );
  if (!cp?.valor)
    throw new HttpError(
      "Ataque não aguarda Inspiração de Combate.",
      409,
      "CONFLICT",
    );
  const v = cp.valor;
  const combat = await loadCombatById(combatId),
    unit = combat.combatants.find((u) => u.id === v.unitId);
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
  if (input.action === "cancel" && actor.role !== "MASTER")
    throw new HttpError("Somente o Mestre cancela.", 403, "FORBIDDEN");
  const attackFlow=bardAttackContinuation(cp.base,sourceActor,input.operationId);
  const continuation = { operationId: parentId, checkpoint: cp.base };
  let changedCharacter: string | null = null;
  let changedNpc:MechanicalEntity|null=null;
  const apply = async (db: Prisma.TransactionClient, combat: CombatSourced) => {
    const live = wordsCheckpoint(
      (await db.combatOperation.findUniqueOrThrow({ where: { id: op!.id } }))
        .snapshot,
    );
    if (!live?.valor || live.base.turnSequence !== combat.turnSequence)
      throw new HttpError("O contexto mudou.", 409, "CONFLICT");
    const source = combat.combatants.find((u) => u.id === live.base.attackerId),
      target = combat.combatants.find((u) => u.id === live.base.targetId),
      beneficiary = combat.combatants.find((u) => u.id === v.unitId);
    if (input.action === "cancel") {
      await attackFlow.cancel(db,combat);
      Object.assign(combat,await loadCombatById(combat.id,db));
      await db.reactionOpportunity.updateMany({
        where: { id: v.opportunityId, status: "pending" },
        data: { status: "cancelled", resolvedAt: new Date() },
      });
      for (const operationId of live.receipts)
        await db.combatOperation.updateMany({
          where: { combatId, operationId },
          data: {
            snapshot: {
              combat: hideMasterPrivateState(toCombatDto(combat, "MASTER")),
              result: null,
              inspirationCancelled: true,
              valorActor: sourceActor,
            } as unknown as Prisma.InputJsonValue,
          },
        });
      return;
    }
    if (
      !source ||
      !target ||
      !beneficiary ||
      weaponTargetHash(source) !== live.sourceHash ||
      weaponTargetHash(target) !== live.base.targetRecordHash
    )
      throw new HttpError(
        "O contexto mudou; o Mestre pode cancelar.",
        409,
        "ATTACK_CONTEXT_CHANGED",
      );
    if ((beneficiary.character?.version??beneficiary.mechanicalVersion) !== input.expectedVersion)
      throw new HttpError("A ficha mudou.", 409, "CONFLICT");
    await attackFlow.assert(db,combat);
    if (input.action === "use" && v.kind === 'parry') {
      const dano = live.damage!;
      distribuirAparar(dano.components, input.damageComponentIndex, 0);
      const gasto = await gastarAparar(db, beneficiary);
      const reducoes = distribuirAparar(dano.components, input.damageComponentIndex, gasto.reducao);
      for (const { indice, abatido } of reducoes) {
        const componente = dano.components[indice]!;
        componente.rawAmount -= abatido;
        const quebra = dano.breakdowns[indice]!;
        quebra.total = componente.rawAmount;
        quebra.parts.push({ source: 'flat', label: 'Aparar', dice: 'd' + gasto.faces,
          rolls: [gasto.dado], value: -abatido });
        const log = dano.rolls[indice];
        if (log) {
          log.total = componente.rawAmount;
          log.modifier -= abatido;
          log.breakdown = quebra;
        }
      }
      changedCharacter = beneficiary.characterId;
      await appendCombatJournal({ combatId, actorName: beneficiary.name, action: 'parry',
        message: 'Aparar · d' + gasto.faces + ' (' + gasto.dado + ') + Destreza (' + gasto.destreza +
          '), redução aplicada: ' + reducoes.reduce((soma, item) => soma + item.abatido, 0) + '.' }, db);
    } else if (input.action === "use") {
      if (
        v.kind === "armor" &&
        (!combatantCanReact(beneficiary) ||
          !economyOf(beneficiary.turnEconomy).reactionAvailable)
      )
        throw new HttpError(
          "Reação indisponível.",
          409,
          "REACTION_UNAVAILABLE",
        );
      const index =
        input.damageComponentIndex ??
        (live.damage?.components.length === 1 ? 0 : -1);
      if (v.kind === "damage" && !live.damage?.components[index])
        throw new HttpError(
          "Escolha a parcela do dano de arma.",
          400,
          "DAMAGE_COMPONENT_REQUIRED",
        );
      if (!(await heldValor(db,beneficiary.character?.id??beneficiary.id,beneficiary.character?{kind:'character',id:beneficiary.character.id}:{kind:'combatant',id:beneficiary.id})))
        throw new HttpError(
          "A Inspiração de Combate expirou.",
          409,
          "INSPIRATION_UNAVAILABLE",
        );
      const original: DiceRollDto = {
        id: parentId,
        actorUserId: actor.userId,
        clientId: null,
        actorName: beneficiary.name,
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
        beneficiary.character?{kind:'character',id:beneficiary.character.id}:{kind:'combatant',id:beneficiary.id},
        input.expectedVersion,
        v.effectId,
        original,
      );
      const die = inspired.effectModifiers!.dice.at(-1)!;
      if(beneficiary.character)changedCharacter=beneficiary.character.id;else changedNpc={kind:'combatant',id:beneficiary.id};
      if (v.kind === "armor") {
        const economy = economyOf(beneficiary.turnEconomy);
        spendEconomy(economy, "reaction");
        await db.combatant.update({
          where: { id: beneficiary.id },
          data: { turnEconomy: economy },
        });
        live.base.targetArmorClass += die.value;
        await appendCombatJournal(
          {
            combatId,
            actorName: beneficiary.name,
            action: "combat-inspiration",
            message: `Inspiração de Combate: d${die.sides} = ${die.value}; bônus de CA somente contra este ataque.`,
          },
          db,
        );
      } else {
        const values = [
            die.value,
            ...(live.damage!.rolls.some((r) => r.crit)
              ? [rollDie(die.sides)]
              : []),
          ],
          value = values.reduce((a, b) => a + b, 0);
        live.damage!.components[index].rawAmount += value;
        live.damage!.breakdowns[index].total += value;
        live.damage!.breakdowns[index].parts.push({
          source: "flat",
          label: "Inspiração de Combate",
          dice: `${values.length}d${die.sides}`,
          rolls: values,
          value,
        });
        await appendCombatJournal(
          {
            combatId,
            actorName: beneficiary.name,
            action: "combat-inspiration",
            message: `Inspiração de Combate: ${values.length}d${die.sides} (${values.join(" + ")}) = ${value}; soma ao dano ${live.damage!.components[index].type ?? "sem tipo"} antes das resistências.`,
          },
          db,
        );
        const log = live.damage!.rolls[index];
        if (log) {
          log.total += value;
          log.modifier += value;
          log.breakdown = live.damage!.breakdowns[index];
        }
      }
    }
    if (v.kind === "armor") live.base.valorArmorHandled = true;
    await db.reactionOpportunity.update({
      where: { id: v.opportunityId },
      data: {
        status: input.action === "use" ? "resolved" : "declined",
        resolvedAt: new Date(),
      },
    });
    const fresh = await loadCombatById(combatId, db);
    live.sourceHash = weaponTargetHash(
      fresh.combatants.find((u) => u.id === source.id)!,
    );
    live.base.targetRecordHash = weaponTargetHash(
      fresh.combatants.find((u) => u.id === target.id)!,
    );
    Object.assign(cp.base, live.base);
    if (live.damage) Object.assign(cp.damage!, live.damage);
  };
  let result: any;
  if (input.action === "cancel")
    result = await runCombatOperation(
      sourceActor,
      operationInput,
      "combat-inspiration-decision",
      async (db, combat) => {
        await apply(db, combat);
        return {
          combat: toCombatDto(combat, "MASTER"),
          result: null,
          valorActor: sourceActor,
        };
      },
    );
  else
    result = await resolveAttack(sourceActor, cp.base.input, {
      operationType: "combat-inspiration-decision",
      operationInput,
      inspirationContinuation: continuation,
      forcedReaction:attackFlow.forcedReaction,
      onResolved:attackFlow.onResolved,
      cuttingWordsResolved: true,
      valorResolved: true,
      cuttingWordsDamage: cp.damage,
      offerCuttingWordsDamage: v.kind === "damage",
      parryResolved: v.kind === "parry",
      cuttingWordsReceipts: [...cp.receipts, input.operationId],
      beforeAttack: async ({ db, combat }) => apply(db, combat),
    });
  await attackFlow.publish();
  if (changedCharacter) await publishCharacter(changedCharacter);
  if(changedNpc)await publishEffects([changedNpc]);
  return clean(result);
}
export async function stageValor(
  db: Prisma.TransactionClient,
  combat: CombatSourced,
  actor: CombatActor,
  base: CuttingWordsCheckpoint["base"],
  kind: "armor" | "damage" | "parry",
  receipts: string[],
  damage?: CuttingWordsCheckpoint["damage"],
) {
  const unit = combat.combatants.find(
      (u) => u.id === (kind === "damage" ? base.attackerId : base.targetId),
    ),
    source = combat.combatants.find((u) => u.id === base.attackerId)!;
  if (
    !unit ||
    (kind !== "parry" && source.spatialVisibility === "master-only") ||
    combat.combatants.find((u) => u.id === base.targetId)?.spatialVisibility ===
      "master-only" ||
    (kind === "armor" &&
      (!combatantCanReact(unit) ||
        !economyOf(unit.turnEconomy).reactionAvailable))
  )
    return null;
  const aparar = kind === 'parry' ? apararDisponivel(unit) : null;
  const held = kind === 'parry' ? null
    : await heldValor(db, unit.character?.id ?? unit.id, unit.character ? { kind: 'character', id: unit.character.id } : { kind: 'combatant', id: unit.id });
  if (!held && !aparar) return null;
  const opportunity = await db.reactionOpportunity.create({
    data: {
      combatId: combat.id,
      moverCombatantId: source.id,
      reactorCombatantId: unit.id,
      reactorUserId: unit.character?.userId??null,
      kind: "combat-inspiration",
      reachFeet: 0,
      orderIndex: 0,
      options: [],
      visibilityStatus: "known-visible",
      resolution: {
        parentId: receipts.at(-1)!,
        ...(kind === 'parry' && source.spatialVisibility === 'master-only' ? { parryHidden: true } : {}),
        sourceActor: {
          userId: actor.userId,
          username: actor.username,
          role: actor.role,
        },
      },
    },
  });
  return {
    status: "pending" as const,
    base,
    actor,
    sourceHash: weaponTargetHash(source),
    receipts,
    damage,
    valor: {
      kind,
      effectId: held?.id ?? "parry",
      unitId: unit.id,
      opportunityId: opportunity.id,
      sides: aparar?.perfil.faces ?? Number(held?.definitionId?.split(".d")[1]),
    },
  };
}

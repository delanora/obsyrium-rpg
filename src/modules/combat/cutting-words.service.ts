import {bardAttackContinuation} from './bard-attack-continuation.js';
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import {
  loadCombatById,
  resolveAttack,
  runCombatOperation,
  publishCharacter,
  hideTargetStats,
  type CombatActor,
} from "./combat.service.js";
import {
  combatantCanReact,
  combatantMechanicalState,
  hideMasterPrivateState,
  orderCombatants,
  toCombatDto,
  type CombatSourced,
  type CombatantSourced,
} from "./combat.dto.js";
import { characterClassAdjustments } from "../characters/characters.dto.js";
import {
  normalizeClassState,
  normalizeClassEntries,
  findSubclass,
  getClassDefinition,
} from "../shared/classes.js";
import {
  mechanicalStateOf,
  deriveConditionEffects,
} from "../shared/conditions.js";
import { bardStateOf } from "../shared/bard-state.js";
import { rollDie } from "../shared/dice.js";
import { economyOf, spendEconomy } from "../shared/action-economy.js";
import { reactionVisibilityAt } from "./spatial/opportunity-openers.js";
import { parseStoredPosition } from "./spatial/occupied-space.js";
import {
  combatSpatialIndex,
  evaluateEntityDistance,
} from "./spatial/spatial-distance.service.js";
import {
  weaponTargetHash,
  type WeaponInspirationCheckpoint,
} from "./weapon-inspiration.js";
import {
  wordsCheckpoint,
  pendingWordsOperation,
  type CuttingWordsCheckpoint,
} from "./cutting-words-checkpoint.js";
import { bardicInspirationDie } from "../effects/definitions/bardic-inspiration.js";
import { appendCombatJournal } from "./combat-journal.js";
export const wordsDecisionSchema = z
  .object({
    expectedCombatVersion: z.number().int().nonnegative(),
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    action: z.enum(["use", "decline", "confirm", "cancel"]),
    applies: z.boolean().optional(),
    damageComponentIndex: z.number().int().nonnegative().optional(),
  })
  .strict();
export function cuttingWordsFacts(
  combat: CombatSourced,
  bard: CombatantSourced,
  roller: CombatantSourced,
) {
  const char = bard.character,
    entry = char
      ? normalizeClassEntries(char.classes).find((e) => e.classKey === "bard")
      : null;
  const resource = char
    ? characterClassAdjustments(char).resources.find(
        (r) => r.id === "bardic-inspiration",
      )
    : null;
  const level = entry?.level ?? 0;
  const lore =
    !!entry &&
    findSubclass(getClassDefinition("bard")!, entry.subclass)?.id === "lore";
  const sightPosition = parseStoredPosition(roller.spatialPosition);
  const sight = sightPosition
    ? reactionVisibilityAt(
        combat,
        bard,
        roller,
        sightPosition,
        (roller.baseSize ?? "medium") as "medium",
      )
    : "unknown";
  const distance = evaluateEntityDistance(
    combatSpatialIndex(combat),
    { kind: "combatant", id: bard.id },
    { kind: "combatant", id: roller.id },
  );
  const hearing = deriveConditionEffects(combatantMechanicalState(roller));
  const blocked =
    !char ||
    !lore ||
    level < 3 ||
    !resource ||
    resource.remaining < 1 ||
    !economyOf(bard.turnEconomy).reactionAvailable ||
    !combatantCanReact(bard) ||
    bardStateOf(mechanicalStateOf(combatantMechanicalState(bard)).bard)
      .soundBlocked ||
    sight === "known-not-visible" ||
    (distance.status === "known" && distance.distanceFeet > 60) ||
    hearing.hearingChecksAutoFail ||
    hearing.active.includes("unconscious");
  return { blocked, resource, level, sight };
}
/** Janela canônica de Reação. Audição e imunidade a encanto exigem confirmação explícita. */
export async function openCuttingWords(
  db: Prisma.TransactionClient,
  combat: CombatSourced,
  rollerId: string,
  parentId: string,
  checkpoint: Pick<CuttingWordsCheckpoint, "actor">,
  testContext?: {
    testRequestId?: string;
    spellCastId?: string;
    sharedDamageId?:string; sourceKind?:'spell'|'creature-ability';
    sourceHash?: string;
    turnSequence?: number;
  },
) {
  const roller = combat.combatants.find((u) => u.id === rollerId)!;
  if (roller.spatialVisibility === "master-only") return false;
  let count = 0;
  for (const [index, bard] of orderCombatants(combat.combatants).entries()) {
    if (cuttingWordsFacts(combat, bard, roller).blocked) continue;
    await db.reactionOpportunity.create({
      data: {
        combatId: combat.id,
        moverCombatantId: roller.id,
        reactorCombatantId: bard.id,
        reactorUserId: bard.ownerUserId,
        kind: "cutting-words",
        reachFeet: 60,
        orderIndex: index,
        options: [],
        visibilityStatus: "unknown",
        resolution: {
          parentId,
          ...(testContext ?? {}),
          sourceActor: checkpoint.actor,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    count++;
  }
  return count > 0;
}
function pendingRows(
  db: Prisma.TransactionClient | typeof prisma,
  combatId: string,
  parentId: string,
) {
  return db.reactionOpportunity.findMany({
    where: {
      combatId,
      kind: "cutting-words",
      status: "pending",
      resolution: { path: ["parentId"], equals: parentId },
    },
    orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
  });
}
/** O card é uma projeção da janela persistida, não uma segunda regra. */
export async function cuttingWordsCard(
  actor: CombatActor,
  combat: CombatSourced,
): Promise<CuttingWordsCardDto | null> {
  const op = await pendingWordsOperation(prisma, combat.id),
    cp = wordsCheckpoint(op?.snapshot);
  if (!op || !cp)
    return (
      (await (
        await import("./cutting-words-tests.js")
      ).cuttingWordsTestCard(actor, combat)) ??
      await (
        await import("../spells/execution/cutting-words-magic.js")
      ).cuttingWordsMagicCard(actor, combat) ?? (await import("../spells/execution/shared-damage-words.js")).sharedWordsCard(actor,combat)
    );
  if(cp.valor)return null;
  const row = (await pendingRows(prisma, combat.id, op.operationId))[0];
  if (!row) return null;
  const bard = combat.combatants.find((u) => u.id === row.reactorCombatantId),
    roller = combat.combatants.find((u) => u.id === row.moverCombatantId);
  if (!bard?.character || !roller) return null;
  if (actor.role !== "MASTER" && row.reactorUserId !== actor.userId)
    return null;
  const f = cuttingWordsFacts(combat, bard, roller);
  return {
    id: row.id,
    operationId: op.operationId,
    combatId: combat.id,
    combatVersion: combat.version,
    characterId: bard.character.id,
    characterVersion: bard.character.version,
    name: bard.name,
    ownerUserId: row.reactorUserId,
    rollerName: roller.name,
    attackName: cp.base.attackName,
    total: cp.damage
      ? cp.damage.components.reduce((n, c) => n + Math.max(0, c.rawAmount), 0)
      : cp.base.attackTotal,
    ...(cp.damage
      ? {
          context: "damage" as const,
          damageComponents: cp.damage.components.map((c, index) => ({
            index,
            type: c.type,
            total: Math.max(0, c.rawAmount),
          })),
        }
      : {}),
    natural: cp.base.selection.naturalRoll,
    sides: bardicInspirationDie(f.level),
    canUse:
      row.reactorUserId === actor.userId &&
      row.visibilityStatus === "known-visible" &&
      !f.blocked &&
      (!cp.damage || cp.damage.components.some((c) => c.rawAmount > 0)),
    canDecline: row.reactorUserId === actor.userId || actor.role === "MASTER",
    canConfirm:
      actor.role === "MASTER" && row.visibilityStatus !== "known-visible",
    canCancel: actor.role === "MASTER",
    needsConfirmation: row.visibilityStatus !== "known-visible",
  };
}
/** Uma decisão serializa recurso, Reação e continuação do MESMO ataque, sem rerrolar. */
export async function decideCuttingWords(
  actor: CombatActor,
  combatId: string,
  rowId: string,
  input: z.infer<typeof wordsDecisionSchema>,
) {
  const seed = await prisma.reactionOpportunity.findUnique({
    where: { id: rowId },
  });
  if (!seed || seed.combatId !== combatId || seed.kind !== "cutting-words")
    throw new HttpError("Reação não encontrada.", 404);
  if(input.damageComponentIndex!==undefined&&(seed.resolution as {testRequestId?:string}|null)?.testRequestId)throw new HttpError('Este gatilho não permite escolher parcela de dano.',400,'VALIDATION_ERROR');
  if ((seed.resolution as { testRequestId?: string } | null)?.testRequestId)
    return (await import("./cutting-words-tests.js")).decideCuttingWordsTest(
      actor,
      combatId,
      rowId,
      input,
    );
  if((seed.resolution as {sharedDamageId?:string}|null)?.sharedDamageId)return (await import("../spells/execution/shared-damage-words.js")).decideSharedWords(actor,combatId,rowId,input);
  if ((seed.resolution as { spellCastId?: string } | null)?.spellCastId)
    return (
      await import("../spells/execution/cutting-words-magic.js")
    ).decideCuttingWordsMagic(actor, combatId, rowId, input);
  const original = seed.resolution as unknown as {
    sourceActor: CombatActor;
    parentId: string;
  };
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
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    rowId,
    action: input.action,
    applies: input.applies,
    answeringUserId: actor.userId,
    characterVersion: input.expectedVersion,
    damageComponentIndex: input.damageComponentIndex,
  };
  const parent = await prisma.combatOperation.findUnique({
      where: {
        combatId_operationId: { combatId, operationId: original.parentId },
      },
    }),
    cp = wordsCheckpoint(parent?.snapshot);
  const existing = await prisma.combatOperation.findUnique({
    where: {
      combatId_operationId: { combatId, operationId: input.operationId },
    },
  });
  const sanitize = (value: any) => {
    const {
      pendingWords: _words,
      pendingWeapon: _weapon,
      ...publicValue
    } = value;
    return actor.role === "MASTER"
      ? publicValue
      : {
          ...publicValue,
          combat: hideMasterPrivateState(value.combat),
          ...(value.result ? { result: hideTargetStats(value.result) } : {}),
        };
  };
  if (existing)
    return sanitize(
      await runCombatOperation(
        original.sourceActor,
        operationInput,
        "cutting-words-decision",
        async () => {
          throw new HttpError("Decisão encerrada.", 409);
        },
      ),
    );
  if (!cp)
    throw new HttpError("Ataque não aguarda esta reação.", 409, "CONFLICT");
  if (!cp.damage && input.damageComponentIndex !== undefined)
    throw new HttpError(
      "Este gatilho não permite escolher parcela de dano.",
      400,
      "VALIDATION_ERROR",
    );
  const remaining = await pendingRows(prisma, combatId, original.parentId);
  const last =
    remaining.length === 1 && !["confirm", "cancel"].includes(input.action);
  const continuation = { operationId: original.parentId, checkpoint: cp.base };
  const attackFlow=bardAttackContinuation(cp.base,original.sourceActor,input.operationId);
  let changedCharacter: string | null = null;
  async function apply(db: Prisma.TransactionClient, combat: CombatSourced) {
    const live = wordsCheckpoint(
      (
        await db.combatOperation.findUniqueOrThrow({
          where: { id: parent!.id },
        })
      ).snapshot,
    );
    if(input.action!=="cancel")await attackFlow.assert(db,combat);
    const rows = await pendingRows(db, combatId, original.parentId),
      head = rows[0];
    if (
      !live ||
      head?.id !== rowId ||
      (input.action !== "cancel" &&
        live.base.turnSequence !== combat.turnSequence)
    )
      throw new HttpError("A fila ou o turno mudou.", 409, "CONFLICT");
    if (input.action === "cancel") {
      await attackFlow.cancel(db,combat);
      Object.assign(combat,await loadCombatById(combat.id,db));
      await db.reactionOpportunity.updateMany({
        where: { combatId, kind: "cutting-words", status: "pending" },
        data: { status: "cancelled", resolvedAt: new Date() },
      });
      const dto = toCombatDto(combat, "MASTER");
      for (const id of live.receipts)
        await db.combatOperation.updateMany({
          where: { combatId, operationId: id },
          data: {
            snapshot: {
              combat: hideMasterPrivateState(dto),
              result: null,
              cuttingWordsCancelled: true,
            } as unknown as Prisma.InputJsonValue,
          },
        });
      return;
    }
    const bard = combat.combatants.find(
        (u) => u.id === head.reactorCombatantId,
      )!,
      roller = combat.combatants.find((u) => u.id === head.moverCombatantId)!,
      target = combat.combatants.find((u) => u.id === live.base.targetId)!;
    if (
      weaponTargetHash(roller) !== live.sourceHash ||
      weaponTargetHash(target) !== live.base.targetRecordHash
    )
      throw new HttpError(
        "O contexto mudou; o Mestre deve cancelar o ataque.",
        409,
        "ATTACK_CONTEXT_CHANGED",
      );
    const f = cuttingWordsFacts(combat, bard, roller);
    if (input.action === "confirm") {
      if (input.applies === undefined)
        throw new HttpError(
          "Confirme audição, visão, alcance e ausência de imunidade a encanto.",
          400,
        );
      if (input.applies && f.blocked)
        throw new HttpError(
          "Um fato comprovado impede esta reação.",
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
    } else {
      if (input.action === "use") {
        if (f.blocked || head.visibilityStatus !== "known-visible")
          throw new HttpError(
            "O Mestre precisa confirmar a elegibilidade da reação.",
            409,
            "CUTTING_WORDS_UNAVAILABLE",
          );
        if (live.damage) {
          const chosen =
            input.damageComponentIndex ??
            (live.damage.components.length === 1 ? 0 : -1);
          if (
            !live.damage.components[chosen] ||
            live.damage.components[chosen].rawAmount <= 0
          )
            throw new HttpError(
              "Escolha uma parcela de dano disponível.",
              400,
              "DAMAGE_COMPONENT_REQUIRED",
            );
        }
        const { sides, value, characterId } = await commitCuttingWords(
          db,
          bard,
          f,
          input.expectedVersion,
        );
        changedCharacter = characterId;
        if (live.damage) {
          const index =
              input.damageComponentIndex ??
              (live.damage.components.length === 1 ? 0 : -1),
            component = live.damage.components[index];
          if (!component || component.rawAmount <= 0)
            throw new HttpError(
              "Escolha uma parcela de dano disponível.",
              400,
              "DAMAGE_COMPONENT_REQUIRED",
            );
          const reduction = Math.min(component.rawAmount, value);
          component.rawAmount -= reduction;
          live.damage.breakdowns[index].parts.push({
            source: "flat",
            label: "Palavras de Interrupção",
            dice: `d${sides}`,
            rolls: [value],
            value: -reduction,
          });
          live.damage.breakdowns[index].total = component.rawAmount;
          const log = live.damage.rolls[index];
          if (log) {
            log.total = component.rawAmount;
            log.modifier -= reduction;
            log.breakdown = live.damage.breakdowns[index];
          }
        } else {
          live.base.effectDice.push({ sides, value, sign: -1 });
          live.base.attackTotal -= value;
        }
        await appendCombatJournal(
          {
            combatId,
            actorName: bard.name,
            action: "cutting-words",
            message: live.damage
              ? `Palavras de Interrupção: d${sides} = ${value}; reduz a parcela ${input.damageComponentIndex ?? 0} antes das resistências.`
              : `Palavras de Interrupção: d${sides} = ${value}; subtrai da rolagem de ataque, antes do veredito.`,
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
      const refreshed = await loadCombatById(combatId, db),
        freshTarget = refreshed.combatants.find((u) => u.id === target.id)!,
        freshSource = refreshed.combatants.find((u) => u.id === roller.id)!;
      live.sourceHash = weaponTargetHash(freshSource);
      live.base.targetRecordHash = weaponTargetHash(freshTarget);
      live.receipts = [...new Set([...live.receipts, input.operationId])];
      cp!.receipts.splice(0, cp!.receipts.length, ...live.receipts);
      Object.assign(continuation.checkpoint, live.base);
      if (live.damage) Object.assign(cp!.damage!, live.damage);
      if (!last)
        await db.combatOperation.update({
          where: { id: parent!.id },
          data: {
            snapshot: {
              ...(parent!.snapshot as object),
              pendingWords: live,
            } as unknown as Prisma.InputJsonValue,
          },
        });
    }
  }
  let result: any;
  if (last) {
    result = await resolveAttack(original.sourceActor, cp.base.input, {
      operationType: "cutting-words-decision",
      operationInput,
      inspirationContinuation: continuation,
      forcedReaction:attackFlow.forcedReaction,
      onResolved:attackFlow.onResolved,
      cuttingWordsResolved: true,
      cuttingWordsDamage: cp.damage,
      cuttingWordsReceipts: cp.receipts,
      beforeAttack: async ({ db, combat }) => apply(db, combat),
    });
    // A continuação atualiza o recibo pai; os retries do ataque original também veem o desfecho.
  } else
    result = await runCombatOperation(
      original.sourceActor,
      operationInput,
      "cutting-words-decision",
      async (db, combat) => {
        await apply(db, combat);
        return {
          combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
          result: null,
        };
      },
    );
  await attackFlow.publish();
  if (changedCharacter) await publishCharacter(changedCharacter);
  return sanitize(result);
}

export interface CuttingWordsCardDto {
  id: string;
  operationId: string;
  combatId: string;
  combatVersion: number;
  characterId: string;
  characterVersion: number;
  name: string;
  ownerUserId: string | null;
  rollerName: string;
  attackName: string;
  privateRoll?:boolean;
  total: number|null;
  natural: number|null;
  sides: number;
  canUse: boolean;
  canDecline: boolean;
  canConfirm: boolean;
  canCancel: boolean;
  needsConfirmation: boolean;
  context?: "attack" | "check" | "damage";
  damageComponents?: { index: number; type: string | null; total: number }[];
}
/** Mesmo custo em todos os gatilhos; máximo e dado vêm do catálogo. */
export async function commitCuttingWords(
  db: Prisma.TransactionClient,
  bard: CombatantSourced,
  f: ReturnType<typeof cuttingWordsFacts>,
  expectedVersion: number,
) {
  if (
    f.blocked ||
    !bard.character ||
    bard.character.version !== expectedVersion
  )
    throw new HttpError(
      "A ficha do Bardo mudou ou o recurso não está disponível.",
      409,
      "CONFLICT",
    );
  const state = normalizeClassState(bard.character.classState);
  state.used["bardic-inspiration"] = f.resource!.used + 1;
  const changed = await db.character.updateMany({
    where: { id: bard.character.id, version: expectedVersion },
    data: {
      classState: state as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new HttpError("A ficha mudou.", 409, "CONFLICT");
  const economy = economyOf(bard.turnEconomy);
  spendEconomy(economy, "reaction");
  await db.combatant.update({
    where: { id: bard.id },
    data: { turnEconomy: economy },
  });
  const sides = bardicInspirationDie(f.level);
  return { sides, value: rollDie(sides), characterId: bard.character.id };
}
export function hasCuttingWordsCandidate(
  combat: CombatSourced,
  rollerId: string,
) {
  const roller = combat.combatants.find((u) => u.id === rollerId);
  return (
    !!roller &&
    roller.spatialVisibility !== "master-only" &&
    combat.combatants.some((b) => !cuttingWordsFacts(combat, b, roller).blocked)
  );
}

import type { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import {
  getMulticlassFeatures,
  normalizeClassEntries,
} from "../shared/classes.js";
import { economyOf } from "../shared/action-economy.js";
import {
  combatantAttacks,
  orderCombatants,
  type CombatSourced,
  type CombatantSourced,
} from "./combat.dto.js";
export function tipoAtaqueAposConjuracao(classes: unknown) {
  const recursos = getMulticlassFeatures(normalizeClassEntries(classes));
  return recursos.some(f => f.id === 'improved-war-magic') ? 'improved-war-magic'
    : recursos.some(f => f.id === 'war-magic') ? 'war-magic'
    : recursos.some(f => f.id === 'battle-magic') ? 'battle-magic' : null;
}

/** Magia de Batalha e Magia de Guerra compartilham o histórico e a economia. */
export async function battleMagicAvailable(
  db: Prisma.TransactionClient,
  combat: CombatSourced,
  unit: CombatantSourced,
) {
  if (!unit.character) return false;
  const recursos = getMulticlassFeatures(normalizeClassEntries(unit.character.classes));
  const permite: Prisma.SpellCastWhereInput[] = [];
  if (recursos.some(f => f.id === 'battle-magic'))
    permite.push({ spellcastingSourceKind: 'class', spellcastingSourceId: 'bard' });
  if (recursos.some(f => f.id === 'improved-war-magic')) permite.push({ casterEntityKind: 'character' });
  else if (recursos.some(f => f.id === 'war-magic')) permite.push({ spellLevel: 0 });
  if (!permite.length) return false;
  if (
    combat.status !== "ACTIVE" ||
    orderCombatants(combat.combatants)[combat.currentIndex]?.id !== unit.id ||
    economyOf(unit.turnEconomy).bonusActionUsed
  )
    return false;
  return !!(await db.spellCast.findFirst({
    where: {
      combatId: combat.id,
      combatantId: unit.id,
      turnSequence: combat.turnSequence,
      casterEntityKind: "character",
      casterEntityId: unit.character.id,
      OR: permite,
      castingTimeKind: "action",
      status: "resolved",
    },
    select: { id: true },
  }));
}
export async function assertBattleMagic(
  db: Prisma.TransactionClient,
  combat: CombatSourced,
  unit: CombatantSourced,
  attack: ReturnType<typeof combatantAttacks>[number],
  input: {
    attackActionId?: string;
    prepared?: boolean;
    multiattackId?: string;
    barbarianBonusAttack?: boolean;
  },
  special: boolean,
) {
  if (
    special ||
    input.attackActionId ||
    input.prepared ||
    input.multiattackId ||
    input.barbarianBonusAttack ||
    attack.id.startsWith("offhand:") ||
    !(await battleMagicAvailable(db, combat, unit))
  )
    throw new HttpError(
      "O ataque como Ação Bônus exige uma conjuração elegível concluída com Ação neste turno e uma arma disponível.",
      409,
      "BARD_BATTLE_MAGIC_UNAVAILABLE",
    );
}

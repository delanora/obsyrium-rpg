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
/** Magia de Batalha usa o histórico autoritativo do turno, não um selo do cliente. */
export async function battleMagicAvailable(
  db: Prisma.TransactionClient,
  combat: CombatSourced,
  unit: CombatantSourced,
) {
  if (
    !unit.character ||
    !getMulticlassFeatures(normalizeClassEntries(unit.character.classes)).some(
      (f) => f.id === "battle-magic",
    )
  )
    return false;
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
      spellcastingSourceKind: "class",
      spellcastingSourceId: "bard",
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
      "Magia de Batalha exige uma magia de Bardo concluída com Ação neste turno e uma arma disponível.",
      409,
      "BARD_BATTLE_MAGIC_UNAVAILABLE",
    );
}

import type { Prisma } from "@prisma/client";
import type { CombatActor, AttackResolutionHooks } from "./combat.service.js";
import type { CombatSourced } from "./combat.dto.js";
import type { WeaponInspirationCheckpoint } from "./weapon-inspiration.js";
import {
  assertInspiredOpportunity,
  cancelInspiredOpportunity,
  settleOpportunityAttack,
} from "./spatial/opportunity-attack.service.js";
import {
  publishContinuationVisual,
  type ContinuationSegment,
} from "./spatial/opportunity-attack.service.js";
/** A janela do Bardo preserva a oportunidade original e seu movimento pausado. */
export function bardAttackContinuation(
  base: WeaponInspirationCheckpoint,
  actor: CombatActor,
  operationId: string,
) {
  let segment: ContinuationSegment | null = null;
  const onResolved: AttackResolutionHooks<unknown>["onResolved"] =
    base.opportunityId
      ? async ({ db, combat, hit, critical, damageRolled }) =>
          settleOpportunityAttack(
            db,
            combat.id,
            base.opportunityId!,
            base.input.attackId,
            actor,
            hit,
            critical,
            damageRolled,
            (value) => {
              segment = value;
            },
          )
      : undefined;
  return {
    forcedReaction: !!base.opportunityId,
    onResolved,
    async assert(db: Prisma.TransactionClient, combat: CombatSourced) {
      if (base.opportunityId)
        await assertInspiredOpportunity(
          db,
          combat,
          base.opportunityId,
          base.input.operationId,
          base.attackerId,
          base.targetId,
        );
    },
    async cancel(db: Prisma.TransactionClient, combat: CombatSourced) {
      if (base.opportunityId)
        await cancelInspiredOpportunity(
          db,
          combat,
          base.opportunityId,
          base.input.operationId,
          (value) => {
            segment = value;
          },
        );
    },
    async publish() {
      if (segment)
        await publishContinuationVisual(
          base.input.combatId,
          segment,
          operationId,
        );
    },
  };
}

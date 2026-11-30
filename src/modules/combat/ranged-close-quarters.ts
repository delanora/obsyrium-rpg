import type { CombatantSourced, CombatSourced } from './combat.dto.js';
import { combatantDeathState, combatantMechanicalState } from './combat.dto.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { deathBlocksActions } from '../shared/death.js';
import { combatantsAreHostile } from './hostility.js';
import { combatSpatialIndex, evaluateEntityDistance } from './spatial/spatial-distance.service.js';
import { parseStoredPosition } from './spatial/occupied-space.js';
import { reactionVisibilityAt } from './spatial/opportunity-openers.js';
import { effectiveSizeOf } from './spatial/spatial-size.js';

/** PHB 2014: inimigo a 5 pés, capaz de ver o atacante e não incapacitado. */
export function rangedCloseQuartersDisadvantage(combat:CombatSourced,attacker:CombatantSourced):boolean {
  const position=parseStoredPosition(attacker.spatialPosition);
  if(!position)return false; // Geometria ausente permanece assistida.
  const index=combatSpatialIndex(combat);
  return combat.combatants.some(enemy=>{
    if(enemy.id===attacker.id || !combatantsAreHostile(attacker,enemy) || deathBlocksActions(combatantDeathState(enemy)) || deriveConditionEffects(combatantMechanicalState(enemy)).incapacitated)return false;
    const distance=evaluateEntityDistance(index,{kind:'combatant',id:attacker.id},{kind:'combatant',id:enemy.id});
    return distance.status==='known' && distance.distanceFeet<=5 && reactionVisibilityAt(combat,enemy,attacker,position,effectiveSizeOf(attacker.baseSize??'medium'))==='known-visible';
  });
}

import type { CombatSourced, CombatantSourced } from './combat.dto.js';
import { combatantMechanicalState } from './combat.dto.js';
import { barbarianProfile } from '../shared/barbarian.js';
import { deriveConditionEffects, mechanicalStateOf } from '../shared/conditions.js';
import { combatantsAreHostile } from './hostility.js';
import { combatantRelationOf } from './spatial/spatial-movement.js';
import { combatSpatialIndex, evaluateEntityDistance } from './spatial/spatial-distance.service.js';
import { reactionVisibilityAt } from './spatial/opportunity-openers.js';
import { effectiveSizeOf } from './spatial/spatial-size.js';
import { parseStoredPosition } from './spatial/occupied-space.js';
/** Fatos comprováveis apenas; desconhecidos continuam com adjudicação explícita do Mestre. */
export function barbarianAttackAuras(combat: CombatSourced, attacker: CombatantSourced, target: CombatantSourced, ranged: boolean, opportunity = false) {
    const index = combatSpatialIndex(combat), advantages: string[] = [], disadvantages: string[] = [], unknown: string[] = [];
    const attackerState = mechanicalStateOf(combatantMechanicalState(attacker));
    for (const source of combat.combatants) {
        if (!source.character)
            continue;
        const p = barbarianProfile(source.character);
        if (!p.rage)
            continue;
        if (!ranged && p.spirit === 'wolf' && source.id !== attacker.id && combatantRelationOf(source, attacker) === 'same' && combatantsAreHostile(source, target)) {
            const d = evaluateEntityDistance(index, { kind: 'combatant', id: source.id }, { kind: 'combatant', id: target.id });
            if (d.status === 'known' && d.distanceFeet <= 5)
                advantages.push('totem-wolf');
            else if (d.status !== 'known') {
                const applies = confirmedAura(combat, source, target, 'wolf');
                if (applies === true)
                    advantages.push('totem-wolf');
                else if (applies === undefined)
                    unknown.push('Alcance do Espírito do Lobo');
            }
        }
        if (p.attunement === 'bear' && source.id !== target.id && combatantsAreHostile(source, attacker)) {
            const d = evaluateEntityDistance(index, { kind: 'combatant', id: source.id }, { kind: 'combatant', id: attacker.id });
            if (d.status === 'known' && d.distanceFeet > 5)
                continue;
            const other = target.character ? barbarianProfile(target.character) : null;
            if (other?.attunement === 'bear')
                continue;
            const effects = deriveConditionEffects(attackerState), immunity = attackerState.fearImmunity ?? (attacker.character ? 'not-immune' : 'unknown');
            if (immunity === 'immune' || attackerState.barbarian?.rage?.suppressCharmFear)
                continue;
            const position = parseStoredPosition(source.spatialPosition), seen = position ? reactionVisibilityAt(combat, attacker, source, position, effectiveSizeOf(source.baseSize ?? 'medium')) : 'unknown';
            if (seen === 'known-not-visible' && effects.hearingChecksAutoFail)
                continue;
            if (d.status === 'known' && immunity === 'not-immune' && seen === 'known-visible')
                disadvantages.push('totemic-bear');
            else {
                const applies = confirmedAura(combat, source, attacker, 'bear');
                if (applies === true)
                    disadvantages.push('totemic-bear');
                else if (applies === undefined)
                    unknown.push('Sintonia do Urso: imunidade ao medo, alcance ou percepção');
            }
        }
    }
    if (opportunity && target.character) {
        const p = barbarianProfile(target.character);
        if (p.rage && p.spirit === 'eagle' && !p.heavy)
            disadvantages.push('totem-eagle');
    }
    return { advantages, disadvantages, unknown };
}
/** A adjudicação perde validade quando muda turno, posição, tamanho ou sentidos. */
export function barbarianAuraSignature(combat: CombatSourced, source: CombatantSourced, target: CombatantSourced) {
    const senses = deriveConditionEffects(combatantMechanicalState(target));
    return JSON.stringify([combat.turnSequence, source.spatialPosition, target.spatialPosition, source.baseSize, target.baseSize, senses.active, mechanicalStateOf(combatantMechanicalState(target)).fearImmunity]);
}
function confirmedAura(combat: CombatSourced, source: CombatantSourced, target: CombatantSourced, aura: 'wolf' | 'bear') {
    const state = source.character ? barbarianProfile(source.character).execution : null;
    return state?.auraConfirmations.slice().reverse().find(value => value.combatId === combat.id && value.turnSequence === (combat.turnSequence ?? 0) && value.targetId === target.id && value.aura === aura && value.signature === barbarianAuraSignature(combat, source, target))?.applies;
}

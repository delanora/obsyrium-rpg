import type { CombatSourced, CombatantSourced } from './combat.dto.js';
import { combatantMechanicalState } from './combat.dto.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { parseStoredPosition } from './spatial/occupied-space.js';
import { effectiveSizeOf } from './spatial/spatial-size.js';
import { reactionVisibilityAt } from './spatial/opportunity-openers.js';
import { bodyDistanceFeet } from './spatial/spatial-distance.js';
import type { SpatialPosition2D } from './spatial/spatial.types.js';
export function frightenedSources(combat: CombatSourced, unit: CombatantSourced) {
    return deriveConditionEffects(combatantMechanicalState(unit)).fearSources.map(fear => {
        const source = fear.source;
        return source ? combat.combatants.find(candidate => source.kind === 'character' ? candidate.characterId === source.id : source.kind === 'combatant' ? candidate.id === source.id : candidate.creatureId === source.id) : undefined;
    });
}
/** A condição existente fornece as fontes; a cena só comprova a linha de visão. */
export function frightenedVisibleSource(combat: CombatSourced, unit: CombatantSourced) {
    return frightenedSources(combat, unit).some(source => {
        if (!source)
            return false;
        const position = parseStoredPosition(source.spatialPosition);
        return !!position && reactionVisibilityAt(combat, unit, source, position, effectiveSizeOf(source.baseSize ?? 'medium')) === 'known-visible';
    });
}
/** A aproximação voluntária é vedada mesmo quando a fonte não está visível. */
export function frightenedApproachStep(combat: CombatSourced, unit: CombatantSourced, path: readonly SpatialPosition2D[]): number | null {
    const origin = parseStoredPosition(unit.spatialPosition);
    if (!origin)
        return null;
    for (const source of frightenedSources(combat, unit)) {
        if (!source)
            continue;
        const position = parseStoredPosition(source.spatialPosition);
        if (!position)
            continue;
        const sourceBody = { position, size: effectiveSizeOf(source.baseSize ?? 'medium') };
        let previous = bodyDistanceFeet({ position: origin, size: effectiveSizeOf(unit.baseSize ?? 'medium') }, sourceBody);
        for (let index = 0; index < path.length; index++) {
            const distance = bodyDistanceFeet({ position: path[index], size: effectiveSizeOf(unit.baseSize ?? 'medium') }, sourceBody);
            if (distance !== null && previous !== null && distance < previous)
                return index;
            previous = distance;
        }
    }
    return null;
}

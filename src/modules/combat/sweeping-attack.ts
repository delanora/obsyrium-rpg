import { combatantDeathState, type CombatantSourced, type CombatSourced } from './combat.dto.js';
import { combatSpatialIndex, evaluateEntityDistance, gridSpatialProvider } from './spatial/spatial-distance.service.js';

export function alvosDeAtaqueAmplo(
  combate: CombatSourced, atacanteId: string, alvoOriginalId: string, alcancePes: number,
): CombatantSourced[] {
  const indice = combatSpatialIndex(combate);
  const atacante = { kind: 'combatant', id: atacanteId } as const;
  const original = { kind: 'combatant', id: alvoOriginalId } as const;
  const percurso = gridSpatialProvider(indice);
  return combate.combatants.filter(unidade => {
    if (unidade.id === atacanteId || unidade.id === alvoOriginalId ||
        unidade.spatialVisibility === 'master-only' || combatantDeathState(unidade).dead) return false;
    const destino = { kind: 'combatant', id: unidade.id } as const;
    const ateAtacante = evaluateEntityDistance(indice, atacante, destino);
    const ateAlvoOriginal = evaluateEntityDistance(indice, original, destino);
    return ateAtacante.status === 'known' && ateAtacante.distanceFeet <= alcancePes &&
      ateAlvoOriginal.status === 'known' && ateAlvoOriginal.distanceFeet <= 5 &&
      percurso.evaluateClearPath(atacante, destino) !== 'fail';
  });
}

import { z } from 'zod';
import { HttpError } from '../../lib/http-error.js';
import { economyOf } from '../shared/action-economy.js';
import { getMulticlassFeatures, normalizeClassEntries } from '../shared/classes.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { deathBlocksActions } from '../shared/death.js';
import { appendCombatJournal } from './combat-journal.js';
import { loadCombatById } from './combat-load.js';
import { combatantDeathState, combatantMechanicalState, orderCombatants, toCombatDto } from './combat.dto.js';
import { runCombatOperation, type CombatActor } from './combat.service.js';
import { surfaceElevation } from './spatial/elevation.js';
import { destinationBlockedByWalls } from './spatial/movement-walls.js';
import { occupiedSpaceOf, spaceWithinScene, occupiedSpacesOverlap } from './spatial/occupied-space.js';
import { combatSpatialIndex, spatialBodyOf } from './spatial/spatial-distance.service.js';
import { anchorDistanceFeet, isGridAligned } from './spatial/spatial-distance.js';
import { spatialPositionSchema } from './spatial/spatial.types.js';
import { evaluateWallSight } from './spatial/targeting-walls.js';

export const arcaneChargeSchema = z.object({
  combatId: z.string().min(1),
  combatantId: z.string().min(1),
  expectedVersion: z.number().int().nonnegative(),
  operationId: z.string().uuid(),
  destino: spatialPositionSchema,
  visibilidadeConfirmada: z.literal(true).optional(),
}).strict();

/** O Surto abre uma oportunidade para o mesmo turno, antes ou depois da Ação concedida. */
export async function usarCargaArcana(actor: CombatActor, input: z.infer<typeof arcaneChargeSchema>) {
  if (input.visibilidadeConfirmada && actor.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma a visibilidade.', 403, 'FORBIDDEN');
  return runCombatOperation(actor, input, 'arcane-charge', async (db, combat) => {
    const unidade = combat.combatants.find(item => item.id === input.combatantId);
    if (!unidade?.character || (actor.role !== 'MASTER' && unidade.ownerUserId !== actor.userId))
      throw new HttpError('Carga Arcana indisponível para este combatente.', 403, 'FORBIDDEN');
    if (!getMulticlassFeatures(normalizeClassEntries(unidade.character.classes)).some(item => item.id === 'arcane-charge'))
      throw new HttpError('Carga Arcana exige Cavaleiro Arcano de nível 15.', 409, 'CONFLICT');
    const economia = economyOf(unidade.turnEconomy);
    if (orderCombatants(combat.combatants)[combat.currentIndex]?.id !== unidade.id ||
        !economia.actionSurgeUsed || economia.arcaneChargeUsed)
      throw new HttpError('Use Carga Arcana no turno em que ativou Surto de Ação, uma vez por Surto.', 409, 'CONFLICT');
    const condicoes = deriveConditionEffects(combatantMechanicalState(unidade));
    if (!condicoes.canAct || condicoes.sightChecksAutoFail || unidade.character.hpCurrent <= 0 ||
        deathBlocksActions(combatantDeathState(unidade)))
      throw new HttpError('O combatente precisa estar apto e enxergar o destino.', 409, 'CONFLICT');
    if (await db.movementIntent.findFirst({
      where: { combatId: combat.id, status: { in: ['pending-reaction', 'pending-adjudication'] } },
      select: { id: true },
    })) throw new HttpError('Conclua o movimento pendente antes do teleporte.', 409, 'MOVEMENT_REACTION_PENDING');

    const indice = combatSpatialIndex(combat);
    const origem = spatialBodyOf(indice, { kind: 'combatant', id: unidade.id });
    const cena = indice.scene;
    const destino = input.destino;
    if (!origem?.position || cena.mode !== 'grid-2d' || !isGridAligned(destino, origem.size))
      throw new HttpError('Posicione o combatente e escolha um destino alinhado ao grid.', 409, 'SPATIAL_POSITION_INVALID');
    const espaco = occupiedSpaceOf(destino, origem.size);
    if (!espaco || !spaceWithinScene(espaco, cena))
      throw new HttpError('O destino precisa caber inteiro na cena.', 409, 'SPATIAL_POSITION_INVALID');
    const elevacao = surfaceElevation(cena, destino, origem.size);
    const elevacaoOrigem = origem.elevationFeet ?? surfaceElevation(cena, origem.position, origem.size);
    if (elevacao === null || elevacaoOrigem === null)
      throw new HttpError('Defina a elevação do destino e da origem antes do teleporte.', 409, 'SPATIAL_POSITION_INVALID');
    const distancia = Math.max(anchorDistanceFeet(origem.position, destino), Math.abs(elevacao - elevacaoOrigem));
    if (distancia <= 0 || distancia > 30)
      throw new HttpError('Escolha um destino a até 9 m do combatente.', 409, 'TARGET_OUT_OF_RANGE');
    const visao = evaluateWallSight(cena, origem, { ...origem, position: destino, elevationFeet: elevacao }, indice.obstacles);
    if (visao.result === 'fail' || (visao.result === 'unknown' && !input.visibilidadeConfirmada))
      throw new HttpError(visao.result === 'fail' ? 'O destino está fora da sua visão.' : 'O Mestre precisa confirmar se o destino está visível.',
        409, 'ARCANE_CHARGE_VISIBILITY');
    if (destinationBlockedByWalls(destino, origem.size, indice.obstacles ?? []) ||
        combat.combatants.some(item => {
          if (item.id === unidade.id) return false;
          const corpo = spatialBodyOf(indice, { kind: 'combatant', id: item.id });
          const ocupado = corpo && occupiedSpaceOf(corpo.position, corpo.size);
          return ocupado && occupiedSpacesOverlap(espaco, ocupado);
        })) throw new HttpError('Escolha outro destino desocupado.', 409, 'SPATIAL_POSITION_OCCUPIED');

    economia.arcaneChargeUsed = true;
    await db.combatant.update({
      where: { id: unidade.id },
      data: { spatialPosition: destino, elevationFeet: elevacao, turnEconomy: economia, mechanicalVersion: { increment: 1 } },
    });
    await appendCombatJournal({ combatId: combat.id, actorName: unidade.name, action: 'arcane-charge',
      message: 'Carga Arcana — teleporte usando o Surto de Ação.' }, db);
    return { combat: toCombatDto(await loadCombatById(combat.id, db), actor.role) };
  });
}

import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { economyOf } from '../shared/action-economy.js';
import { combatantCanReact, combatantEffectiveSpeed, type CombatantSourced, type CombatSourced } from './combat.dto.js';
import { validarAliadoDaManobra } from './battle-master-maneuvers.service.js';
import { MANOBRADO, REACOES_DE_RESPOSTA } from './reaction-kinds.js';
import { metersToFeet } from '../shared/weapon-range.js';
import { parseStoredPosition } from './spatial/occupied-space.js';

export interface MovimentoConcedido {
  limitePes: number;
  excluiReatorId: string;
}

export function aliadosParaAtaqueManobrado(combate: CombatSourced, fonte: CombatantSourced) {
  return combate.combatants.filter(aliado => {
    if (aliado.id === fonte.id || aliado.spatialVisibility === 'master-only' ||
        !combatantCanReact(aliado) || !economyOf(aliado.turnEconomy).reactionAvailable ||
        !parseStoredPosition(aliado.spatialPosition) || combatantEffectiveSpeed(aliado) <= 0) return false;
    try {
      validarAliadoDaManobra(combate, fonte, aliado, undefined, 'Ataque Manobrado');
      return true;
    } catch (erro) {
      if (erro instanceof HttpError) return false;
      throw erro;
    }
  });
}

export async function oferecerMovimentoManobrado(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced,
  alvoAtingido: CombatantSourced, aliadoId: string,
) {
  const aliado = aliadosParaAtaqueManobrado(combate, fonte).find(item => item.id === aliadoId);
  if (!aliado) throw new HttpError('O aliado não pode receber o movimento do Ataque Manobrado.', 409, 'MANEUVER_INVALID_CONTEXT');
  await db.reactionOpportunity.create({ data: {
    combatId: combate.id, moverCombatantId: fonte.id, reactorCombatantId: aliado.id, reactorUserId: aliado.ownerUserId,
    kind: MANOBRADO, reachFeet: 0, orderIndex: combate.turnSequence ?? 0, visibilityStatus: 'known-visible',
    options: [], resolution: { alvoAtingidoId: alvoAtingido.id, turno: combate.turnSequence ?? 0 },
  } });
}

/** A concessão vale para o aliado e para o turno do acerto que a originou. */
export async function movimentoManobradoDisponivel(
  db: Prisma.TransactionClient, combate: CombatSourced, aliado: CombatantSourced, id: string,
): Promise<MovimentoConcedido> {
  const janela = await db.reactionOpportunity.findFirst({ where: {
    id, combatId: combate.id, reactorCombatantId: aliado.id, kind: MANOBRADO, status: 'pending',
  } });
  const dados = janela?.resolution as { alvoAtingidoId?: string; turno?: number } | null | undefined;
  if (!janela || !dados?.alvoAtingidoId || dados.turno !== combate.turnSequence ||
      !combatantCanReact(aliado) || !economyOf(aliado.turnEconomy).reactionAvailable)
    throw new HttpError('O movimento concedido ou a Reação não está disponível.', 409, 'REACTION_UNAVAILABLE');
  const primeira = await db.reactionOpportunity.findFirst({
    where: { combatId: combate.id, status: 'pending', kind: { in: REACOES_DE_RESPOSTA } },
    orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }], select: { id: true },
  });
  if (primeira?.id !== janela.id)
    throw new HttpError('Resolva a Reação anterior antes de escolher o trajeto.', 409, 'OPPORTUNITY_NOT_ACTIONABLE');
  return { limitePes: metersToFeet(combatantEffectiveSpeed(aliado)) / 2, excluiReatorId: dados.alvoAtingidoId };
}

export async function movimentoConcedidoDoRecibo(
  db: Prisma.TransactionClient, combateId: string, operationId: string,
): Promise<MovimentoConcedido | undefined> {
  const recibo = await db.combatOperation.findUnique({
    where: { combatId_operationId: { combatId: combateId, operationId } }, select: { snapshot: true },
  });
  const movimento = (recibo?.snapshot as { movement?: { concedido?: MovimentoConcedido } } | null)?.movement?.concedido;
  return movimento;
}

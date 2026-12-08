import type { PendingEffectSave, Prisma } from '@prisma/client';
import { appendCombatJournal } from '../combat-journal.js';
import { loadCombatById } from '../combat-load.js';
import type { CombatantSourced, CombatSourced } from '../combat.dto.js';
import { effectiveSceneConfigOf } from './spatial.types.js';
import { alignmentStepFeet } from './spatial-distance.js';
import { occupiedSpaceOf, parseStoredPosition } from './occupied-space.js';
import { elevationDecisionRequired } from './elevation.js';
import { applyMovementEvaluation, evaluateMovementForState } from './spatial-movement.service.js';
import { formatMetersPtBr } from './spatial-movement.js';
import type { ContinuationSegment } from './opportunity-attack.service.js';

function centro(unidade: CombatantSourced) {
  const posicao = parseStoredPosition(unidade.spatialPosition);
  if (!posicao) return null;
  const espaco = occupiedSpaceOf(posicao, unidade.baseSize ?? 'medium');
  return espaco && { xFeet: posicao.xFeet + espaco.widthFeet / 2, yFeet: posicao.yFeet + espaco.heightFeet / 2 };
}

export function origemDoEmpurrao(fonte: CombatantSourced, alvo: CombatantSourced) {
  const de = centro(fonte), para = centro(alvo);
  const alvoNaOrigem = parseStoredPosition(alvo.spatialPosition);
  return de && para && alvoNaOrigem ? { dx: para.xFeet - de.xFeet, dy: para.yFeet - de.yFeet, alvoNaOrigem: { ...alvoNaOrigem } } : null;
}

export async function aplicarEmpurraoDaManobra(db: Prisma.TransactionClient, pendencia: PendingEffectSave) {
  const combateId = pendencia.groupId?.slice('fighter-maneuver:'.length);
  const dados = (pendencia.resolutionSnapshot as { empurrao?: {
    pes: number;
    origem: ReturnType<typeof origemDoEmpurrao>;
  } } | null)?.empurrao;
  if (!combateId || !dados || dados.pes === 0) return null;
  const combate = await loadCombatById(combateId, db);
  const alvo = combate.combatants.find(unidade => pendencia.targetEntityKind === 'character'
    ? unidade.characterId === pendencia.targetEntityId : unidade.id === pendencia.targetEntityId);
  if (!alvo || combate.status !== 'ACTIVE') return null;
  const log = (message: string) => appendCombatJournal({
    combatId: combateId, actorName: pendencia.casterLabel ?? 'Guerreiro', action: 'pushing-attack', message,
    ...(pendencia.visibility === 'private' ? { private: true } : {}),
  }, db);
  const resultado = await deslocarParaLonge(db, combate, alvo, dados.origem, dados.pes);
  if (resultado.status === 'assistido') {
    await log('Ataque de Empurrão · o Mestre confirma o deslocamento de até ' + formatMetersPtBr(dados.pes) + '.');
    return null;
  }
  if (resultado.status === 'bloqueado') {
    await log('Ataque de Empurrão · sem espaço livre para deslocar o alvo.');
    return null;
  }
  await log('Ataque de Empurrão · alvo deslocado ' + formatMetersPtBr(resultado.distanciaPes) + '.');
  return { combateId, trecho: resultado.trecho };
}

/** Move em linha reta sem gastar deslocamento nem disparar Reações. */
export async function deslocarParaLonge(
  db: Prisma.TransactionClient, combate: CombatSourced, alvo: CombatantSourced,
  origem: ReturnType<typeof origemDoEmpurrao>, pes: number,
): Promise<{ status: 'assistido' } | { status: 'bloqueado' } | {
  status: 'movido'; distanciaPes: number; trecho: ContinuationSegment;
}> {
  const inicio = parseStoredPosition(alvo.spatialPosition);
  if (!origem || !inicio || inicio.xFeet !== origem.alvoNaOrigem.xFeet || inicio.yFeet !== origem.alvoNaOrigem.yFeet ||
      !(origem.dx || origem.dy) || await db.movementIntent.findFirst({
        where: { combatId: combate.id, combatantId: alvo.id, status: 'pending-reaction' }, select: { id: true },
      })) {
    return { status: 'assistido' };
  }
  const cena = effectiveSceneConfigOf(combate);
  if (cena.mode !== 'grid-2d') return { status: 'assistido' };
  const tamanho = alvo.baseSize ?? 'medium';
  const passo = alignmentStepFeet(tamanho);
  const dominante = Math.max(Math.abs(origem.dx), Math.abs(origem.dy));
  const trajeto: ContinuationSegment['path'] = [];
  let autorizado: ReturnType<typeof evaluateMovementForState> | null = null;
  for (let indice = 1; indice * passo <= pes; indice++) {
    trajeto.push({
      xFeet: inicio.xFeet + Math.round(indice * origem.dx / dominante) * passo,
      yFeet: inicio.yFeet + Math.round(indice * origem.dy / dominante) * passo,
    });
    if (elevationDecisionRequired(cena, inicio, tamanho, trajeto, alvo.elevationFeet ?? null)) break;
    const avaliacao = evaluateMovementForState(combate, alvo, trajeto, false, { forcado: true });
    if (!avaliacao.legal) break;
    autorizado = avaliacao;
  }
  if (!autorizado?.destination) {
    return { status: 'bloqueado' };
  }
  await applyMovementEvaluation(db, combate, alvo, { ...autorizado, totalCostFeet: 0 }, { log: false });
  await db.combat.update({ where: { id: combate.id }, data: { version: { increment: 1 } } });
  const trecho: ContinuationSegment = {
    combatantId: alvo.id, from: inicio, to: autorizado.destination,
    path: autorizado.steps.map(passo => passo.position), checkpoint: false,
  };
  return { status: 'movido', distanciaPes: autorizado.totalDistanceFeet, trecho };
}

import { origemDoEmpurrao } from './spatial/pushing-attack.js';
import type { Prisma } from '@prisma/client';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import { MANOBRAS_DE_ACERTO, type ManobraDeAcerto } from '../shared/manobras-de-acerto.js';
import type { CombatantSourced, CombatSourced } from './combat.dto.js';
import { effectiveSizeOf } from './spatial/spatial-size.js';

const grupo = (combateId: string) => `fighter-maneuver:${combateId}`;
export const grupoPresencaFeerica = (combateId: string) => `fey-presence:${combateId}`;
export const EFEITOS_ATE_PROXIMO_TURNO = ['feature.goading-attack', 'feature.menacing-attack',
  'feature.fey-presence.charmed', 'feature.fey-presence.frightened'];

const entidadeDoAlvo = (alvo: CombatantSourced) => alvo.characterId
  ? { kind: 'character' as const, id: alvo.characterId }
  : { kind: 'combatant' as const, id: alvo.id };

export async function abrirSalvaguardaDeManobra(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced, alvo: CombatantSourced,
  manobra: ManobraDeAcerto, cd: number, operationId: string, autorId: string, empurrarPes = 15, itemDesarmeId?: string,
) {
  const habilidade = MANOBRAS_DE_ACERTO[manobra];
  if (!fonte.characterId || !habilidade.salvaguarda) return null;
  const tamanho = effectiveSizeOf(alvo.baseSize ?? 'medium');
  if ((manobra === 'trip-attack' || manobra === 'pushing-attack') && (tamanho === 'huge' || tamanho === 'gargantuan')) return null;
  if (manobra === 'pushing-attack' && empurrarPes === 0) return null;
  const entidade = entidadeDoAlvo(alvo);
  await db.pendingEffectSave.create({ data: {
    definitionId: `feature.${manobra}`, groupId: grupo(combate.id),
    sourceLabel: habilidade.nome, casterEntityKind: 'character', casterEntityId: fonte.characterId, casterLabel: fonte.name,
    targetEntityKind: entidade.kind, targetEntityId: entidade.id, ability: habilidade.salvaguarda, dc: cd,
    operationId: `maneuver:${operationId}`, fingerprint: operationId, createdBy: autorId,
    visibility: entidade.kind === 'character' ? 'public' : 'private',
    resolutionSnapshot: { turnoDaManobra: combate.turnSequence ?? 0, ...(itemDesarmeId ? { itemDesarmeId } : {}),
      ...(manobra === 'pushing-attack' ? { empurrao: { pes: empurrarPes, origem: origemDoEmpurrao(fonte, alvo) } } : {}),
    },
  } });
  return entidade;
}

export async function ataqueProvocado(
  db: Prisma.TransactionClient, combateId: string, fonte: CombatantSourced, alvo: CombatantSourced,
) {
  const atacante = entidadeDoAlvo(fonte);
  return !!await db.effectInstance.findFirst({
    where: {
      definitionId: 'feature.goading-attack', groupId: grupo(combateId), status: 'active',
      targetEntityKind: atacante.kind, targetEntityId: atacante.id,
      ...(alvo.characterId ? { sourceEntityId: { not: alvo.characterId } } : {}),
    },
    select: { id: true },
  });
}

export async function expirarManobrasComSalvaguarda(
  db: Prisma.TransactionClient, combate: CombatSourced, fonteId?: string, turnoPulado = false,
) {
  const expiraNoTurno = { definitionId: { in: EFEITOS_ATE_PROXIMO_TURNO } };
  const grupos = { groupId: { in: [grupo(combate.id), grupoPresencaFeerica(combate.id)] } };
  const onde = { ...grupos, ...(fonteId ? expiraNoTurno : {}) };
  const turno = combate.turnSequence ?? 0;
  const janela = {
    OR: [
      { resolutionSnapshot: { path: ['turnoDaManobra'], lt: turno } },
      ...(turnoPulado ? [{ resolutionSnapshot: { path: ['turnoDaManobra'], equals: turno } }] : []),
    ],
  };
  const pendentes = await db.pendingEffectSave.findMany({
    where: {
      ...onde, status: 'pending',
      ...(fonteId ? { casterEntityId: fonteId, ...janela } : {}),
    }, select: { id: true, targetEntityKind: true, targetEntityId: true },
  });
  if (pendentes.length) await db.pendingEffectSave.updateMany({
    where: { id: { in: pendentes.map(item => item.id) }, status: 'pending' },
    data: { status: 'cancelled', resolvedAt: new Date() },
  });
  const efeitos = await endEffectInstances({
    ...grupos, ...expiraNoTurno,
    ...(fonteId ? { sourceEntityId: fonteId, OR: [
      { durationSnapshot: { path: ['turnoDaManobra'], lt: turno } },
      ...(turnoPulado ? [{ durationSnapshot: { path: ['turnoDaManobra'], equals: turno } }] : []),
    ] } : {}),
  }, fonteId ? 'duration-expired' : 'source-ended', db);
  return {
    efeitos: efeitos.map(item => item.target),
    pendentes: pendentes.map(item => ({ kind: item.targetEntityKind as 'character' | 'combatant', id: item.targetEntityId })),
  };
}

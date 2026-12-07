import type { Prisma } from '@prisma/client';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import type { CombatantSourced } from './combat.dto.js';

const definicao = 'feature.distracting-strike';
const grupo = (combateId: string) => `distracting-strike:${combateId}`;

function entidadeDoAlvo(alvo: CombatantSourced) {
  return alvo.characterId
    ? { kind: 'character' as const, id: alvo.characterId }
    : { kind: 'combatant' as const, id: alvo.id };
}

export async function registrarAtaqueDistrativo(
  db: Prisma.TransactionClient, combateId: string, fonte: CombatantSourced,
  alvo: CombatantSourced, operacaoId: string, autorId: string,
) {
  if (!fonte.characterId) return null;
  const entidade = entidadeDoAlvo(alvo);
  const identidade = {
    definitionId: definicao, groupId: grupo(combateId),
    sourceEntityKind: 'character', sourceEntityId: fonte.characterId,
    targetEntityKind: entidade.kind, targetEntityId: entidade.id,
  };
  await endEffectInstances(identidade, 'replaced', db);
  await db.effectInstance.create({ data: {
    ...identidade, label: 'Ataque Distrativo', sourceType: 'feature', sourceId: operacaoId,
    sourceLabel: fonte.name, createdBy: autorId, modifiers: [], conditions: [],
    visibility: alvo.spatialVisibility === 'master-only' ? 'private' : 'public',
  } });
  return entidade;
}

export async function consumirAtaqueDistrativo(
  db: Prisma.TransactionClient, combateId: string, atacante: CombatantSourced, alvo: CombatantSourced,
) {
  const entidade = entidadeDoAlvo(alvo);
  return endEffectInstances({
    definitionId: definicao, groupId: grupo(combateId),
    targetEntityKind: entidade.kind, targetEntityId: entidade.id,
    ...(atacante.characterId ? { sourceEntityId: { not: atacante.characterId } } : {}),
  }, 'consumed', db);
}

export function expirarAtaquesDistrativos(db: Prisma.TransactionClient, combateId: string, fonteId?: string) {
  return endEffectInstances({
    definitionId: definicao, groupId: grupo(combateId),
    ...(fonteId ? { sourceEntityId: fonteId } : {}),
  }, fonteId ? 'duration-expired' : 'source-ended', db);
}

import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { dadosDeFintaSchema } from '../shared/manobras-de-acerto.js';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import type { CombatSourced, CombatantSourced } from './combat.dto.js';

const definicao = 'feature.feinting-attack';
const grupo = (combateId: string) => `feinting-attack:${combateId}`;

const entidadeDoAlvo = (alvo: CombatantSourced) => alvo.characterId
  ? { kind: 'character' as const, id: alvo.characterId }
  : { kind: 'combatant' as const, id: alvo.id };

export async function registrarFinta(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced, alvo: CombatantSourced,
  dados: z.infer<typeof dadosDeFintaSchema>, operationId: string, autorId: string,
) {
  const entidade = entidadeDoAlvo(alvo);
  const identidade = { definitionId: definicao, groupId: grupo(combate.id), sourceEntityId: fonte.characterId! };
  await endEffectInstances(identidade, 'replaced', db);
  await db.effectInstance.create({ data: {
    ...identidade, sourceEntityKind: 'character', sourceType: 'feature', sourceId: operationId,
    sourceLabel: fonte.name, label: 'Ataque de Finta', createdBy: autorId, visibility: 'private',
    targetEntityKind: entidade.kind, targetEntityId: entidade.id, modifiers: [], conditions: [],
    durationSnapshot: { ...dados, turno: combate.turnSequence ?? 0 },
  } });
  return entidade;
}

export async function fintaAtiva(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced, alvo: CombatantSourced,
) {
  if (!fonte.characterId) return null;
  const entidade = entidadeDoAlvo(alvo);
  const marca = await db.effectInstance.findFirst({ where: {
    definitionId: definicao, groupId: grupo(combate.id), sourceEntityId: fonte.characterId, status: 'active',
    targetEntityKind: entidade.kind, targetEntityId: entidade.id,
    durationSnapshot: { path: ['turno'], equals: combate.turnSequence ?? 0 },
  }, select: { id: true, durationSnapshot: true } });
  const dados = dadosDeFintaSchema.safeParse(marca?.durationSnapshot);
  return marca && dados.success ? { id: marca.id, dados: dados.data, entidade } : null;
}

export function expirarFintas(db: Prisma.TransactionClient, combateId: string, fonteId?: string) {
  return endEffectInstances({
    definitionId: definicao, groupId: grupo(combateId), ...(fonteId ? { sourceEntityId: fonteId } : {}),
  }, fonteId ? 'duration-expired' : 'source-ended', db);
}

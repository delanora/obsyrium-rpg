import type { PendingEffectSave, Prisma } from '@prisma/client';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import { getMulticlassFeatures, normalizeClassEntries } from '../shared/classes.js';
import type { CombatSourced, CombatantSourced } from './combat.dto.js';

const definicao = 'feature.eldritch-strike';
const grupo = (combatId: string) => `eldritch-strike:${combatId}`;

export async function registrarGolpeMistico(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced,
  alvo: CombatantSourced, operationId: string, autorId: string,
) {
  if (!fonte.character || !getMulticlassFeatures(normalizeClassEntries(fonte.character.classes))
    .some(recurso => recurso.id === 'eldritch-strike')) return null;
  const entidade = alvo.characterId ? { kind: 'character' as const, id: alvo.characterId }
    : { kind: 'combatant' as const, id: alvo.id };
  const identidade = {
    definitionId: definicao, groupId: grupo(combate.id),
    sourceEntityKind: 'character', sourceEntityId: fonte.character.id,
    targetEntityKind: entidade.kind, targetEntityId: entidade.id,
  };
  await endEffectInstances(identidade, 'replaced', db);
  await db.effectInstance.create({ data: {
    ...identidade, label: 'Golpe Místico', sourceType: 'feature', sourceId: operationId,
    sourceLabel: fonte.name, createdBy: autorId,
    visibility: alvo.spatialVisibility === 'master-only' ? 'private' : 'public',
    modifiers: [], conditions: [], durationSnapshot: { turnoDoGolpe: combate.turnSequence ?? 0 },
  } });
  return entidade;
}

/** Só a salvaguarda de uma magia da própria fonte pode consumir a marca. */
export async function golpeMisticoDaSalvaguarda(db: Prisma.TransactionClient, combatId: string, pending: PendingEffectSave) {
  if (pending.casterEntityKind !== 'character' || pending.creatureAreaUseId) return null;
  if (!pending.spellCastId) {
    if (!pending.effectInstanceId) return null;
    const efeito = await db.effectInstance.findUnique({
      where: { id: pending.effectInstanceId }, select: { sourceType: true },
    });
    if (efeito?.sourceType !== 'spell') return null;
  }
  return db.effectInstance.findFirst({
    where: { definitionId: definicao, groupId: grupo(combatId), status: 'active',
      sourceEntityKind: 'character', sourceEntityId: pending.casterEntityId,
      targetEntityKind: pending.targetEntityKind, targetEntityId: pending.targetEntityId },
    select: { id: true },
  });
}

export async function expirarGolpesMisticos(
  db: Prisma.TransactionClient, combate: CombatSourced, combatenteId?: string, turnoPulado = false,
) {
  const onde = { definitionId: definicao, groupId: grupo(combate.id) };
  if (!combatenteId) return endEffectInstances(onde, 'source-ended', db);
  const marcas = await db.effectInstance.findMany({
    where: { ...onde, sourceEntityId: combatenteId, status: 'active' },
    select: { id: true, durationSnapshot: true },
  });
  const ids = marcas.filter(marca => {
    const turno = (marca.durationSnapshot as { turnoDoGolpe?: number } | null)?.turnoDoGolpe;
    const turnoAtual = combate.turnSequence ?? 0;
    return turno === undefined || turno < turnoAtual || (turnoPulado && turno === turnoAtual);
  }).map(marca => marca.id);
  return ids.length ? endEffectInstances({ id: { in: ids } }, 'duration-expired', db) : [];
}

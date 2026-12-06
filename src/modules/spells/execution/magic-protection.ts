import type { Prisma } from '@prisma/client';
import { HttpError } from '../../../lib/http-error.js';
import type { CombatSourced } from '../../combat/combat.dto.js';
import { combatSpatialIndex } from '../../combat/spatial/spatial-distance.service.js';
import { obstacleCoverProvider } from '../../combat/spatial/obstacle-cover.js';
import { loadEntity } from '../../mechanical/mechanical.service.js';
import { entitySchema } from '../../shared/conditions.js';
import { resolveAttackDamageSpell } from './attack-damage-resolution.js';
import { finishReceipts } from './cutting-words-magic.js';
import { magicProtectionCheckpoint } from './magic-inspiration-checkpoint.js';
import { toSpellCastDto } from './spell-cast.dto.js';
import { spellExecutionDefinition } from './spell-execution-registry.js';

export async function retomarMagiaProtegida(
  db: Prisma.TransactionClient, combate: CombatSourced, castId: string, indice: number, usou: boolean,
) {
  const cast = await db.spellCast.findUnique({ where: { id: castId } });
  const checkpoint = magicProtectionCheckpoint(cast?.resolutionSnapshot);
  const definicao = cast && spellExecutionDefinition(cast.spellId);
  if (!cast || cast.status !== 'resolving' || cast.combatId !== combate.id || !checkpoint ||
      checkpoint.index !== indice || checkpoint.turnSequence !== (combate.turnSequence ?? 0) ||
      definicao?.resolution.kind !== 'attack-damage')
    throw new HttpError('O ataque mágico não aguarda mais Proteção.', 409, 'CONFLICT');
  const caster = await loadEntity(entitySchema.parse({ kind: cast.casterEntityKind, id: cast.casterEntityId }), db);
  const assignments = await Promise.all(checkpoint.assignments.map(entidade => loadEntity(entidade, db)));
  const resultado = await resolveAttackDamageSpell(db, cast, { caster, assignments }, definicao, {
    protectionContinuation: { checkpoint, usou },
    coverConfirmations: checkpoint.coverConfirmations,
    coverProvider: obstacleCoverProvider(combatSpatialIndex(combate)),
  });
  if (resultado.cast.status === 'resolved') {
    await finishReceipts(db, combate.id, checkpoint, toSpellCastDto(resultado.cast));
    await (await import('../../combat/spatial/opportunity-attack.service.js')).settleOpportunitySpell(db, cast.id);
  }
  return resultado;
}

export async function cancelarMagiaProtegida(db: Prisma.TransactionClient, combatId: string, castId: string) {
  const cast = await db.spellCast.findUnique({ where: { id: castId } });
  const checkpoint = magicProtectionCheckpoint(cast?.resolutionSnapshot);
  if (!cast || cast.combatId !== combatId || cast.status !== 'resolving' || !checkpoint)
    throw new HttpError('O ataque mágico não aguarda mais Proteção.', 409, 'CONFLICT');
  const cancelada = await db.spellCast.update({ where: { id: castId }, data: {
    status: 'cancelled', outcome: 'cancelled', resolutionReason: 'protection-cancelled', resolvedAt: new Date(),
  } });
  await finishReceipts(db, combatId, checkpoint, toSpellCastDto(cancelada));
  await (await import('../../combat/spatial/opportunity-attack.service.js')).settleOpportunitySpell(db, castId);
}

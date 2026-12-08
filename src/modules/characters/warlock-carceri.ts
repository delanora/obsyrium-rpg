import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { loadCombatById } from '../combat/combat-load.js';
import { combatSpatialIndex, gridSpatialProvider } from '../combat/spatial/spatial-distance.service.js';
import { loadEntity, type LoadedEntity } from '../mechanical/mechanical.service.js';
import { mechanicalStateOf, type MechanicalEntity } from '../shared/conditions.js';
import { creatureTypeOf, creatureTypeMatches } from '../shared/creature-types.js';
import { canSee } from '../shared/vision.js';

export const CORRENTES_DE_CARCERE = 'chains-of-carceri';
const tipos = ['celestial', 'elemental', 'fiend', 'ínfero', 'corruptor'];

async function usadoDesdeDescanso(db: Prisma.TransactionClient, fichaId: string, identidade: MechanicalEntity) {
  const descanso = await db.longRestSession.findFirst({
    where: { characterId: fichaId, status: 'COMPLETED', completedAt: { not: null } },
    orderBy: { completedAt: 'desc' }, select: { completedAt: true },
  });
  return Boolean(await db.spellCast.findFirst({
    where: {
      casterEntityKind: 'character', casterEntityId: fichaId, spellId: 'hold-monster',
      ...(descanso?.completedAt ? { createdAt: { gt: descanso.completedAt } } : {}),
      targetingSnapshot: { path: ['identidadeAlvo'], equals: identidade },
    }, select: { id: true },
  }));
}

async function alvoValido(
  db: Prisma.TransactionClient, origem: LoadedEntity, alvo: MechanicalEntity,
): Promise<MechanicalEntity> {
  const destino = await loadEntity(alvo, db);
  const tipoFamiliar = destino.state.familiarNoCombate?.natureza;
  if (destino.state.familiarNoCombate?.recolhido || destino.hpCurrent <= 0 ||
      !creatureTypeMatches(tipoFamiliar ?? await creatureTypeOf(destino.entity, db), tipos)) {
    throw new HttpError('Escolha um celestial, elemental ou ínfero presente.', 409, 'CARCERI_TARGET_TYPE');
  }
  if (!canSee(origem.state, destino.state)) throw new HttpError('O Bruxo precisa enxergar o alvo.', 409, 'SPELL_TARGET_NOT_VISIBLE');
  if (!origem.combat) {
    if (destino.combat || destino.entity.kind !== 'creature')
      throw new HttpError('Escolha uma criatura da exploração.', 409, 'SPELL_TARGET_INVALID');
    return destino.entity;
  }
  if (origem.combat.status !== 'ACTIVE' || destino.combat?.id !== origem.combat.id || alvo.kind !== 'combatant')
    throw new HttpError('Escolha uma criatura deste encontro.', 409, 'SPELL_TARGET_INVALID');
  const combate = await loadCombatById(origem.combat.id, db);
  const provider = gridSpatialProvider(combatSpatialIndex(combate));
  if (provider.evaluateRange(origem.entity, destino.entity, 90) === 'fail')
    throw new HttpError('O alvo precisa estar a até 27 m.', 409, 'SPELL_TARGET_OUT_OF_RANGE');
  if (provider.evaluateSightGeometry(origem.entity, destino.entity) === 'fail' ||
      provider.evaluateClearPath(origem.entity, destino.entity) === 'fail')
    throw new HttpError('O alvo precisa estar à vista e com caminho livre.', 409, 'SPELL_TARGET_NOT_VISIBLE');
  const unidade = combate.combatants.find(item => item.id === alvo.id);
  if (destino.state.familiarNoCombate) return { kind: 'combatant', id: destino.state.familiarNoCombate.id };
  return unidade?.creature?.kind === 'NPC' ? { kind: 'creature', id: unidade.creature.id } : destino.entity;
}

export async function opcoesAlvosCarcere(db: Prisma.TransactionClient, origem: LoadedEntity) {
  if (origem.combat) {
    const combate = await loadCombatById(origem.combat.id, db);
    return combate.combatants.flatMap(unidade => {
      const registro = mechanicalStateOf(unidade.mechanicalState).familiarNoCombate;
      const tipo = registro?.natureza === 'celestial' ? 'celestial' : registro?.natureza === 'fiend' ? 'fiend' : unidade.creature?.type;
      return creatureTypeMatches(tipo, tipos) && !registro?.recolhido && (unidade.hpCurrent ?? unidade.creature?.hpCurrent ?? 0) > 0
        ? [{ kind: 'combatant' as const, id: unidade.id, nome: unidade.name }] : [];
    });
  }
  const criaturas = await db.creature.findMany({ where: { hpCurrent: { gt: 0 } }, select: { id: true, type: true, name: true } });
  return criaturas.filter(item => creatureTypeMatches(item.type, tipos)).map(item => ({ kind: 'creature' as const, id: item.id, nome: item.name }));
}

/** O alvo é revalidado antes do gasto. O recibo da conjuração registra a identidade para o descanso longo. */
export async function identidadeDoAlvoCarcere(db: Prisma.TransactionClient, fichaId: string, alvo: MechanicalEntity) {
  let origem = await loadEntity({ kind: 'character', id: fichaId }, db);
  if (origem.combat) {
    const combateId = origem.combat.id;
    await db.$queryRaw`SELECT id FROM combats WHERE id = ${combateId} FOR UPDATE`;
    origem = await loadEntity(origem.entity, db);
    if (origem.combat?.id !== combateId) throw new HttpError('O encontro mudou.', 409, 'CONFLICT');
  }
  const identidade = await alvoValido(db, origem, alvo);
  if (await usadoDesdeDescanso(db, fichaId, identidade)) {
    throw new HttpError('Espere um descanso longo para usar Correntes de Cárcere no mesmo alvo.', 409, 'CARCERI_TARGET_SPENT');
  }
  return identidade;
}

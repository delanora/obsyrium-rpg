import type { Prisma } from '@prisma/client';
import { HttpError } from '../../../lib/http-error.js';
import { combatantCanReact, type CombatSourced } from '../../combat/combat.dto.js';
import { loadCombatById } from '../../combat/combat-load.js';
import { combatSpatialIndex, gridSpatialProvider } from '../../combat/spatial/spatial-distance.service.js';
import type { LoadedEntity } from '../../mechanical/mechanical.service.js';
import { economyOf, spendEconomy } from '../../shared/action-economy.js';
import { normalizeClassEntries, normalizeClassState } from '../../shared/classes.js';
import { mechanicalStateOf } from '../../shared/conditions.js';
import type { SpellExecutionDefinition } from './spell-execution-definition.js';

type Unidade = CombatSourced['combatants'][number];

export function permiteToquePeloFamiliar(execution: SpellExecutionDefinition | null) {
  return execution?.targeting.kind === 'creatures' && execution.targeting.range.kind === 'touch' &&
    execution.resolution.kind === 'immediate-healing';
}

function familiarDisponivel(combate: CombatSourced, conjurador: LoadedEntity) {
  const ficha = combate.combatants.find(unidade => unidade.characterId === conjurador.entity.id)?.character;
  if (!ficha) return;
  const vinculo = mechanicalStateOf(ficha.mechanicalState).familiarDoBruxo;
  if (!vinculo || vinculo.recolhido || vinculo.perdido ||
      !normalizeClassEntries(ficha.classes).some(classe => classe.classKey === 'warlock' && classe.level >= 3) ||
      !normalizeClassState(ficha.classState).choices['pact-boon']?.includes('chain')) return;
  return combate.combatants.find(unidade => {
    const instancia = mechanicalStateOf(unidade.mechanicalState).familiarNoCombate;
    return instancia?.fichaId === ficha.id && instancia.id === vinculo.id &&
      instancia.manifestacao === vinculo.manifestacao && instancia.forma === vinculo.forma &&
      unidade.ownerUserId === ficha.userId && unidade.initiative !== null && combatantCanReact(unidade) &&
      economyOf(unidade.turnEconomy).reactionAvailable;
  });
}

export async function toquePeloFamiliar(db: Prisma.TransactionClient, conjurador: LoadedEntity) {
  if (conjurador.entity.kind !== 'character' || conjurador.combat?.status !== 'ACTIVE') return;
  const combate = await loadCombatById(conjurador.combat.id, db);
  if (combate.status !== 'ACTIVE') return;
  const familiar = familiarDisponivel(combate, conjurador);
  if (!familiar) return;
  const entidade = { kind: 'combatant' as const, id: familiar.id };
  const alcance = gridSpatialProvider(combatSpatialIndex(combate)).evaluateRange(conjurador.entity, entidade, 100);
  return { familiar, entidade, alcance };
}

export async function gastarReacaoDoFamiliar(db: Prisma.TransactionClient, familiar: Unidade) {
  const economia = economyOf(familiar.turnEconomy);
  spendEconomy(economia, 'reaction');
  const salvo = await db.combatant.updateMany({
    where: { id: familiar.id, mechanicalVersion: familiar.mechanicalVersion },
    data: { turnEconomy: economia, mechanicalVersion: { increment: 1 } },
  });
  if (!salvo.count) throw new HttpError('O estado do familiar mudou durante a conjuração.', 409, 'CONFLICT');
}

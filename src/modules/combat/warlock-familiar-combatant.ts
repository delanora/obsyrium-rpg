import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { abilityModifier } from '../shared/dnd5e.js';
import { normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { mechanicalStateOf, type MechanicalState } from '../shared/conditions.js';
import { deathStateOf } from '../shared/death.js';
import { FORMAS_FAMILIAR } from '../shared/warlock-familiar.js';
import type { AddParticipantsInput } from './combat.schema.js';
import type { CombatSourced } from './combat.dto.js';
import { FORMAS_NO_COMBATE } from './familiar-statblocks.js';

export async function adicionarFamiliar(
  db: Prisma.TransactionClient, combate: CombatSourced, pedido: NonNullable<AddParticipantsInput['familiar']>,
) {
  const ficha = combate.combatants.find(unidade => unidade.characterId === pedido.fichaId)?.character;
  if (!ficha) throw new HttpError('Inclua a ficha do Bruxo no encontro primeiro.', 409, 'CHAIN_FAMILIAR_UNAVAILABLE');
  const vinculo = mechanicalStateOf(ficha.mechanicalState).familiarDoBruxo;
  if (!vinculo || vinculo.perdido || vinculo.recolhido ||
      !normalizeClassEntries(ficha.classes).some(classe => classe.classKey === 'warlock' && classe.level >= 3) ||
      !normalizeClassState(ficha.classState).choices['pact-boon']?.includes('chain')) {
    throw new HttpError('A ficha não tem um familiar disponível do Pacto da Corrente.', 409, 'CHAIN_FAMILIAR_UNAVAILABLE');
  }
  if (combate.combatants.some(unidade => mechanicalStateOf(unidade.mechanicalState).familiarNoCombate?.id === vinculo.id &&
      !deathStateOf(unidade.deathState).dead)) {
    throw new HttpError('Este familiar já participa do encontro.', 409, 'CONFLICT');
  }
  const forma = FORMAS_NO_COMBATE[vinculo.forma];
  return db.combatant.create({ data: {
    combatId: combate.id,
    kind: 'CREATURE',
    sideKey: combate.combatants.find(unidade => unidade.characterId === ficha.id)?.sideKey ?? 'players',
    firstTurnPending: combate.status === 'ACTIVE',
    ownerUserId: ficha.userId,
    name: `${FORMAS_FAMILIAR[vinculo.forma]} · ${ficha.name}`,
    dexterityMod: abilityModifier(forma.destreza),
    hpCurrent: Math.min(vinculo.pv ?? forma.pv, forma.pv),
    hpMax: forma.pv,
    armorClass: forma.ca,
    mechanicalState: { familiarNoCombate: {
      id: vinculo.id, fichaId: ficha.id, forma: vinculo.forma, natureza: vinculo.natureza,
      ...(vinculo.manifestacao ? { manifestacao: vinculo.manifestacao } : {}),
    } },
    ...(pedido.position ? { spatialPosition: pedido.position } : {}),
  } });
}

/** A ficha mantém os PV da manifestação mesmo ao sair do encontro. */
export async function registrarPvDoFamiliar(
  db: Prisma.TransactionClient, familiar: NonNullable<MechanicalState['familiarNoCombate']>, pv: number,
) {
  const ficha = await db.character.findUnique({ where: { id: familiar.fichaId } });
  if (!ficha) return null;
  const estado = mechanicalStateOf(ficha.mechanicalState);
  const vinculo = estado.familiarDoBruxo;
  if (!vinculo || vinculo.id !== familiar.id || vinculo.manifestacao !== familiar.manifestacao || vinculo.perdido ||
      vinculo.pv === pv) return null;
  vinculo.pv = pv;
  if (pv === 0) vinculo.perdido = true;
  const salvo = await db.character.updateMany({ where: { id: ficha.id, version: ficha.version },
    data: { mechanicalState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
  if (!salvo.count) throw new HttpError('A ficha do Bruxo mudou durante a resolução dos PV do familiar.', 409, 'CONFLICT');
  return ficha.id;
}

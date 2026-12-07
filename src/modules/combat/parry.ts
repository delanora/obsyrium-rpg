import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { effectiveAbilitiesOf } from '../characters/armor-class.js';
import { characterClassAdjustments } from '../characters/characters.dto.js';
import { conheceManobra, dadoDeSuperioridade, gastarDadoDeSuperioridade } from '../characters/combat-superiority.service.js';
import { economyOf, spendEconomy } from '../shared/action-economy.js';
import { abilityModifier } from '../shared/dnd5e.js';
import { combatantCanReact, type CombatantSourced } from './combat.dto.js';

export function apararDisponivel(unidade: CombatantSourced) {
  const ficha = unidade.character;
  if (!ficha || !combatantCanReact(unidade) || !economyOf(unidade.turnEconomy).reactionAvailable ||
      !conheceManobra(ficha, 'parry') ||
      !characterClassAdjustments(ficha).resources.some(recurso => recurso.id === 'superiority-dice' && recurso.remaining > 0)) return null;
  return dadoDeSuperioridade(ficha, 'parry');
}

export async function gastarAparar(db: Prisma.TransactionClient, unidade: CombatantSourced) {
  const ficha = unidade.character;
  if (!ficha || !apararDisponivel(unidade)) throw new HttpError('Aparar exige uma Reação e um dado de superioridade.', 409, 'REACTION_UNAVAILABLE');
  const economia = economyOf(unidade.turnEconomy);
  spendEconomy(economia, 'reaction');
  const { faces, dado } = await gastarDadoDeSuperioridade(db, ficha, 'parry');
  const destreza = abilityModifier(effectiveAbilitiesOf(ficha, characterClassAdjustments(ficha)).dexterity);
  await db.combatant.update({ where: { id: unidade.id }, data: { turnEconomy: economia } });
  return { faces, dado, destreza, reducao: Math.max(0, dado + destreza) };
}

/** A parcela indicada absorve primeiro a redução. O excedente segue na ordem da rolagem. */
export function distribuirAparar(parcelas: readonly { rawAmount: number }[], principal: number | undefined, reducao: number) {
  const disponiveis = parcelas.flatMap((parcela, indice) => parcela.rawAmount > 0 ? [indice] : []);
  const escolhido = principal ?? (disponiveis.length === 1 ? disponiveis[0] : undefined);
  if (escolhido === undefined || !disponiveis.includes(escolhido))
    throw new HttpError('Escolha uma parcela de dano disponível para Aparar.', 400, 'DAMAGE_COMPONENT_REQUIRED');
  let restante = reducao;
  return [escolhido, ...disponiveis.filter(indice => indice !== escolhido)].flatMap(indice => {
    const abatido = Math.min(restante, parcelas[indice]!.rawAmount);
    restante -= abatido;
    return abatido > 0 ? [{ indice, abatido }] : [];
  });
}

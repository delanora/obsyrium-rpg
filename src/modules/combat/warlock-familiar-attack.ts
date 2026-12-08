import { z } from 'zod';
import { HttpError } from '../../lib/http-error.js';
import { deriveAttackActionLimit, economyOf, recordAttack } from '../shared/action-economy.js';
import { normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { deriveConditionEffects, mechanicalStateOf } from '../shared/conditions.js';
import { deathBlocksActions } from '../shared/death.js';
import { appendCombatJournal } from './combat-journal.js';
import { combatantCanReact, combatantDeathState, combatantMechanicalState, orderCombatants } from './combat.dto.js';
import { combatOperationSchema } from './combat.schema.js';
import { resolveAttack, type CombatActor } from './combat.service.js';

export const ataqueFamiliarSchema = combatOperationSchema.extend({
  bruxoId: z.string().min(1),
  familiarId: z.string().min(1),
  targetCombatantId: z.string().min(1),
  attackId: z.string().min(1),
}).strict();

export function ataqueDoFamiliar(ator: CombatActor, pedido: z.infer<typeof ataqueFamiliarSchema>) {
  const { bruxoId, familiarId, ...ataque } = pedido;
  return resolveAttack(ator, { ...ataque, attackerCombatantId: familiarId }, {
    operationType: 'chain-familiar-attack',
    operationInput: pedido,
    forcedReaction: true,
    ataqueFamiliar: true,
    beforeAttack: async ({ db, combat }) => {
      const bruxo = combat.combatants.find(unidade => unidade.id === bruxoId);
      const familiar = combat.combatants.find(unidade => unidade.id === familiarId);
      if (!bruxo?.character || !familiar ||
          (ator.role !== 'MASTER' && bruxo.ownerUserId !== ator.userId) ||
          familiar.ownerUserId !== bruxo.ownerUserId) {
        throw new HttpError('Escolha o familiar do seu Bruxo.', 403, 'FORBIDDEN');
      }
      const ficha = bruxo.character;
      const vinculo = mechanicalStateOf(ficha.mechanicalState).familiarDoBruxo;
      const instancia = mechanicalStateOf(familiar.mechanicalState).familiarNoCombate;
      const classes = normalizeClassEntries(ficha.classes);
      if (!vinculo || vinculo.perdido || vinculo.recolhido || !instancia || instancia.id !== vinculo.id ||
          instancia.fichaId !== ficha.id || instancia.forma !== vinculo.forma || instancia.manifestacao !== vinculo.manifestacao ||
          !classes.some(classe => classe.classKey === 'warlock' && classe.level >= 3) ||
          !normalizeClassState(ficha.classState).choices['pact-boon']?.includes('chain')) {
        throw new HttpError('Este familiar está indisponível para o Pacto da Corrente.', 409, 'CHAIN_FAMILIAR_UNAVAILABLE');
      }
      if (orderCombatants(combat.combatants)[combat.currentIndex]?.id !== bruxo.id ||
          ficha.hpCurrent <= 0 || deathBlocksActions(combatantDeathState(bruxo)) ||
          !deriveConditionEffects(combatantMechanicalState(bruxo)).canAct ||
          familiar.initiative === null || !combatantCanReact(familiar) || !economyOf(familiar.turnEconomy).reactionAvailable) {
        throw new HttpError('O Bruxo precisa estar apto no próprio turno e o familiar precisa ter uma Reação.', 409, 'REACTION_UNAVAILABLE');
      }
      const economia = economyOf(bruxo.turnEconomy);
      const limite = deriveAttackActionLimit(classes);
      const emCurso = economia.attackAction;
      recordAttack(economia, limite, pedido.operationId,
        emCurso && emCurso.attacksMade < emCurso.attacksAllowed ? emCurso.attackActionId : undefined);
      await db.combatant.update({ where: { id: bruxo.id }, data: { turnEconomy: economia } });
      await appendCombatJournal({ combatId: combat.id, actorName: bruxo.name, action: 'chain-familiar-attack',
        message: 'Pacto da Corrente · cedeu um ataque para o familiar usar a Reação.' }, db);
    },
  });
}

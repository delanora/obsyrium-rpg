import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { gastarDadoDeSuperioridade } from '../characters/combat-superiority.service.js';
import { deriveAttackActionLimit, economyOf, recordAttack, spendEconomy } from '../shared/action-economy.js';
import { normalizeClassEntries } from '../shared/classes.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { deathBlocksActions } from '../shared/death.js';
import { appendCombatJournal } from './combat-journal.js';
import {
  combatantAttacks, combatantCanReact, combatantDeathState, combatantMechanicalState, orderCombatants, toCombatDto,
  type CombatSourced, type CombatantSourced,
} from './combat.dto.js';
import { loadCombatById } from './combat-load.js';
import { publishCharacter, runCombatOperation, type CombatActor } from './combat.service.js';
import { COMANDO } from './reaction-kinds.js';
import { reunirSchema, validarAliadoDaManobra } from './battle-master-maneuvers.service.js';
import { combatSpatialIndex, evaluateEntityDistance, gridSpatialProvider } from './spatial/spatial-distance.service.js';
import { evaluateRange } from './spatial/spatial-range.js';
import type { OpportunityOption } from './spatial/opportunity-attack.js';
import type { z } from 'zod';

export function opcoesDoAtaqueConcedido(combate: CombatSourced, aliado: CombatantSourced): OpportunityOption[] {
  const indice = combatSpatialIndex(combate);
  const espaco = gridSpatialProvider(indice);
  const origem = { kind: 'combatant', id: aliado.id } as const;
  const armas = combatantAttacks(aliado).filter(ataque =>
    !ataque.blocked && ataque.id !== 'unarmed' && !ataque.id.startsWith('offhand:'));
  return combate.combatants.flatMap(alvo => {
    if (alvo.id === aliado.id || alvo.spatialVisibility === 'master-only' || combatantDeathState(alvo).dead) return [];
    const destino = { kind: 'combatant', id: alvo.id } as const;
    const distancia = evaluateEntityDistance(indice, origem, destino);
    if (espaco.evaluateClearPath(origem, destino) === 'fail') return [];
    return armas.flatMap(ataque => {
      const limite = evaluateRange({
        distance: distancia, reachFeet: ataque.reachFeet ?? null,
        normalRangeFeet: ataque.normalRangeFeet ?? null, longRangeFeet: ataque.longRangeFeet ?? null,
      });
      if (limite.status === 'out-of-range') return [];
      return [{
        id: ataque.id + '@' + alvo.id, attackId: ataque.id, targetCombatantId: alvo.id, targetName: alvo.name,
        label: ataque.name, description: 'Um ataque concedido pelo Guerreiro usando sua Reação.',
        reachFeet: limite.reachFeet ?? limite.longRangeFeet ?? 0,
      }];
    });
  });
}

export async function comandar(actor: CombatActor, input: z.infer<typeof reunirSchema>) {
  if (input.confirmar && actor.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma aliança e sentidos.', 403, 'FORBIDDEN');
  const resultado = await runCombatOperation(actor, input, 'battle-master-command', async (db, combate) => {
    const guerreiro = combate.combatants.find(item => item.id === input.combatantId);
    if (!guerreiro?.character || (actor.role !== 'MASTER' && guerreiro.ownerUserId !== actor.userId))
      throw new HttpError('Você só pode usar a manobra do seu combatente.', 403, 'FORBIDDEN');
    const ficha = guerreiro.character;
    if (orderCombatants(combate.combatants)[combate.currentIndex]?.id !== guerreiro.id || ficha.hpCurrent <= 0 ||
        deathBlocksActions(combatantDeathState(guerreiro)) || !deriveConditionEffects(combatantMechanicalState(guerreiro)).canAct)
      throw new HttpError('Ataque de Comando exige que o Guerreiro esteja apto no próprio turno.', 409, 'CONFLICT');
    const aliado = combate.combatants.find(item => item.id === input.targetCombatantId);
    if (!aliado || aliado.id === guerreiro.id || !combatantCanReact(aliado) || !economyOf(aliado.turnEconomy).reactionAvailable ||
        (aliado.spatialVisibility === 'master-only' && actor.role !== 'MASTER'))
      throw new HttpError('Aliado indisponível para Ataque de Comando.', 409, 'REACTION_UNAVAILABLE');
    validarAliadoDaManobra(combate, guerreiro, aliado, input.confirmar, 'Ataque de Comando');
    const opcoes = opcoesDoAtaqueConcedido(combate, aliado);
    if (!opcoes.length) throw new HttpError('O aliado não tem um ataque de arma com alvo disponível.', 409, 'MANEUVER_INVALID_CONTEXT');

    const economia = economyOf(guerreiro.turnEconomy);
    const limite = deriveAttackActionLimit(normalizeClassEntries(ficha.classes));
    const ataqueEmCurso = economia.attackAction && economia.attackAction.attacksMade < limite
      ? economia.attackAction.attackActionId : undefined;
    recordAttack(economia, limite, input.operationId, ataqueEmCurso);
    spendEconomy(economia, 'bonus-action');
    const gasto = await gastarDadoDeSuperioridade(db, ficha, 'commanders-strike');
    await db.combatant.update({ where: { id: guerreiro.id }, data: { turnEconomy: economia } });
    await db.reactionOpportunity.create({ data: {
      combatId: combate.id, moverCombatantId: guerreiro.id, reactorCombatantId: aliado.id, reactorUserId: aliado.ownerUserId,
      kind: COMANDO, reachFeet: 0, orderIndex: combate.turnSequence ?? 0, visibilityStatus: 'known-visible',
      options: opcoes as unknown as Prisma.InputJsonValue,
      resolution: { comandanteId: guerreiro.id, faces: gasto.faces, dado: gasto.dado },
    } });
    await appendCombatJournal({ combatId: combate.id, actorName: guerreiro.name, action: COMANDO,
      message: 'Ataque de Comando · renunciou a um ataque e gastou a Ação Bônus e um dado de superioridade.' }, db);
    return { combat: toCombatDto(await loadCombatById(combate.id, db), actor.role), guerreiroId: ficha.id };
  });
  if (!resultado.replayed) await publishCharacter(resultado.guerreiroId);
  return resultado;
}

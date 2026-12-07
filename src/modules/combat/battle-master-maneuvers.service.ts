import { registrarFinta } from './feinting-attack.js';
import { combatSpatialIndex, evaluateEntityDistance } from './spatial/spatial-distance.service.js';
import { z } from 'zod';
import { HttpError } from '../../lib/http-error.js';
import { effectiveAbilitiesOf } from '../characters/armor-class.js';
import { characterClassAdjustments } from '../characters/characters.dto.js';
import { gastarDadoDeSuperioridade } from '../characters/combat-superiority.service.js';
import { economyOf, spendEconomy } from '../shared/action-economy.js';
import { bardStateOf } from '../shared/bard-state.js';
import { deriveConditionEffects, mechanicalStateOf } from '../shared/conditions.js';
import { deathBlocksActions } from '../shared/death.js';
import { abilityModifier } from '../shared/dnd5e.js';
import { canSee } from '../shared/vision.js';
import { combatantDeathState, combatantMechanicalState, orderCombatants, toCombatDto, type CombatSourced, type CombatantSourced } from './combat.dto.js';
import { appendCombatJournal } from './combat-journal.js';
import { loadCombatById } from './combat-load.js';
import { publishCharacter, runCombatOperation, type CombatActor } from './combat.service.js';
import { grantTemporaryHp } from './damage-resolution.js';
import { parseStoredPosition } from './spatial/occupied-space.js';
import { reactionVisibilityAt } from './spatial/opportunity-openers.js';
import { combatantRelationOf } from './spatial/spatial-movement.js';

export const reunirSchema = z.object({
  combatId: z.string().min(1),
  combatantId: z.string().min(1),
  targetCombatantId: z.string().min(1),
  expectedVersion: z.number().int().nonnegative(),
  operationId: z.string().uuid(),
  confirmar: z.literal(true).optional(),
}).strict();

export function validarAliadoDaManobra(
  combat: CombatSourced, guerreiro: CombatantSourced, alvo: CombatantSourced, confirmar: true | undefined, nome: string,
) {
  const relacao = combatantRelationOf(guerreiro, alvo);
  if (relacao === 'hostile') throw new HttpError(nome + ' exige um aliado.', 409, 'CONFLICT');
  const estadoAlvo = combatantMechanicalState(alvo);
  const estadoGuerreiro = combatantMechanicalState(guerreiro);
  const sentidos = deriveConditionEffects(estadoAlvo);
  const posicao = parseStoredPosition(guerreiro.spatialPosition);
  const visao = !canSee(estadoAlvo, estadoGuerreiro) ? 'known-not-visible'
    : posicao ? reactionVisibilityAt(combat, alvo, guerreiro, posicao, guerreiro.baseSize ?? 'medium') : 'unknown';
  const podeOuvir = !sentidos.hearingChecksAutoFail && !sentidos.unawareSurroundings &&
    !bardStateOf(mechanicalStateOf(estadoGuerreiro).bard).soundBlocked;
  if (sentidos.unawareSurroundings || (visao === 'known-not-visible' && !podeOuvir))
    throw new HttpError('O aliado precisa ver ou ouvir o Guerreiro.', 409, 'CONFLICT');
  if ((relacao === 'unknown' || visao !== 'known-visible' || (nome === 'Reunir' && !alvo.character)) && !confirmar)
    throw new HttpError('O Mestre precisa confirmar aliança e que o alvo vê ou ouve o Guerreiro.', 409, nome === 'Reunir' ? 'RALLY_ADJUDICATION_REQUIRED' : 'COMMAND_ADJUDICATION_REQUIRED');
}

/** Reunir usa o mesmo saldo das manobras e uma única reserva de PV temporários. */
export async function reunir(actor: CombatActor, input: z.infer<typeof reunirSchema>) {
  if (input.confirmar && actor.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma aliança e sentidos.', 403, 'FORBIDDEN');
  const resultado = await runCombatOperation(actor, input, 'battle-master-rally', async (db, combat) => {
    const guerreiro = combat.combatants.find(item => item.id === input.combatantId);
    if (!guerreiro?.character || (actor.role !== 'MASTER' && guerreiro.ownerUserId !== actor.userId))
      throw new HttpError('Você só pode usar a manobra do seu combatente.', 403, 'FORBIDDEN');
    const ficha = guerreiro.character;
    if (orderCombatants(combat.combatants)[combat.currentIndex]?.id !== guerreiro.id ||
        ficha.hpCurrent <= 0 || deathBlocksActions(combatantDeathState(guerreiro)) ||
        !deriveConditionEffects(combatantMechanicalState(guerreiro)).canAct)
      throw new HttpError('Reunir exige que o Guerreiro esteja apto no próprio turno.', 409, 'CONFLICT');

    const alvo = combat.combatants.find(item => item.id === input.targetCombatantId);
    if (!alvo || alvo.id === guerreiro.id || combatantDeathState(alvo).dead ||
        (alvo.spatialVisibility === 'master-only' && actor.role !== 'MASTER'))
      throw new HttpError('Alvo indisponível para Reunir.', 404, 'NOT_FOUND');
    validarAliadoDaManobra(combat, guerreiro, alvo, input.confirmar, 'Reunir');

    const economia = economyOf(guerreiro.turnEconomy);
    spendEconomy(economia, 'bonus-action');
    const gasto = await gastarDadoDeSuperioridade(db, ficha, 'rally');
    const carisma = abilityModifier(effectiveAbilitiesOf(ficha, characterClassAdjustments(ficha)).charisma);
    const pontos = Math.max(0, gasto.dado + carisma);
    if (alvo.character && !(await grantTemporaryHp(db, alvo.character, pontos)))
      throw new HttpError('A ficha do alvo mudou. Nenhum dado foi gasto.', 409, 'CONFLICT');
    await db.combatant.update({
      where: { id: guerreiro.id },
      data: { turnEconomy: economia, mechanicalVersion: { increment: 1 } },
    });
    const alvoNome = alvo.spatialVisibility === 'master-only' ? 'um aliado' : alvo.name;
    await appendCombatJournal({
      combatId: combat.id, actorName: guerreiro.name, action: 'rally',
      message: alvo.character
        ? `Reunir · d${gasto.faces} (${gasto.dado}) + Carisma (${carisma}). ${alvoNome} recebe até ${pontos} PV temporários.`
        : 'Reunir · o Mestre resolve os PV temporários do aliado.',
    }, db);
    return {
      combat: toCombatDto(await loadCombatById(combat.id, db), actor.role),
      guerreiroId: ficha.id, alvoId: alvo.characterId, pontos, assistido: !alvo.character,
    };
  });
  if (!resultado.replayed) {
    try {
      await publishCharacter(resultado.guerreiroId);
      if (resultado.alvoId) await publishCharacter(resultado.alvoId);
    } catch (error) { console.error('[Reunir] falha ao notificar a manobra confirmada:', error); }
  }
  return resultado;
}

export async function fintar(actor: CombatActor, input: z.infer<typeof reunirSchema>) {
  if (input.confirmar && actor.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma a distância.', 403, 'FORBIDDEN');
  const resultado = await runCombatOperation(actor, input, 'battle-master-feint', async (db, combat) => {
    const guerreiro = combat.combatants.find(item => item.id === input.combatantId);
    if (!guerreiro?.character || (actor.role !== 'MASTER' && guerreiro.ownerUserId !== actor.userId))
      throw new HttpError('Você só pode usar a manobra do seu combatente.', 403, 'FORBIDDEN');
    const ficha = guerreiro.character;
    if (orderCombatants(combat.combatants)[combat.currentIndex]?.id !== guerreiro.id ||
        combat.legendaryWindow || ficha.hpCurrent <= 0 || deathBlocksActions(combatantDeathState(guerreiro)) ||
        !deriveConditionEffects(combatantMechanicalState(guerreiro)).canAct)
      throw new HttpError('A finta exige que o Guerreiro esteja apto no próprio turno.', 409, 'CONFLICT');
    const alvo = combat.combatants.find(item => item.id === input.targetCombatantId);
    if (!alvo || alvo.id === guerreiro.id || combatantDeathState(alvo).dead ||
        (alvo.spatialVisibility === 'master-only' && actor.role !== 'MASTER'))
      throw new HttpError('Alvo indisponível para a finta.', 404, 'NOT_FOUND');
    const distancia = evaluateEntityDistance(combatSpatialIndex(combat),
      { kind: 'combatant', id: guerreiro.id }, { kind: 'combatant', id: alvo.id });
    if (distancia.status === 'known' && distancia.distanceFeet > 5)
      throw new HttpError('A finta exige um alvo a até 1,5 m.', 409, 'MANEUVER_INVALID_CONTEXT');
    if (distancia.status !== 'known' && !input.confirmar)
      throw new HttpError('O Mestre precisa confirmar que o alvo está a até 1,5 m.', 409, 'FEINT_ADJUDICATION_REQUIRED');
    const economia = economyOf(guerreiro.turnEconomy);
    spendEconomy(economia, 'bonus-action');
    const gasto = await gastarDadoDeSuperioridade(db, ficha, 'feinting-attack');
    await registrarFinta(db, combat, guerreiro, alvo, { faces: gasto.faces, dado: gasto.dado }, input.operationId, actor.userId);
    await db.combatant.update({ where: { id: guerreiro.id }, data: { turnEconomy: economia, mechanicalVersion: { increment: 1 } } });
    await appendCombatJournal({ combatId: combat.id, actorName: guerreiro.name, action: 'feinting-attack',
      message: 'Ataque de Finta · um dado de superioridade e a Ação Bônus foram gastos.' }, db);
    return { combat: toCombatDto(await loadCombatById(combat.id, db), actor.role), guerreiroId: ficha.id };
  });
  if (!resultado.replayed) await publishCharacter(resultado.guerreiroId);
  return resultado;
}

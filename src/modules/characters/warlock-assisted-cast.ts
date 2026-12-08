import { randomUUID } from 'node:crypto';
import type { Character, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { endEffectsForConcentration } from '../effects/effects.service.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { deriveConditionEffects, mechanicalStateOf, type MechanicalEntity } from '../shared/conditions.js';
import type { Spell } from '../shared/spells/types.js';
import { castingResourcesForEntity, spendCastingResource } from '../spells/execution/casting-resource.service.js';
import {
  bonusActionSpellViolation, castingTurnContext, committedCastsOnTurn, commitCastingEconomy,
} from '../spells/execution/spell-casting-economy.js';
import {
  assertSpellComponents, consumeSpellComponents, resolveSpellComponents, toComponentsSnapshot,
} from '../spells/execution/spell-components.service.js';
import { characterSpellcastingProfile, spellcastingSourcesForCharacter } from '../spells/execution/spellcasting-source.js';
import { effectiveAbilitiesOf } from './armor-class.js';
import { characterClassAdjustments } from './characters.dto.js';

export async function conjurarMagiaAssistidaDoBruxo(db: Prisma.TransactionClient, input: {
  ficha: Character; magia: Spell; atorId: string; operationId: string; fingerprint: string;
  origem: {
    tipo: 'mystic-arcanum' | 'eldritch-invocation'; id: string;
    espacoDePacto?: boolean; semMateriais?: boolean; somenteBruxo?: boolean;
    alvo?: MechanicalEntity; identidadeAlvo?: MechanicalEntity;
  };
}) {
  const { ficha, magia, atorId, origem } = input;
  const entidade = { kind: 'character' as const, id: ficha.id };
  const carregada = await loadEntity(entidade, db);
  if (carregada.hpCurrent <= 0 || !deriveConditionEffects(carregada.state).canAct || carregada.state.barbarian?.rage) {
    throw new HttpError('O personagem não pode conjurar neste estado.', 409, 'SPELL_CANNOT_ACT');
  }
  const turno = await castingTurnContext(db, carregada);
  const custo = magia.castingTimeKind === 'action' ? 'action'
    : magia.castingTimeKind === 'bonusAction' ? 'bonus-action' : null;
  if (carregada.combat) {
    if (!turno?.isCasterTurn) throw new HttpError('Aguarde o turno do personagem.', 409, 'SPELL_CAST_OUT_OF_TURN');
    if (!custo) throw new HttpError('Conclua o tempo da conjuração fora de combate.', 409,
      origem.tipo === 'mystic-arcanum' ? 'ARCANUM_CAST_TIME' : 'INVOCATION_CAST_TIME');
    await commitCastingEconomy(db, turno, custo);
    const proibicao = bonusActionSpellViolation(await committedCastsOnTurn(db, turno), { spellLevel: magia.level, castingTime: custo });
    if (proibicao) throw new HttpError('A regra de conjuração com Ação Bônus bloqueia esta magia.', 409, proibicao);
  }
  await db.$queryRaw`SELECT id FROM characters WHERE id = ${ficha.id} FOR UPDATE`;
  const bloqueada = await db.character.findUniqueOrThrow({ where: { id: ficha.id }, select: { version: true } });
  if (bloqueada.version !== ficha.version) throw new HttpError('A ficha mudou durante a conjuração.', 409, 'CONFLICT');
  if (await db.spellCast.findFirst({
    where: { casterEntityKind: 'character', casterEntityId: ficha.id, status: 'resolving' }, select: { id: true },
  })) throw new HttpError('Conclua a conjuração em andamento.', 409, 'SPELL_CAST_IN_PROGRESS');

  const fonte = spellcastingSourcesForCharacter(ficha).find(item => item.kind === 'class' && item.id === 'warlock');
  if (!fonte) throw new HttpError('Fonte de conjuração do Bruxo indisponível.', 409);
  const plano = await resolveSpellComponents({
    db, entity: entidade, source: fonte,
    spell: origem.semMateriais ? { ...magia, components: { ...magia.components, material: false } } : magia,
  });
  assertSpellComponents(plano);
  let espaco;
  if (origem.espacoDePacto) {
    const recurso = (await castingResourcesForEntity(entidade, db)).find(item =>
      item.kind === 'pact-slot' && item.level >= magia.level && item.remaining > 0);
    if (!recurso) throw new HttpError('Nenhum espaço de Magia de Pacto disponível.', 409, 'SPELLCASTING_RESOURCE_NOT_AVAILABLE');
    espaco = await spendCastingResource(entidade, recurso, db);
  }
  await consumeSpellComponents(plano, entidade, db);
  const perfil = characterSpellcastingProfile({
    classes: ficha.classes, ...effectiveAbilitiesOf(ficha, characterClassAdjustments(ficha)),
  }, fonte);
  const agora = new Date();
  const conjuracao = await db.spellCast.create({ data: {
    spellId: magia.id, casterEntityKind: entidade.kind, casterEntityId: entidade.id, casterLabel: ficha.name,
    ...(origem.alvo || origem.somenteBruxo ? { targets: [origem.alvo ?? entidade] } : {}),
    ...(origem.identidadeAlvo ? { targetingSnapshot: { invocacao: origem.id, identidadeAlvo: origem.identidadeAlvo } } : {}),
    operationId: input.operationId, fingerprint: input.fingerprint, createdBy: atorId,
    status: 'resolved', outcome: 'no-effect', resolutionReason: 'master-adjudicated', resolvedAt: agora,
    requiresConcentration: magia.concentration, componentsSnapshot: toComponentsSnapshot(plano) as unknown as Prisma.InputJsonValue,
    spellcastingSourceKind: fonte.kind, spellcastingSourceId: fonte.id, spellcastingSourceLabel: fonte.label,
    spellcastingMode: perfil.mode, spellcastingAbility: perfil.ability, spellcastingAbilityScore: perfil.abilityScore,
    spellcastingAbilityModifier: perfil.abilityModifier, spellcastingProficiencyBonus: perfil.proficiencyBonus,
    spellAttackBonus: perfil.spellAttackBonus, spellSaveDc: perfil.spellSaveDc, saveDc: perfil.spellSaveDc,
    spellLevel: magia.level, castAtLevel: espaco?.level ?? magia.level, castingTimeKind: magia.castingTimeKind,
    ...(espaco ? { castingResourceKind: espaco.kind, castingResourceLevel: espaco.level,
      castingResourceSourceId: espaco.sourceId, resourceSpentAt: agora }
      : origem.tipo === 'mystic-arcanum' ? { castingResourceKind: origem.tipo, castingResourceSourceId: origem.id, resourceSpentAt: agora } : {}),
    ...(turno ? { combatId: turno.combatId, turnSequence: turno.turnSequence, combatantId: turno.combatantId,
      economyCostKind: custo, economySpentAt: agora } : {}),
  }, select: { id: true } });

  const alteracoes: Prisma.CharacterUpdateManyMutationInput = {};
  const mecanico = mechanicalStateOf(ficha.mechanicalState);
  const efeitosEncerrados = magia.concentration
    ? await endEffectsForConcentration(mecanico.concentration, db, { entity: entidade, state: mecanico }) : [];
  if (magia.concentration) {
    mecanico.concentration = {
      id: randomUUID(), label: magia.namePt, sourceType: 'spell', sourceId: conjuracao.id,
      visibility: 'public', startedAt: agora.toISOString(), startedBy: atorId,
    };
    mecanico.pendingConcentrationSaves = [];
    alteracoes.mechanicalState = mecanico as unknown as Prisma.InputJsonValue;
  }
  return { alteracoes, efeitosEncerrados, combateId: carregada.combat?.id ?? null, spellCastId: conjuracao.id };
}

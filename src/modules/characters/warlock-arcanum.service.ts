import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { endEffectsForConcentration, publishEffects } from '../effects/effects.service.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { deriveConditionEffects, mechanicalStateOf, type MechanicalEntity } from '../shared/conditions.js';
import { getSpell } from '../shared/spells/index.js';
import {
  bonusActionSpellViolation, castingTurnContext, committedCastsOnTurn, commitCastingEconomy,
} from '../spells/execution/spell-casting-economy.js';
import {
  assertSpellComponents, consumeSpellComponents, resolveSpellComponents, toComponentsSnapshot,
} from '../spells/execution/spell-components.service.js';
import { characterSpellcastingProfile, spellcastingSourcesForCharacter } from '../spells/execution/spellcasting-source.js';
import { effectiveAbilitiesOf } from './armor-class.js';
import { characterClassAdjustments } from './characters.dto.js';

type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };
const tipo = 'feature.mystic-arcanum';
const base = {
  operationId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative(),
  featureId: z.enum(['mystic-arcanum-6', 'mystic-arcanum-7', 'mystic-arcanum-8', 'mystic-arcanum-9']),
};
export const warlockArcanumSchema = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('learn'), spellId: z.string().min(1).max(64) }).strict(),
  z.object({ ...base, action: z.literal('cast'), adjudicated: z.literal(true) }).strict(),
]);
type Input = z.infer<typeof warlockArcanumSchema>;
type Snapshot = { version: number; spellId: string; action: Input['action'] };

export async function executarArcanum(ator: Ator, input: Input, fichaId?: string) {
  if ((fichaId || input.action === 'cast') && ator.role !== 'MASTER') {
    throw new HttpError('Somente o Mestre confirma a conjuração assistida de Arcanum.', 403, 'FORBIDDEN');
  }
  const original = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId } });
  if (!original) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  const chave = { characterId_operationId: { characterId: original.id, operationId: input.operationId } };
  const { expectedVersion, operationId, ...pedido } = input;
  const fingerprint = JSON.stringify({ ...pedido, autor: ator.userId });
  const replay = (recibo: { type: string; requestFingerprint: string; result: unknown }) => {
    if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint) {
      throw new HttpError('A chave já foi usada para outra decisão.', 409, 'IDEMPOTENCY_KEY_REUSED');
    }
    return { ...(recibo.result as Snapshot), replayed: true };
  };
  const anterior = await prisma.characterOperation.findUnique({ where: chave });
  if (anterior) return replay(anterior);

  const efeitosEncerrados: MechanicalEntity[] = [];
  let resultado;
  try {
    resultado = await prisma.$transaction(async db => {
      const ficha = await db.character.findUniqueOrThrow({ where: { id: original.id } });
      if (ficha.version !== expectedVersion) throw new HttpError('A ficha mudou. Atualize antes de prosseguir.', 409, 'CONFLICT');
      const concessao = getMulticlassFeatures(normalizeClassEntries(ficha.classes))
        .find(feature => feature.classKey === 'warlock' && feature.id === input.featureId);
      if (!concessao) throw new HttpError('Este círculo de Arcanum ainda não está disponível.', 403, 'FEATURE_NOT_AVAILABLE');
      const estado = normalizeClassState(ficha.classState);
      const aprendida = estado.choices[input.featureId]?.[0];
      const magiaId = input.action === 'learn' ? input.spellId : aprendida;
      const magia = magiaId ? getSpell(magiaId) : null;
      if (!magia || !concessao.choice?.options.some(opcao => opcao.key === magia.id)) {
        throw new HttpError('Escolha uma magia válida do círculo deste Arcanum.', 400, 'INVALID_ARCANUM_SPELL');
      }
      const entidade = { kind: 'character' as const, id: ficha.id };
      const alteracoes: Prisma.CharacterUpdateManyMutationInput = {};
      if (input.action === 'learn') {
        if (aprendida) throw new HttpError('A magia deste Arcanum já foi aprendida.', 409, 'FEATURE_ALREADY_CHOSEN');
        estado.choices[input.featureId] = [magia.id];
      } else {
        const recurso = characterClassAdjustments(ficha).resources.find(recurso => recurso.id === input.featureId);
        if (!recurso?.remaining) throw new HttpError('Este Arcanum recupera em descanso longo.', 409, 'INSUFFICIENT_RESOURCE');
        const carregada = await loadEntity(entidade, db);
        if (carregada.hpCurrent <= 0 || !deriveConditionEffects(carregada.state).canAct || carregada.state.barbarian?.rage) {
          throw new HttpError('O personagem não pode conjurar neste estado.', 409, 'SPELL_CANNOT_ACT');
        }
        const turno = await castingTurnContext(db, carregada);
        const custo = magia.castingTimeKind === 'action' ? 'action'
          : magia.castingTimeKind === 'bonusAction' ? 'bonus-action' : null;
        if (carregada.combat) {
          if (!turno?.isCasterTurn) throw new HttpError('Aguarde o turno do personagem.', 409, 'SPELL_CAST_OUT_OF_TURN');
          if (!custo) throw new HttpError('Este Arcanum exige a conclusão do tempo de conjuração fora do combate.', 409, 'ARCANUM_CAST_TIME');
          await commitCastingEconomy(db, turno, custo);
          const proibicao = bonusActionSpellViolation(await committedCastsOnTurn(db, turno), {
            spellLevel: magia.level, castingTime: custo,
          });
          if (proibicao) throw new HttpError('A regra de conjuração com Ação Bônus bloqueia este Arcanum.', 409, proibicao);
        }
        await db.$queryRaw`SELECT id FROM characters WHERE id = ${ficha.id} FOR UPDATE`;
        const bloqueada = await db.character.findUniqueOrThrow({ where: { id: ficha.id } });
        if (bloqueada.version !== expectedVersion) throw new HttpError('A ficha mudou durante a conjuração.', 409, 'CONFLICT');
        if (await db.spellCast.findFirst({ where: { casterEntityKind: 'character', casterEntityId: ficha.id, status: 'resolving' }, select: { id: true } })) {
          throw new HttpError('Conclua a conjuração em andamento.', 409, 'SPELL_CAST_IN_PROGRESS');
        }
        const fonte = spellcastingSourcesForCharacter(ficha).find(item => item.kind === 'class' && item.id === 'warlock');
        if (!fonte) throw new HttpError('Fonte de conjuração do Bruxo indisponível.', 409);
        const plano = await resolveSpellComponents({ db, entity: entidade, spell: magia, source: fonte });
        assertSpellComponents(plano);
        await consumeSpellComponents(plano, entidade, db);
        const perfil = characterSpellcastingProfile({
          classes: ficha.classes,
          ...effectiveAbilitiesOf(ficha, characterClassAdjustments(ficha)),
        }, fonte);
        const agora = new Date();
        const conjuracao = await db.spellCast.create({ data: {
          spellId: magia.id, casterEntityKind: entidade.kind, casterEntityId: entidade.id, casterLabel: ficha.name,
          operationId: `arcanum:${ficha.id}:${operationId}`, fingerprint, createdBy: ator.userId,
          status: 'resolved', outcome: 'no-effect', resolutionReason: 'master-adjudicated', resolvedAt: agora,
          requiresConcentration: magia.concentration, componentsSnapshot: toComponentsSnapshot(plano) as unknown as Prisma.InputJsonValue,
          spellcastingSourceKind: fonte.kind, spellcastingSourceId: fonte.id, spellcastingSourceLabel: fonte.label,
          spellcastingMode: perfil.mode, spellcastingAbility: perfil.ability, spellcastingAbilityScore: perfil.abilityScore,
          spellcastingAbilityModifier: perfil.abilityModifier, spellcastingProficiencyBonus: perfil.proficiencyBonus,
          spellAttackBonus: perfil.spellAttackBonus, spellSaveDc: perfil.spellSaveDc, saveDc: perfil.spellSaveDc,
          spellLevel: magia.level, castAtLevel: magia.level, castingTimeKind: magia.castingTimeKind,
          castingResourceKind: 'mystic-arcanum', castingResourceSourceId: input.featureId, resourceSpentAt: agora,
          ...(turno ? { combatId: turno.combatId, turnSequence: turno.turnSequence, combatantId: turno.combatantId,
            economyCostKind: custo, economySpentAt: agora } : {}),
        }, select: { id: true } });
        estado.used[input.featureId] = recurso.used + 1;
        if (magia.concentration) {
          const mecanico = mechanicalStateOf(ficha.mechanicalState);
          efeitosEncerrados.push(...await endEffectsForConcentration(mecanico.concentration, db, { entity: entidade, state: mecanico }));
          mecanico.concentration = {
            id: randomUUID(), label: magia.namePt, sourceType: 'spell', sourceId: conjuracao.id,
            visibility: 'public', startedAt: new Date().toISOString(), startedBy: ator.userId,
          };
          mecanico.pendingConcentrationSaves = [];
          alteracoes.mechanicalState = mecanico as unknown as Prisma.InputJsonValue;
        }
        if (carregada.combat) await appendCombatJournal({
          combatId: carregada.combat.id, actorName: ficha.name, action: tipo,
          message: `Arcanum Místico: ${magia.namePt} · conjuração assistida pelo Mestre.`,
        }, db);
      }
      const atual = await db.character.findUniqueOrThrow({ where: { id: ficha.id }, select: { version: true } });
      if (input.action === 'learn' && atual.version !== expectedVersion) throw new HttpError('A ficha mudou.', 409, 'CONFLICT');
      const salvo = await db.character.updateMany({
        where: { id: ficha.id, version: atual.version },
        data: { ...alteracoes, classState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      if (!salvo.count) throw new HttpError('A ficha mudou.', 409, 'CONFLICT');
      const snapshot: Snapshot = { version: atual.version + 1, spellId: magia.id, action: input.action };
      await db.characterOperation.create({ data: {
        characterId: ficha.id, operationId, type: tipo, requestFingerprint: fingerprint, result: snapshot,
      } });
      return { ...snapshot, replayed: false };
    });
  } catch (erro) {
    const recibo = await prisma.characterOperation.findUnique({ where: chave });
    if (!recibo) throw erro;
    return replay(recibo);
  }
  await publishCharacter(original.id);
  if (input.action === 'cast') {
    await publishEffects(efeitosEncerrados);
    await refreshCombatForEffects();
  }
  return resultado;
}

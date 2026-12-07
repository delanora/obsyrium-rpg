import type { Prisma, ReactionOpportunity } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { armorPiecesOf } from '../characters/armor-class.js';
import { economyOf, spendEconomy } from '../shared/action-economy.js';
import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { canSee } from '../shared/vision.js';
import { combatantCanReact, combatantMechanicalState, hideMasterPrivateState, toCombatDto,
  type CombatantSourced, type CombatSourced } from './combat.dto.js';
import { loadCombatById } from './combat-load.js';
import { replayCombatOperation, resolveAttack, runCombatOperation, type CombatActor } from './combat.service.js';
import { combatOperationSchema, type AttackInput } from './combat.schema.js';
import type { legendaryUseSchema } from './combat.schema.js';
import { parseStoredPosition } from './spatial/occupied-space.js';
import { reactionVisibilityAt } from './spatial/opportunity-openers.js';
import { evaluateEntityDistance, combatSpatialIndex } from './spatial/spatial-distance.service.js';

const tipo = 'protection';
const resposta = 'protection-decision';
const retomada = 'protection-resume';
const alcance = 5;

export const protectionDecisionSchema = combatOperationSchema.extend({
  opportunityId: z.string().min(1),
  action: z.enum(['use', 'decline', 'confirm', 'cancel']),
});

export type AtaqueEspecialProtegido =
  | { kind: 'opportunity'; opportunityId: string }
  | { kind: 'legendary'; input: z.infer<typeof legendaryUseSchema> };

type Pendencia = { parentId: string; alvoId: string; turno: number } & (
  { kind: 'weapon'; ataque: AttackInput; autor: CombatActor; especial?: AtaqueEspecialProtegido } |
  { kind: 'magic'; castId: string; indice: number }
);
function detalhes(row: ReactionOpportunity): Pendencia {
  return row.resolution as unknown as Pendencia;
}

function candidato(
  combat: CombatSourced, defensor: CombatantSourced, atacante: CombatantSourced, alvo: CombatantSourced,
) {
  const ficha = defensor.character;
  if (defensor.id === atacante.id || defensor.id === alvo.id || !ficha ||
      !combatantCanReact(defensor) || !economyOf(defensor.turnEconomy).reactionAvailable ||
      !armorPiecesOf(ficha.inventory).shield) return null;
  const escolhas = normalizeClassState(ficha.classState).choices;
  if (!getMulticlassFeatures(normalizeClassEntries(ficha.classes)).some(feature =>
    feature.choice?.options.some(opcao => opcao.key === tipo) && escolhas[feature.id]?.includes(tipo))) return null;
  if (!canSee(combatantMechanicalState(defensor), combatantMechanicalState(atacante))) return null;
  const distancia = evaluateEntityDistance(combatSpatialIndex(combat),
    { kind: 'combatant', id: defensor.id }, { kind: 'combatant', id: alvo.id });
  if (distancia.status === 'known' && distancia.distanceFeet > alcance) return null;
  const posicao = parseStoredPosition(atacante.spatialPosition);
  const visibilidade = posicao
    ? reactionVisibilityAt(combat, defensor, atacante, posicao, atacante.baseSize ?? 'medium') : 'unknown';
  if (visibilidade === 'known-not-visible') return null;
  return visibilidade === 'known-visible' && distancia.status === 'known' && atacante.spatialVisibility !== 'master-only'
    ? 'known-visible' as const : 'unknown' as const;
}

export async function abrirProtecao(
  db: Prisma.TransactionClient, combat: CombatSourced, dados: Omit<Extract<Pendencia, {kind:'weapon'}>, 'alvoId' | 'turno'> |
    Omit<Extract<Pendencia, {kind:'magic'}>, 'alvoId' | 'turno'>,
  atacante: CombatantSourced, alvo: CombatantSourced,
) {
  const pendencia: Pendencia = { ...dados, alvoId: alvo.id, turno: combat.turnSequence ?? 0 };
  const data = combat.combatants.flatMap((defensor, orderIndex) => {
    const visibilidade = candidato(combat, defensor, atacante, alvo);
    return visibilidade ? [{
      combatId: combat.id, kind: tipo, status: 'pending', reachFeet: alcance, orderIndex,
      moverCombatantId: atacante.id, reactorCombatantId: defensor.id, reactorUserId: defensor.ownerUserId,
      visibilityStatus: visibilidade, resolution: pendencia as unknown as Prisma.InputJsonValue,
    }] : [];
  });
  if (data.length) await db.reactionOpportunity.createMany({ data });
  return data.length > 0;
}

export function operacaoPermitidaDuranteProtecao(type: string) {
  return type === resposta || type === retomada;
}

export async function aguardarProtecao(db: Prisma.TransactionClient, combatId: string) {
  if (await db.reactionOpportunity.count({ where: { combatId, kind: tipo, status: 'pending' } }))
    throw new HttpError('Conclua a decisão de Proteção antes de continuar.', 409, 'PROTECTION_PENDING');
}

function grupo(combatId: string, parentId: string) {
  return { combatId, kind: tipo, status: 'pending', resolution: { path: ['parentId'], equals: parentId } };
}

export async function cardsProtecao(actor: CombatActor, combatId: string, version: number) {
  const rows = await prisma.reactionOpportunity.findMany({
    where: { combatId, kind: tipo, status: 'pending',
      ...(actor.role === 'MASTER' ? {} : { reactorUserId: actor.userId, visibilityStatus: 'known-visible' }) },
    orderBy: { orderIndex: 'asc' },
  });
  return rows.map(row => ({
    id: row.id, unidadeId: row.reactorCombatantId, ownerUserId: row.reactorUserId, combatId, version,
    canUse: actor.userId === row.reactorUserId && row.visibilityStatus === 'known-visible',
    canDecline: actor.role === 'MASTER' || row.reactorUserId === actor.userId,
    canConfirm: actor.role === 'MASTER' && row.visibilityStatus === 'unknown',
    canCancel: actor.role === 'MASTER',
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function decidirProtecao(actor: CombatActor, input: z.infer<typeof protectionDecisionSchema>) {
  const seed = await prisma.reactionOpportunity.findUnique({ where: { id: input.opportunityId } });
  if (!seed || seed.kind !== tipo || seed.combatId !== input.combatId ||
      (actor.role !== 'MASTER' && (seed.reactorUserId !== actor.userId || seed.visibilityStatus !== 'known-visible')))
    throw new HttpError('Oportunidade indisponível.', 404, 'NOT_FOUND');
  if ((input.action === 'use' && seed.reactorUserId !== actor.userId) ||
      (['confirm', 'cancel'].includes(input.action) && actor.role !== 'MASTER'))
    throw new HttpError('Esta decisão pertence ao dono da Reação ou ao Mestre.', 403, 'FORBIDDEN');

  const pendencia = detalhes(seed);
  const { parentId, turno, alvoId } = pendencia;
  const grupoDeReacoes = grupo(seed.combatId, parentId);
  const operacao = { ...input, deciderUserId: actor.userId };
  const operaRetomada = { ...operacao, operationId: `protection:${input.operationId}` };
  async function dtoAtual() {
    return { combat: toCombatDto(await loadCombatById(seed!.combatId), actor.role) };
  }
  if (pendencia.kind === 'weapon' && await replayCombatOperation(pendencia.autor, operaRetomada, retomada) ||
      await replayCombatOperation(actor, operacao, resposta)) return dtoAtual();

  async function atualizar(db: Prisma.TransactionClient, combat: CombatSourced, retoma: boolean) {
    const row = await db.reactionOpportunity.findUniqueOrThrow({ where: { id: seed!.id } });
    if (row.status !== 'pending' || (combat.turnSequence ?? 0) !== turno)
      throw new HttpError('O ataque ou a oportunidade mudou.', 409, 'CONFLICT');
    if (input.action === 'cancel') {
      await db.reactionOpportunity.updateMany({ where: grupoDeReacoes, data: { status: 'cancelled', resolvedAt: new Date() } });
      if (pendencia.kind === 'weapon') {
        const dto = toCombatDto(combat, 'MASTER');
        await db.combatOperation.update({
          where: { combatId_operationId: { combatId: combat.id, operationId: parentId } },
          data: { snapshot: { combat: pendencia.autor.role === 'MASTER' ? dto : hideMasterPrivateState(dto),
            result: null, protectionCancelled: true } as unknown as Prisma.InputJsonValue },
        });
      } else {
        await (await import('../spells/execution/magic-protection.js')).cancelarMagiaProtegida(db, combat.id, pendencia.castId);
      }
      return false;
    }
    if (input.action === 'decline') {
      await db.reactionOpportunity.update({ where: { id: row.id }, data: { status: 'declined', resolvedAt: new Date() } });
      if ((await db.reactionOpportunity.count({ where: grupoDeReacoes }) === 0) !== retoma)
        throw new HttpError('As reações mudaram. Atualize a decisão.', 409, 'CONFLICT');
      return false;
    }
    const [defensor, atacante, alvo] = [row.reactorCombatantId, row.moverCombatantId, alvoId]
      .map(id => combat.combatants.find(item => item.id === id));
    if (!defensor || !atacante || !alvo || !candidato(combat, defensor, atacante, alvo))
      throw new HttpError('Este defensor não pode mais proteger o alvo.', 409, 'CONFLICT');
    if (input.action === 'confirm') {
      await db.reactionOpportunity.update({ where: { id: row.id }, data: {
        visibilityStatus: 'known-visible', visibilityConfirmedBy: actor.userId,
      } });
      return false;
    }
    if (row.visibilityStatus !== 'known-visible' ||
        (candidato(combat, defensor, atacante, alvo) === 'unknown' && !row.visibilityConfirmedBy))
      throw new HttpError('O Mestre precisa confirmar que o defensor vê o atacante e está a até 1,5 m do alvo.', 409, 'PROTECTION_ADJUDICATION_REQUIRED');
    const economia = economyOf(defensor.turnEconomy);
    spendEconomy(economia, 'reaction');
    await db.combatant.update({ where: { id: defensor.id }, data: {
      turnEconomy: economia, mechanicalVersion: { increment: 1 },
    } });
    await db.reactionOpportunity.update({ where: { id: row.id }, data: { status: 'resolved', resolvedAt: new Date() } });
    await db.reactionOpportunity.updateMany({ where: grupoDeReacoes, data: { status: 'cancelled', resolvedAt: new Date() } });
    return true;
  }

  const ultimaRecusa = input.action === 'decline' && await prisma.reactionOpportunity.count({ where: grupoDeReacoes }) === 1;
  const continuar = input.action === 'use' || ultimaRecusa;
  if (continuar && pendencia.kind === 'weapon') {
    const continuacao = {
      operationInput: operaRetomada,
      cuttingWordsReceipts: [parentId],
      protectionChoice: ({ db, combat }: { db: Prisma.TransactionClient; combat: CombatSourced }) => atualizar(db, combat, true),
    };
    if (pendencia.especial?.kind === 'opportunity') {
      const { resolveOpportunityAttack } = await import('./spatial/opportunity-attack.service.js');
      await resolveOpportunityAttack(pendencia.autor, input.combatId, pendencia.especial.opportunityId,
        pendencia.ataque, { protection: continuacao });
    } else if (pendencia.especial?.kind === 'legendary') {
      const { useLegendaryAction } = await import('./legendary.service.js');
      await useLegendaryAction(pendencia.autor, pendencia.especial.input, { protection: continuacao });
    } else {
      await resolveAttack(pendencia.autor, pendencia.ataque, { operationType: retomada, ...continuacao });
    }
    return dtoAtual();
  }
  const magia = pendencia.kind === 'magic' && continuar ? await import('../spells/execution/magic-protection.js') : null;
  let resolucao: Awaited<ReturnType<NonNullable<typeof magia>['retomarMagiaProtegida']>> | undefined;
  await runCombatOperation(actor, operacao, resposta, async (db, combat) => {
    const usou = await atualizar(db, combat, continuar);
    if (magia && pendencia.kind === 'magic') {
      resolucao = await magia.retomarMagiaProtegida(db, combat, pendencia.castId, pendencia.indice, usou);
    }
    return { combat: toCombatDto(await loadCombatById(combat.id, db), actor.role) };
  });
  if (resolucao) await (await import('../spells/execution/attack-damage-resolution.js')).publishAttackDamageResult(resolucao);
  return dtoAtual();
}

import { loadSaveDamageSource } from '../combat/save-damage-source.js';
import { resolveSaveDamagePending, publishSaveDamageResult } from '../spells/execution/save-damage-resolution.js';
import { createHash, randomUUID } from 'node:crypto';
import type { AbilityKey } from '../shared/dnd5e.js';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import type { DiceActor } from '../dice/dice.service.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import type { TableRollInput } from '../dice/dice.schema.js';
import { inspirationDecisionSchema } from '../combat/requested-test-inspiration.js';
import { BARDIC_INSPIRATION_IDS } from './definitions/bardic-inspiration.js';
import { consumeInspirationForRoll } from './inspiration-consumption.js';
import { resolvePendingEffectSave, publishHoldPersonResult } from './hold-person.service.js';
import { publishEffects } from './effects.service.js';
import { journalSpellSaveOutcome } from '../combat/resolution-requests.js';
import { indomitableResource, rerollIndomitable } from '../characters/indomitable.service.js';
import { hideReservedSave } from '../dice/reserved-save.js';
import { golpeMisticoDaSalvaguarda } from '../combat/eldritch-strike.js';
import { endEffectInstances } from './effect-lifecycle.js';

export type SaveInspirationCheckpoint = {
  combatId: string; fingerprint: string; roll: DiceRollDto; golpeMistico?: boolean;
} & ({ version: 1; effectId: string; sides: number } | { version: 2; effectId: null; sides: 20 });
export function saveInspirationCheckpoint(snapshot: unknown): SaveInspirationCheckpoint | null {
  const value = (snapshot as { inspirationSave?: SaveInspirationCheckpoint } | null)?.inspirationSave;
  if (!Number.isFinite(value?.roll?.total)) return null;
  if (value?.version === 2 && value.effectId === null && value.sides === 20) return value;
  return value?.version === 1 && typeof value.effectId === 'string' && [6,8,10,12].includes(value.sides) ? value : null;
}

function checkpointIndomavel(base: Pick<SaveInspirationCheckpoint, 'combatId' | 'fingerprint' | 'golpeMistico'>, roll: DiceRollDto): SaveInspirationCheckpoint {
  return {
    ...base, version: 2, effectId: null, sides: 20,
    roll: { ...roll, inspirationPending: true, label: 'Salvaguarda — decisão de Indomável' },
  };
}

/** A rolagem reservada só gera convite se o Mestre autorizar explicitamente. */
export async function rollInspiredEffectSave(actor: DiceActor, input: TableRollInput, roll: (golpeMistico?: boolean) => Promise<DiceRollDto>): Promise<{ roll: DiceRollDto; pending: boolean } | null> {
  const seed = await prisma.pendingEffectSave.findUniqueOrThrow({ where: { id: input.pendingEffectSaveId } });
  if (!['character','combatant'].includes(seed.targetEntityKind))return null;
  const npc=seed.targetEntityKind==='combatant';
  if(npc&&actor.role!=='MASTER')throw new HttpError('Somente o Mestre decide pelo NPC.',403,'FORBIDDEN');
  const reservada = seed.visibility === 'private' || (actor.role === 'MASTER' && input.visibility === 'private');
  if (seed.visibility === 'private' && actor.role !== 'MASTER')
    throw new HttpError('Salvaguarda indisponível.', 404, 'NOT_FOUND');
  const podeDecidir = npc || !reservada || !!input.inviteReservedSaveDecision;
  const fingerprint = createHash('sha256').update(JSON.stringify({ actor: actor.userId, input })).digest('hex');
  const result = await prisma.$transaction(async db => {
    const unit = await db.combatant.findFirst({ where: { ...(npc?{id:seed.targetEntityId}:{characterId:seed.targetEntityId}),combat: { status: 'ACTIVE' } }, select: { combatId: true } });
    if (!unit) return null;
    await db.$queryRaw`SELECT id FROM combats WHERE id = ${unit.combatId} FOR UPDATE`;
    if (!(await db.combat.findFirst({where:{id:unit.combatId,status:'ACTIVE'}}))) throw new HttpError('O combate foi encerrado.',409,'CONFLICT');
    await db.$queryRaw`SELECT id FROM pending_effect_saves WHERE id = ${seed.id} FOR UPDATE`;
    const row = await db.pendingEffectSave.findUniqueOrThrow({ where: { id: seed.id } });
    if (row.status !== 'pending') throw new HttpError('Salvaguarda encerrada.', 409, 'CONFLICT');
    const previous = saveInspirationCheckpoint(row.resolutionSnapshot);
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new HttpError('O d20 já foi rolado; conclua a decisão no registro.',409,previous.roll.clientId === input.clientId ? 'IDEMPOTENCY_KEY_REUSED' : 'INSPIRATION_DECISION_PENDING');
      return { roll: previous.roll, pending: true };
    }
    const recibo = (row.resolutionSnapshot as { golpeMisticoRoll?: { fingerprint: string; roll: DiceRollDto } } | null)?.golpeMisticoRoll;
    if (recibo) {
      if (recibo.fingerprint !== fingerprint) throw new HttpError('A salvaguarda já foi rolada.', 409, 'CONFLICT');
      return { roll: recibo.roll, pending: false };
    }
    const marca = await golpeMisticoDaSalvaguarda(db, unit.combatId, row);
    const effect = podeDecidir ? await db.effectInstance.findFirst({ where: { targetEntityKind:row.targetEntityKind,targetEntityId:row.targetEntityId, status: 'active', definitionId: { in: [...BARDIC_INSPIRATION_IDS] } }, orderBy: { createdAt: 'asc' } }) : null;
    const character = npc || !podeDecidir ? null : await db.character.findUnique({ where: { id: row.targetEntityId } });
    const indomavel = character && indomitableResource(character);
    if (!effect && !indomavel && !marca) return null;
    if (!input.clientId) throw new HttpError('Informe a chave da rolagem.', 400, 'VALIDATION_ERROR');
    const provisional = await roll(!!marca);
    const marcasGastas = marca ? await endEffectInstances({ id: marca.id }, 'consumed', db) : [];
    if (provisional.autoFail || (!effect && (!indomavel || provisional.total >= row.dc))) {
      if (marca) await db.pendingEffectSave.update({
        where: { id: row.id },
        data: { resolutionSnapshot: { ...(row.resolutionSnapshot as object | null), golpeMisticoRoll: { fingerprint, roll: provisional } } as unknown as Prisma.InputJsonValue },
      });
      return { roll: provisional, pending: false, marcasGastas };
    }
    const base = { combatId: unit.combatId, fingerprint, ...(marca ? { golpeMistico: true } : {}) };
    const snapshot: SaveInspirationCheckpoint = effect
      ? { ...base, version: 1, effectId: effect.id, sides: Number(effect.definitionId!.split('.d')[1]), roll: { ...provisional, inspirationPending: true } }
      : checkpointIndomavel(base, provisional);
    await db.pendingEffectSave.update({
      where: { id: row.id },
      data: {
        ...(provisional.isPrivate && !npc ? { visibility: 'private' } : {}),
        resolutionSnapshot: { ...(row.resolutionSnapshot as object | null), inspirationSave: snapshot } as unknown as Prisma.InputJsonValue,
      },
    });
    return { roll: snapshot.roll, pending: true, marcasGastas };
  }, { timeout: 15000 });
  if (result?.pending) {
    const { publishPendingEffectSaves } = await import('./pending-effect-saves.js');
    await publishPendingEffectSaves([{kind:npc?'combatant':'character',id:seed.targetEntityId}]);
  }
  if (result && 'marcasGastas' in result && result.marcasGastas?.length)
    await publishEffects(result.marcasGastas.map(item => item.target));
  return result;
}

/** Consumo e resolução do efeito na MESMA transação do recibo. */
export async function decideEffectSaveInspiration(actor: DiceActor, pendingId: string, input: z.infer<typeof inspirationDecisionSchema>) {
  const seed = await prisma.pendingEffectSave.findUnique({ where: { id: pendingId } });
  if(!seed)throw new HttpError('Salvaguarda indisponível.',404);
  if(seed.targetEntityKind==='combatant')return (await import('./npc-save-inspiration.js')).decideNpcEffectInspiration(actor,seed,input);
  if(seed.targetEntityKind!=='character')throw new HttpError('Salvaguarda indisponível.',404);
  const fingerprint = createHash('sha256').update(JSON.stringify({pendingId,useInspiration:input.useInspiration,...(input.expectedTestVersion === 2 ? { fase: 'indomitable' } : {})})).digest('hex');
  const checkpoint = saveInspirationCheckpoint(seed.resolutionSnapshot);
  if (!checkpoint) {
    // O finalizador de dano substitui o checkpoint pelo snapshot canônico.
    // O recibo continua sendo a autoridade para retries após essa substituição.
    const owner = await prisma.character.findUnique({where:{id:seed.targetEntityId}});
    if (!owner || owner.userId !== actor.userId) throw new HttpError('Somente o dono decide sobre a Inspiração.',403,'FORBIDDEN');
    const previous = await prisma.characterOperation.findUnique({where:{characterId_operationId:{characterId:owner.id,operationId:input.operationId}}});
    if (previous) {
      if (previous.type !== 'inspiration-effect-save' || previous.requestFingerprint !== fingerprint) throw new HttpError('Chave reutilizada.',409,'IDEMPOTENCY_KEY_REUSED');
      const { roll } = previous.result as unknown as { roll: DiceRollDto };
      return {roll: roll.isPrivate ? hideReservedSave(roll) : roll,replayed:true};
    }
    throw new HttpError('Não há decisão de Inspiração nesta salvaguarda.',409,'CONFLICT');
  }
  const outcome = await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT id FROM combats WHERE id = ${checkpoint.combatId} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM pending_effect_saves WHERE id = ${pendingId} FOR UPDATE`;
    const row = await db.pendingEffectSave.findUniqueOrThrow({where:{id:pendingId}});
    const character = await db.character.findUniqueOrThrow({where:{id:row.targetEntityId}});
    if (character.userId !== actor.userId) throw new HttpError('Somente o dono decide sobre a Inspiração.',403,'FORBIDDEN');
    const key = {characterId_operationId:{characterId:character.id,operationId:input.operationId}};
    const previous = await db.characterOperation.findUnique({where:key});
    if (previous) {
      if (previous.type !== 'inspiration-effect-save' || previous.requestFingerprint !== fingerprint) throw new HttpError('Chave reutilizada.',409,'IDEMPOTENCY_KEY_REUSED');
      return {...(previous.result as unknown as {roll:DiceRollDto}),replayed:true,resolution:null,damageResolution:null};
    }
    const current = saveInspirationCheckpoint(row.resolutionSnapshot);
    if (row.status !== 'pending' || !current || input.expectedTestVersion !== current.version || character.version !== input.expectedVersion || !(await db.combat.findFirst({where:{id:current.combatId,status:'ACTIVE'}}))) throw new HttpError('A ficha ou salvaguarda mudou.',409,'CONFLICT');
    let result: DiceRollDto = {...current.roll,id:randomUUID(),inspirationPending:false};
    if (input.useInspiration && current.version === 1)
      result = await consumeInspirationForRoll(db,character.id,input.expectedVersion,current.effectId,result);
    if (input.useInspiration && current.version === 2) {
      const mestre = current.roll.isPrivate
        ? await db.user.findFirst({ where: { id: current.roll.actorUserId, role: 'MASTER' } }) : null;
      if (current.roll.isPrivate && !mestre) throw new HttpError('O responsável pela rolagem reservada está indisponível.',409,'CONFLICT');
      const rolador = mestre ? { userId: mestre.id, role: mestre.role, displayName: mestre.displayName, username: mestre.username } : actor;
      const novo = await rerollIndomitable(db, character, rolador, {
        kind: 'save', pendingEffectSaveId: pendingId, dice: [{ sides: 20 }],
        ...(mestre ? { visibility: 'private' as const } : {}),
      }, current.golpeMistico);
      result = { ...novo, clientId: current.roll.clientId, label: 'Salvaguarda · Indomável' };
    }
    if (current.version === 1 && result.total < row.dc && indomitableResource(character)) {
      const pendencia = checkpointIndomavel(current, result);
      await db.pendingEffectSave.update({ where: { id: row.id }, data: { resolutionSnapshot: { ...(row.resolutionSnapshot as object | null), inspirationSave: pendencia } as unknown as Prisma.InputJsonValue } });
      await db.characterOperation.create({data:{characterId:character.id,operationId:input.operationId,type:'inspiration-effect-save',requestFingerprint:fingerprint,result:{roll:pendencia.roll} as unknown as Prisma.InputJsonValue}});
      return { roll: pendencia.roll, replayed: false, resolution: null, damageResolution: null };
    }
    const sourceId = row.creatureAreaUseId ?? row.spellCastId;
    const source = sourceId ? await loadSaveDamageSource(sourceId,db,row.creatureAreaUseId ? 'creature-ability' : 'spell') : null;
    const isDamage = row.phase === 'initial' && source?.execution?.resolution.kind === 'save-damage';
    const damageResolution = isDamage ? await resolveSaveDamagePending(pendingId,result.total,actor.displayName,{},db) : null;
    const resolution = isDamage ? null : await resolvePendingEffectSave(pendingId,result.total,actor.displayName,db);
    if (resolution?.replayed || damageResolution?.replayed) throw new HttpError('Salvaguarda já resolvida.',409,'CONFLICT');
    // O recibo preserva o resultado mesmo quando o dano substitui o checkpoint.
    const snapshot = {roll:result};
    await db.characterOperation.create({data:{characterId:character.id,operationId:input.operationId,type:'inspiration-effect-save',requestFingerprint:fingerprint,result:snapshot as unknown as Prisma.InputJsonValue}});
    return {...snapshot,replayed:false,resolution,damageResolution};
  }, {timeout:15000});
  if (!outcome.replayed && outcome.roll.inspirationPending) {
    const { publishPendingEffectSaves } = await import('./pending-effect-saves.js');
    await publishPendingEffectSaves([{kind:'character',id:seed.targetEntityId}]);
  }
  if (!outcome.replayed && (outcome.resolution || outcome.damageResolution)) {
    try {
      await publishEffects([{kind:'character',id:seed.targetEntityId}]);
      if (outcome.resolution) await publishHoldPersonResult(outcome.resolution,actor.displayName,outcome.roll.isPrivate);
      if (outcome.damageResolution) await publishSaveDamageResult(outcome.damageResolution);
      const resolved = outcome.damageResolution ?? outcome.resolution!;
      const damage = outcome.damageResolution?.snapshot;
      await journalSpellSaveOutcome({target:{kind:'character',id:seed.targetEntityId},label:resolved.label,ability:seed.ability as AbilityKey,dc:seed.dc,total:outcome.roll.total,success:resolved.success,phase:seed.phase === 'ongoing' ? 'ongoing' : 'initial',privateRoll:outcome.roll.isPrivate,actorName:outcome.roll.actorName,...(!seed.creatureAreaUseId && damage && damage.finalDamage>0 ? {damage:{type:damage.damageType,raw:damage.rawDamage,afterSave:damage.damageAfterSave ?? damage.rawDamage,final:damage.finalDamage,rolls:damage.rolls}} : {})});
      const {publishFinalRequestedRoll}=await import('../dice/dice.service.js');publishFinalRequestedRoll(outcome.roll);
    } catch(error) {console.error('[Inspiração] decisão de salvaguarda confirmada; notificação falhou:',error);}
  }
  return {roll:outcome.roll.isPrivate ? hideReservedSave(outcome.roll) : outcome.roll,replayed:outcome.replayed};
}

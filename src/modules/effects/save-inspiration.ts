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

export interface SaveInspirationCheckpoint {
  version: 1; combatId: string; fingerprint: string; effectId: string; sides: number; roll: DiceRollDto;
}
export function saveInspirationCheckpoint(snapshot: unknown): SaveInspirationCheckpoint | null {
  const value = (snapshot as { inspirationSave?: SaveInspirationCheckpoint } | null)?.inspirationSave;
  return value?.version === 1 && typeof value.effectId === 'string' && [6,8,10,12].includes(value.sides) && Number.isFinite(value.roll?.total) ? value : null;
}

/** Suspende saves públicos de efeito/dano; não aplica consequências antes da escolha. */
export async function rollInspiredEffectSave(actor: DiceActor, input: TableRollInput, roll: () => Promise<DiceRollDto>): Promise<DiceRollDto | null> {
  const seed = await prisma.pendingEffectSave.findUniqueOrThrow({ where: { id: input.pendingEffectSaveId } });
  if (!['character','combatant'].includes(seed.targetEntityKind))return null;
  const npc=seed.targetEntityKind==='combatant';
  if(npc&&actor.role!=='MASTER')throw new HttpError('Somente o Mestre decide pelo NPC.',403,'FORBIDDEN');
  if(!npc&&(seed.visibility==='private'||actor.role==='MASTER'&&input.visibility==='private'))return null;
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
      return previous.roll;
    }
    const effect = await db.effectInstance.findFirst({ where: { targetEntityKind:row.targetEntityKind,targetEntityId:row.targetEntityId, status: 'active', definitionId: { in: [...BARDIC_INSPIRATION_IDS] } }, orderBy: { createdAt: 'asc' } });
    if (!effect) return null;
    if (!input.clientId) throw new HttpError('Informe a chave da rolagem.', 400, 'VALIDATION_ERROR');
    const provisional = await roll();
    if (provisional.autoFail) return null;
    const snapshot: SaveInspirationCheckpoint = { version: 1, combatId: unit.combatId, fingerprint, effectId: effect.id, sides: Number(effect.definitionId!.split('.d')[1]), roll: { ...provisional, inspirationPending: true } };
    await db.pendingEffectSave.update({ where: { id: row.id }, data: { resolutionSnapshot: { inspirationSave: snapshot } as unknown as Prisma.InputJsonValue } });
    return snapshot.roll;
  }, { timeout: 15000 });
  if (result) {
    const { publishPendingEffectSaves } = await import('./pending-effect-saves.js');
    await publishPendingEffectSaves([{kind:npc?'combatant':'character',id:seed.targetEntityId}]);
  }
  return result;
}

/** Consumo e resolução do efeito na MESMA transação do recibo. */
export async function decideEffectSaveInspiration(actor: DiceActor, pendingId: string, input: z.infer<typeof inspirationDecisionSchema>) {
  const seed = await prisma.pendingEffectSave.findUnique({ where: { id: pendingId } });
  if(!seed)throw new HttpError('Salvaguarda indisponível.',404);
  if(seed.targetEntityKind==='combatant')return (await import('./npc-save-inspiration.js')).decideNpcEffectInspiration(actor,seed,input);
  if(seed.targetEntityKind!=='character')throw new HttpError('Salvaguarda indisponível.',404);
  const fingerprint = createHash('sha256').update(JSON.stringify({pendingId,useInspiration:input.useInspiration})).digest('hex');
  const checkpoint = saveInspirationCheckpoint(seed.resolutionSnapshot);
  if (!checkpoint) {
    // O finalizador de dano substitui o checkpoint pelo snapshot canônico.
    // O recibo continua sendo a autoridade para retries após essa substituição.
    const owner = await prisma.character.findUnique({where:{id:seed.targetEntityId}});
    if (!owner || owner.userId !== actor.userId) throw new HttpError('Somente o dono decide sobre a Inspiração.',403,'FORBIDDEN');
    const previous = await prisma.characterOperation.findUnique({where:{characterId_operationId:{characterId:owner.id,operationId:input.operationId}}});
    if (previous) {
      if (previous.type !== 'inspiration-effect-save' || previous.requestFingerprint !== fingerprint) throw new HttpError('Chave reutilizada.',409,'IDEMPOTENCY_KEY_REUSED');
      return {...(previous.result as unknown as {roll:DiceRollDto}),replayed:true};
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
    if (input.useInspiration) result = await consumeInspirationForRoll(db,character.id,input.expectedVersion,current.effectId,result);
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
  if (!outcome.replayed && (outcome.resolution || outcome.damageResolution)) {
    try {
      await publishEffects([{kind:'character',id:seed.targetEntityId}]);
      if (outcome.resolution) await publishHoldPersonResult(outcome.resolution,actor.displayName);
      if (outcome.damageResolution) await publishSaveDamageResult(outcome.damageResolution);
      const resolved = outcome.damageResolution ?? outcome.resolution!;
      const damage = outcome.damageResolution?.snapshot;
      await journalSpellSaveOutcome({target:{kind:'character',id:seed.targetEntityId},label:resolved.label,ability:seed.ability as AbilityKey,dc:seed.dc,total:outcome.roll.total,success:resolved.success,phase:seed.phase === 'ongoing' ? 'ongoing' : 'initial',privateRoll:false,actorName:outcome.roll.actorName,...(!seed.creatureAreaUseId && damage && damage.finalDamage>0 ? {damage:{type:damage.damageType,raw:damage.rawDamage,afterSave:damage.damageAfterSave ?? damage.rawDamage,final:damage.finalDamage,rolls:damage.rolls}} : {})});
      const {publishFinalRequestedRoll}=await import('../dice/dice.service.js');publishFinalRequestedRoll(outcome.roll);
    } catch(error) {console.error('[Inspiração] decisão de salvaguarda confirmada; notificação falhou:',error);}
  }
  return {roll:outcome.roll,replayed:outcome.replayed};
}

import {bardStateOf} from '../shared/bard-state.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { getMulticlassFeatures,normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { deathStateOf } from '../shared/death.js';
import { entitySchema,type MechanicalEntity,deriveConditionEffects } from '../shared/conditions.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { combatSpatialIndexById, gridSpatialProvider, spatialBodyOf } from '../combat/spatial/spatial-distance.service.js';
import { castingTurnContext, commitCastingEconomy } from '../spells/execution/spell-casting-economy.js';
import { buildDurationSnapshot } from '../spells/execution/spell-duration.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { publishEffects, effectModifierSetFor } from '../effects/effects.service.js';
import { toEffectDto } from '../effects/effects.dto.js';
import { BARDIC_INSPIRATION_IDS, BARDIC_INSPIRATION_DEFINITIONS, bardicInspirationDie } from '../effects/definitions/bardic-inspiration.js';
import { characterClassAdjustments, toCharacterDto } from './characters.dto.js';
import { loadCatalogLookup } from './inventory-sync.js';

export const bardicInspirationSchema = z.object({
  targetCharacterId: z.string().min(1).optional(), targetEntity:entitySchema.optional(), combatId: z.string().min(1).nullable(),
  confirmation:z.object({withinRange:z.boolean(),canHear:z.boolean()}).strict().optional(),
  expectedVersion: z.number().int().nonnegative(), expectedTargetVersion: z.number().int().nonnegative(),
  expectedCombatVersion: z.number().int().nonnegative().nullable(), operationId: z.string().uuid(),
}).strict().refine(input=>Number(!!input.targetCharacterId)+Number(!!input.targetEntity)===1,{message:'Informe exatamente um alvo.',path:['targetEntity']});
type Actor = { userId: string; username: string; role?:'MASTER'|'PLAYER' };
const TYPE = 'feature.bardic-inspiration-grant';
async function sourceContext(db: Prisma.TransactionClient, actor: Actor, targetBardId?:string) {
  if(targetBardId&&actor.role!=='MASTER')throw new HttpError('Somente o Mestre administra outro Bardo.',403,'FORBIDDEN');
  const character = await db.character.findUnique({ where: targetBardId?{id:targetBardId}:{userId:actor.userId} });
  if (!character) throw new HttpError('Esta ficha ainda não foi criada.', 404);
  const resource = characterClassAdjustments(character).resources.find(r => r.id === 'bardic-inspiration');
  const level = normalizeClassEntries(character.classes).find(c => c.classKey === 'bard')?.level ?? 0;
  if (!resource || !level) throw new HttpError('Inspiração de Bardo indisponível nesta ficha.', 403, 'FEATURE_NOT_AVAILABLE');
  const source = await loadEntity({ kind: 'character', id: character.id }, db);
  return { character, source, resource, sides: bardicInspirationDie(level) };
}
async function characterTargetReason(db: Prisma.TransactionClient, source: Awaited<ReturnType<typeof sourceContext>>, targetId: string) {
 const blocked=(reason:string)=>({reason,requiresConfirmation:false});
 if(targetId===source.character.id)return blocked('Inspiração exige outra criatura.');
 const row=await db.character.findFirst({where:{id:targetId,user:{role:'PLAYER'}}});if(!row)return blocked('Alvo indisponível.');
 const target=await loadEntity({kind:'character',id:row.id},db),effects=deriveConditionEffects(target.state);
 if(deathStateOf(row.deathState).dead||effects.hearingChecksAutoFail||effects.active.includes('unconscious'))return blocked('O alvo não pode ouvir a inspiração neste estado.');
 const held=await db.effectInstance.findFirst({where:{status:'active',definitionId:{in:[...BARDIC_INSPIRATION_IDS]},targetEntityKind:'character',targetEntityId:targetId}});
 if(held)return blocked('O alvo já possui um dado de Inspiração.');
 if(!source.source.combat&&target.combat)return blocked('Inclua o Bardo no combate antes de inspirar um participante.');
 if(!source.source.combat||!target.combat||source.source.combat.id!==target.combat.id)return {reason:null,requiresConfirmation:true};
 const unit=await db.combatant.findUnique({where:{id:target.combat.combatantId},select:{spatialVisibility:true}});if(!unit||unit.spatialVisibility==='master-only')return blocked('Alvo indisponível.');
 const index=await combatSpatialIndexById(db,source.source.combat.id),provider=gridSpatialProvider(index),range=provider.evaluateRange(source.source.entity,target.entity,60);
 if(range==='fail')return blocked('O alvo está além de 18 m.');
 const differentHeight=index&&spatialBodyOf(index,source.source.entity)?.elevationFeet!==spatialBodyOf(index,target.entity)?.elevationFeet;
 return {reason:null,requiresConfirmation:!!differentHeight||range!=='pass'||provider.evaluateClearPath(source.source.entity,target.entity)!=='pass'};
}
function targetOf(input:z.infer<typeof bardicInspirationSchema>):MechanicalEntity{return input.targetEntity??{kind:'character',id:input.targetCharacterId!};}
async function targetReason(db:Prisma.TransactionClient,source:Awaited<ReturnType<typeof sourceContext>>,target:MechanicalEntity,actor:Actor){
 if(target.kind==='character')return characterTargetReason(db,source,target.id);
 const blocked=(reason:string)=>({reason,requiresConfirmation:false});
 if(target.kind==='combatant'){
  const unit=await db.combatant.findUnique({where:{id:target.id}});
  if(!unit||unit.characterId||!unit.creatureId||unit.spatialVisibility==='master-only'&&actor.role!=='MASTER')return blocked('Alvo indisponível.');
  if(source.source.combat?.id!==unit.combatId)return blocked('Inclua o Bardo no mesmo combate do alvo.');
 }else{
  if(actor.role!=='MASTER')return blocked('O Mestre administra alvos fora de combate.');
  if(await db.combatant.findFirst({where:{creatureId:target.id,combat:{status:{in:['ACTIVE','PENDING_INITIATIVE']}}},select:{id:true}}))return blocked('Escolha a instância do alvo em combate.');
 }
 const loaded=await loadEntity(target,db).catch(()=>null);if(!loaded)return blocked('Alvo indisponível.');
 const senses=deriveConditionEffects(loaded.state);if(loaded.hpCurrent<=0||senses.hearingChecksAutoFail||senses.active.includes('unconscious'))return blocked('O alvo não pode ouvir a inspiração neste estado.');
 if(await db.effectInstance.findFirst({where:{status:'active',definitionId:{in:[...BARDIC_INSPIRATION_IDS]},targetEntityKind:target.kind,targetEntityId:target.id}}))return blocked('O alvo já possui um dado de Inspiração.');
 if(!source.source.combat||!loaded.combat)return{reason:null,requiresConfirmation:true};
 const index=await combatSpatialIndexById(db,source.source.combat.id),provider=gridSpatialProvider(index),range=provider.evaluateRange(source.source.entity,target,60);
 if(range==='fail')return blocked('O alvo está além de 18 m.');
 const height=index&&spatialBodyOf(index,source.source.entity)?.elevationFeet!==spatialBodyOf(index,target)?.elevationFeet;
 return{reason:null,requiresConfirmation:!!height||range!=='pass'||provider.evaluateClearPath(source.source.entity,target)!=='pass'};
}
export async function bardicInspirationOptions(actor: Actor,targetBardId?:string) {
  return prisma.$transaction(async db => {
    const c = await sourceContext(db, actor,targetBardId);
    const turn = await castingTurnContext(db, c.source);
    const canUse = c.resource.remaining > 0 && c.source.hpCurrent > 0 && !deathStateOf(c.character.deathState).dead && !deriveConditionEffects(c.source.state).incapacitated && !bardStateOf(c.source.state.bard).soundBlocked && (c.source.combat?!!turn?.isCasterTurn&&!turn.bonusActionUsed:actor.role==='MASTER');
    const units = c.source.combat ? await db.combatant.findMany({ where: { combatId: c.source.combat.id, characterId: { not: null }, spatialVisibility: { not: 'master-only' } }, select: { characterId: true } }) : [];
    const rows = await db.character.findMany({ where: { ...(c.source.combat?{id:{in:units.flatMap(u=>u.characterId&&u.characterId!==c.character.id?[u.characterId]:[])}}:{id:{not:c.character.id}}), user: { role: 'PLAYER' } }, select: { id: true, name: true, version: true } });
    const targets:{id:string;name:string;version:number;reason:string|null;requiresConfirmation:boolean;entity?:MechanicalEntity}[]=[];
    for(const row of rows)targets.push({...row,...await targetReason(db,c,{kind:'character',id:row.id},actor)});
    if(c.source.combat){const npcs=await db.combatant.findMany({where:{combatId:c.source.combat.id,characterId:null,creatureId:{not:null},...(actor.role==='MASTER'?{}:{spatialVisibility:{not:'master-only'}})},select:{id:true,name:true,mechanicalVersion:true}});for(const npc of npcs){const entity:MechanicalEntity={kind:'combatant',id:npc.id};targets.push({id:npc.id,name:npc.name,version:npc.mechanicalVersion,entity,...await targetReason(db,c,entity,actor)});}}
    else if(actor.role==='MASTER'){const npcs=await db.creature.findMany({select:{id:true,name:true,version:true}});for(const npc of npcs){const entity:MechanicalEntity={kind:'creature',id:npc.id};targets.push({...npc,entity,...await targetReason(db,c,entity,actor)});}}
    return { characterVersion: c.character.version, combatId: c.source.combat?.id ?? null, combatVersion: c.source.combat?.version ?? null,
      sides: c.sides, remaining: c.resource.remaining, max: c.resource.max, canUse: !!canUse, requiresMaster:!c.source.combat, targets };
  }, { isolationLevel: 'RepeatableRead' });
}
/** Mesmo executor para combate e concessão assistida na exploração. */
export async function grantBardicInspiration(actor: Actor, input: z.infer<typeof bardicInspirationSchema>,targetBardId?:string) {
  if(targetBardId&&actor.role!=='MASTER')throw new HttpError('Somente o Mestre administra outro Bardo.',403,'FORBIDDEN');
  const owner = await prisma.character.findUnique({ where: targetBardId?{id:targetBardId}:{userId:actor.userId} });
  if (!owner) throw new HttpError('Esta ficha ainda não foi criada.', 404);
  const target=targetOf(input);
  const key = { characterId_operationId: { characterId: owner.id, operationId: input.operationId } };
  const fingerprint = createHash('sha256').update(JSON.stringify({ targetCharacterId: input.targetCharacterId,...(input.targetEntity?{targetEntity:input.targetEntity}:{}), combatId: input.combatId,...(targetBardId||input.confirmation?{sourceId:owner.id,actor:actor.userId,confirmation:input.confirmation??null}:{}) })).digest('hex');
  const replay = (row: { type: string; requestFingerprint: string; result: unknown }) => {
    if (row.type !== TYPE || row.requestFingerprint !== fingerprint) throw new HttpError('Chave já utilizada em outra operação.', 409, 'IDEMPOTENCY_KEY_REUSED');
    return { ...(row.result as { character: ReturnType<typeof toCharacterDto>; effect: ReturnType<typeof toEffectDto>; remaining: number }), replayed: true };
  };
  const existing = await prisma.characterOperation.findUnique({ where: key });
  if (existing) return replay(existing);
  const catalog = await loadCatalogLookup([owner.inventory]);
  let result;
  try {
    result = await prisma.$transaction(async db => {
      const previous = await db.characterOperation.findUnique({ where: key });
      if (previous) return replay(previous);
      const c = await sourceContext(db, actor,targetBardId);
      if (c.character.version !== input.expectedVersion) throw new HttpError('A ficha mudou; confira a inspiração.', 409, 'CONFLICT');
      if (c.resource.remaining < 1) throw new HttpError('Sem usos de Inspiração de Bardo.', 409, 'INSUFFICIENT_RESOURCE');
      if (c.source.hpCurrent <= 0 || deathStateOf(c.character.deathState).dead || deriveConditionEffects(c.source.state).incapacitated||bardStateOf(c.source.state.bard).soundBlocked) throw new HttpError('O bardo não pode agir neste estado.', 409, 'FEATURE_INCAPACITATED');
      const turn=await castingTurnContext(db,c.source);
      if(c.source.combat){
       if(c.source.combat.status!=='ACTIVE'||c.source.combat.id!==input.combatId||input.expectedCombatVersion===null)throw new HttpError('Confira o combate atual.',409,'FEATURE_COMBAT_REQUIRED');
       const locked=await db.combat.updateMany({where:{id:input.combatId,version:input.expectedCombatVersion,status:'ACTIVE'},data:{version:{increment:1}}});if(!locked.count)throw new HttpError('O combate mudou.',409,'CONFLICT');
       if(!turn?.isCasterTurn)throw new HttpError('Aguarde seu turno.',409,'FEATURE_OUT_OF_TURN');
      }else if(input.combatId!==null||input.expectedCombatVersion!==null)throw new HttpError('O contexto de combate mudou.',409,'CONFLICT');
      const reason=await targetReason(db,c,target,actor);if(reason.reason)throw new HttpError(reason.reason,409,'INSPIRATION_TARGET_UNAVAILABLE');
      if(reason.requiresConfirmation&&!(actor.role==='MASTER'&&input.confirmation?.withinRange&&input.confirmation.canHear))throw new HttpError('O Mestre precisa confirmar alcance e audição.',409,'INSPIRATION_ADJUDICATION_REQUIRED');
      if(input.confirmation&&actor.role!=='MASTER')throw new HttpError('A confirmação pertence ao Mestre.',403,'FORBIDDEN');
      if(turn)await commitCastingEconomy(db,turn,'bonus-action');
      const targetWrite=target.kind==='character'?await db.character.updateMany({where:{id:target.id,version:input.expectedTargetVersion},data:{version:{increment:1}}}):target.kind==='creature'?await db.creature.updateMany({where:{id:target.id,version:input.expectedTargetVersion},data:{version:{increment:1}}}):await db.combatant.updateMany({where:{id:target.id,mechanicalVersion:input.expectedTargetVersion},data:{mechanicalVersion:{increment:1}}});
      if (targetWrite.count !== 1) throw new HttpError('O alvo mudou; nenhum uso foi gasto.', 409, 'CONFLICT');
      const state = normalizeClassState(c.character.classState);
      state.used['bardic-inspiration'] = c.resource.used + 1;
      const written = await db.character.updateMany({ where: { id: owner.id, version: input.expectedVersion }, data: { classState: state as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
      if (written.count !== 1) throw new HttpError('A ficha mudou; nenhum uso foi gasto.', 409, 'CONFLICT');
      const definition = BARDIC_INSPIRATION_DEFINITIONS[`feature.bardic-inspiration.${getMulticlassFeatures(normalizeClassEntries(c.character.classes)).some(f=>f.id==='combat-inspiration')?'valor.':''}d${c.sides}`]!;
      const combat = input.combatId?await db.combat.findUniqueOrThrow({ where: { id: input.combatId } }):null;
      const duration = buildDurationSnapshot({ definition: { kind: 'timed', amount: 10, unit: 'minute' }, combat: combat&&turn?{
        combatId: combat.id, anchorCombatantId: turn.combatantId, roundNumber: combat.round, turnSequence: turn.turnSequence,
      }:null });
      const effect = await db.effectInstance.create({ data: {
        definitionId: definition.definitionId, label: definition.label, sourceType: 'feature', sourceId: input.operationId,
        groupId: `bardic-inspiration:${owner.id}:${input.operationId}`, sourceEntityKind: 'character', sourceEntityId: owner.id, sourceLabel: c.character.name,
        targetEntityKind: target.kind, targetEntityId: target.id, createdBy: actor.userId, visibility: target.kind==='creature'||target.kind==='combatant'&&(await db.combatant.findUniqueOrThrow({where:{id:target.id}})).spatialVisibility==='master-only'?'private':'public', status: 'active',
        modifiers: definition.modifiers() as unknown as Prisma.InputJsonValue, conditions: [], turnTriggers: [], durationSnapshot: duration as unknown as Prisma.InputJsonValue,
      } });
      if(combat)await appendCombatJournal({ combatId: combat.id, actorName: c.character.name, action: TYPE, message: `Inspiração de Bardo — dado d${c.sides} concedido.` }, db);
      const fresh = await db.character.findUniqueOrThrow({ where: { id: owner.id } });
      const snapshot = { character: toCharacterDto(fresh, actor.username, catalog, await effectModifierSetFor(c.source.entity, db)), effect: toEffectDto(effect), remaining: c.resource.remaining - 1, replayed: false };
      await db.characterOperation.create({ data: { characterId: owner.id, operationId: input.operationId, type: TYPE, requestFingerprint: fingerprint, result: snapshot as unknown as Prisma.InputJsonValue } });
      return snapshot;
    });
  } catch (error) {
    const previous = await prisma.characterOperation.findUnique({ where: key });
    if (previous) return replay(previous);
    if (['P2034', 'P2002'].includes((error as { code?: string }).code ?? '')) throw new HttpError('Operação concorrente; confira as fichas.', 409, 'CONFLICT');
    throw error;
  }
  if (!result.replayed) {
    try { await publishCharacter(owner.id); await publishEffects([target]); await refreshCombatForEffects(); }
    catch (error) { console.error('[Inspiração de Bardo] falha ao notificar concessão confirmada:', error); }
  }
  return result;
}

import {weaponTargetHash} from '../../combat/weapon-inspiration.js';
import type {MechanicalEntity} from '../../shared/conditions.js';
import { appendCombatJournal } from '../../combat/combat-journal.js';
import { getSpell } from '../../shared/spells/index.js';
import { z } from 'zod';
import { prisma } from '../../../config/prisma.js';
import { HttpError } from '../../../lib/http-error.js';
import { runCombatOperation, loadCombatById, type CombatActor } from '../../combat/combat.service.js';
import { hideMasterPrivateState, toCombatDto } from '../../combat/combat.dto.js';
import { consumeEntityInspirationForRoll } from '../../effects/inspiration-consumption.js';
import { publishEffects } from '../../effects/effects.service.js';
import { loadEntity } from '../../mechanical/mechanical.service.js';
import type { DiceRollDto } from '../../dice/dice.dto.js';
import { magicCheckpoint, magicContextHash, magicProtectionCheckpoint,loadMagicSource,magicSourceUnit } from './magic-inspiration-checkpoint.js';
import { spellExecutionDefinition } from './spell-execution-registry.js';
import { publishAttackDamageResult, resolveAttackDamageSpell, type AttackDamageResult } from './attack-damage-resolution.js';
import { toSpellCastDto } from './spell-cast.dto.js';

export const magicInspirationDecisionSchema = z.object({
  useInspiration:z.boolean(), expectedTestVersion:z.literal(1), expectedVersion:z.number().int().nonnegative(),
  expectedCombatVersion:z.number().int().nonnegative(), operationId:z.string().uuid(),
}).strict();
export const magicInspirationCancelSchema=magicInspirationDecisionSchema.pick({expectedCombatVersion:true,operationId:true});

/** Retoma o SpellCast comprometido; não passa novamente pelo consumo de Ação/espaço. */
export async function decideMagicInspiration(actor:CombatActor, combatId:string, castId:string, input:z.infer<typeof magicInspirationDecisionSchema>) {
  let resolution:AttackDamageResult|null=null;
  let changedEntity:MechanicalEntity|null=null;
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,castId,useInspiration:input.useInspiration,expectedCharacterVersion:input.expectedVersion};
  const result=await runCombatOperation(actor,operationInput,'magic-inspiration-decision',async(db,combat)=>{
    await db.$queryRaw`SELECT id FROM spell_casts WHERE id = ${castId} FOR UPDATE`;
    const cast=await db.spellCast.findUnique({where:{id:castId}});
    const pending=magicCheckpoint(cast?.resolutionSnapshot);
    if(!cast || cast.status!=='resolving' || cast.combatId!==combatId || !pending || pending.phase || !pending.effectId)throw new HttpError('Magia não aguarda Inspiração.',409,'CONFLICT');
    const character=await loadMagicSource(db,pending),sourceUnit=magicSourceUnit(combat,pending);
    if(character.entity.kind==='character'?character.ownerUserId!==actor.userId:actor.role!=='MASTER')throw new HttpError('A decisão pertence ao dono ou ao Mestre do NPC.',403,'FORBIDDEN');
    if(pending.sourceStateHash&&(!sourceUnit||weaponTargetHash(sourceUnit)!==pending.sourceStateHash))throw new HttpError('O conjurador mudou após a rolagem.',409,'ATTACK_CONTEXT_CHANGED');
    if(character.version!==input.expectedVersion)throw new HttpError('A ficha mudou; atualize a decisão.',409,'CONFLICT');
    if(character.version!==pending.sourceVersion || combat.version!==pending.combatVersion+1 || combat.turnSequence!==pending.turnSequence)throw new HttpError('O contexto mudou; o Mestre deve cancelar a magia.',409,'ATTACK_CONTEXT_CHANGED');
    const targetRecord=pending.target.kind==='character' ? await db.character.findUnique({where:{id:pending.target.id}}) : pending.target.kind==='combatant' ? await db.combatant.findUnique({where:{id:pending.target.id}}) : await db.creature.findUnique({where:{id:pending.target.id}});
    if(!targetRecord || magicContextHash(targetRecord)!==pending.contextHash)throw new HttpError('O alvo mudou; o Mestre deve cancelar a magia.',409,'ATTACK_CONTEXT_CHANGED');
    const execution=spellExecutionDefinition(cast.spellId);
    if(!execution || magicContextHash(execution)!==pending.definitionHash)throw new HttpError('A definição mudou; o Mestre deve cancelar a magia.',409,'ATTACK_CONTEXT_CHANGED');
    let die:{sides:number;value:number;sign:1|-1}|undefined;
    if(input.useInspiration){
      const original:DiceRollDto={id:castId,actorUserId:actor.userId,clientId:null,actorName:character.name,kind:'free',label:'Ataque mágico',dice:[],bonus:0,total:0,advantage:false,disadvantage:false,isPrivate:false,crit:false,lucky:false,at:new Date().toISOString()};
      const inspired=await consumeEntityInspirationForRoll(db,character.entity,character.version,pending.effectId,original);
      const rolled=inspired.effectModifiers!.dice.at(-1)!;
      die={sides:rolled.sides,value:rolled.value,sign:rolled.sign};
    }
    changedEntity=character.entity;
    resolution=await resolveAttackDamageSpell(db,cast,{caster:await loadEntity(character.entity,db),assignments:await Promise.all((pending.assignments??[pending.target]).map(target=>loadEntity(target,db)))},execution,{inspirationContinuation:{checkpoint:pending,die}});
    if(!resolution.snapshot.attacks.length){
      const next=magicCheckpoint(resolution.cast.resolutionSnapshot) ?? magicProtectionCheckpoint(resolution.cast.resolutionSnapshot);
      if (!next) throw new HttpError('A continuação do ataque mágico não foi gravada.', 409, 'ATTACK_CONTEXT_CHANGED');
      await db.spellCast.update({where:{id:castId},data:{resolutionSnapshot:{...next,receipts:[...(next.receipts??[]),input.operationId]} as unknown as import('@prisma/client').Prisma.InputJsonValue}});
      return {combat:actor.role==='MASTER'?toCombatDto(await loadCombatById(combatId,db),'MASTER'):hideMasterPrivateState(toCombatDto(await loadCombatById(combatId,db),'MASTER')),cast:toSpellCastDto(resolution.cast)};
    }
    await (await import('./cutting-words-magic.js')).finishReceipts(db,combatId,{...pending,receipts:[...(pending.receipts??[]),input.operationId]},toSpellCastDto(resolution.cast));
    const occurrence=resolution.snapshot.attacks[pending.index]!;
    const inspiration=die ? ` + Inspiração d${die.sides} (${die.value})` : '';
    await appendCombatJournal({combatId,private:sourceUnit?.spatialVisibility==='master-only'||combat.combatants.some(u=>u.spatialVisibility==='master-only'&&(pending.target.kind==='character'?u.characterId===pending.target.id:u.id===pending.target.id)),actorName:character.name,action:'magic-inspiration-result',message:`${getSpell(cast.spellId)?.namePt ?? 'Ataque mágico'}: d20 ${pending.selection.naturalRoll}${inspiration}, total ${occurrence.attack.total} — ${occurrence.attack.hit?'acerto':'erro'}${occurrence.damage ? `, ${occurrence.damage.finalDamage} de dano` : ''}.`},db);
    return {combat:actor.role==='MASTER'?toCombatDto(await loadCombatById(combatId,db),'MASTER'):hideMasterPrivateState(toCombatDto(await loadCombatById(combatId,db),'MASTER')),cast:toSpellCastDto(resolution.cast)};
  });
  if(resolution)await publishAttackDamageResult(resolution);
  if(changedEntity)await publishEffects([changedEntity]);
  return result;
}

/** Cancelar preserva os custos já comprometidos e a Inspiração ainda disponível. */
export async function cancelMagicInspiration(actor:CombatActor,combatId:string,castId:string,input:z.infer<typeof magicInspirationCancelSchema>){
  if(actor.role!=='MASTER')throw new HttpError('Somente o Mestre cancela a magia já rolada.',403,'FORBIDDEN');
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,castId};
  return runCombatOperation(actor,operationInput,'magic-inspiration-decision',async(db,combat)=>{
    const cast=await db.spellCast.findUnique({where:{id:castId}});
    if(!cast || cast.combatId!==combatId || cast.status!=='resolving' || !magicCheckpoint(cast.resolutionSnapshot) || magicCheckpoint(cast.resolutionSnapshot)?.phase)throw new HttpError('Magia não aguarda Inspiração.',409,'CONFLICT');
    const cancelled=await db.spellCast.update({where:{id:castId},data:{status:'cancelled',outcome:'cancelled',resolutionReason:'master-cancelled-after-d20',resolvedAt:new Date()}});
    await appendCombatJournal({combatId,actorName:actor.username,action:'magic-inspiration-cancel',message:'Magia cancelada após o d20; custos comprometidos permanecem gastos.'},db);
    return {combat:toCombatDto(await loadCombatById(combatId,db),'MASTER'),cast:toSpellCastDto(cancelled)};
  });
}

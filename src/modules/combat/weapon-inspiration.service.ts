import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { resolveAttack, runCombatOperation, hideTargetStats, type CombatActor } from './combat.service.js';
import { hasPrivateMechanicalState, hideMasterPrivateState, toCombatDto } from './combat.dto.js';
import { weaponCheckpoint } from './weapon-inspiration.js';
import { consumeInspirationForRoll } from '../effects/inspiration-consumption.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import { appendCombatJournal } from './combat-journal.js';
import { publishEffects } from '../effects/effects.service.js';

export const weaponInspirationDecisionSchema=z.object({useInspiration:z.boolean(),expectedVersion:z.number().int().nonnegative(),expectedTestVersion:z.literal(1),expectedCombatVersion:z.number().int().nonnegative(),operationId:z.string().uuid()}).strict();
export const weaponInspirationCancelSchema=weaponInspirationDecisionSchema.pick({expectedCombatVersion:true,operationId:true});

export async function decideWeaponInspiration(actor: CombatActor, combatId: string, attackOperationId: string, input: z.infer<typeof weaponInspirationDecisionSchema>) {
  const original=await prisma.combatOperation.findUnique({where:{combatId_operationId:{combatId,operationId:attackOperationId}}});
  const checkpoint=weaponCheckpoint(original?.snapshot);
  // Retry concluído não precisa de um checkpoint ainda aberto.
  const prior=await prisma.combatOperation.findUnique({where:{combatId_operationId:{combatId,operationId:input.operationId}}});
  if (!checkpoint && !prior) throw new HttpError('Ataque não aguarda Inspiração.',409,'CONFLICT');
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,attackOperationId,useInspiration:input.useInspiration,expectedCharacterVersion:input.expectedVersion};
  if (!checkpoint) {
    // runCombatOperation confere o fingerprint e o autor antes de devolver o recibo.
    const replay = await runCombatOperation<{combat:import('./combat.dto.js').CombatDto;result?:import('../../realtime/events.js').AttackResolvedPayload|null;weaponTargetId?:string}>(actor,operationInput,'weapon-inspiration-decision',async()=>{throw new HttpError('Decisão encerrada.',409,'CONFLICT');});
    return {...replay,...(actor.role!=='MASTER' && replay.result && hasPrivateMechanicalState(replay.combat.combatants.find(u=>u.id===replay.weaponTargetId)?.kind ?? 'CREATURE') ? {result:hideTargetStats(replay.result)} : {})};
  }
  if (checkpoint.ownerUserId !== actor.userId) throw new HttpError('Somente o dono decide sobre a Inspiração.',403,'FORBIDDEN');
  const continuation={operationId:attackOperationId,checkpoint,inspirationDie:undefined as {sides:number;value:number;sign:1|-1}|undefined};
  const response=await resolveAttack(actor,checkpoint.input,{
    operationType:'weapon-inspiration-decision',operationInput,inspirationContinuation:continuation,
    beforeAttack:async({db,combat})=>{
      const stored=await db.combatOperation.findUniqueOrThrow({where:{combatId_operationId:{combatId,operationId:attackOperationId}}});
      const live=weaponCheckpoint(stored.snapshot);
      if (!live || live.turnSequence!==combat.turnSequence || live.ownerUserId!==actor.userId) throw new HttpError('A decisão ou o turno mudou.',409,'CONFLICT');
      if(live.pauseCombatVersion+1!==combat.version)throw new HttpError('O combate mudou durante a espera; o Mestre deve cancelar o ataque.',409,'ATTACK_CONTEXT_CHANGED');
      const character=await db.character.findUniqueOrThrow({where:{id:live.characterId}});
      if(character.version!==live.sourceVersion)throw new HttpError('A ficha mudou após a rolagem; o Mestre deve cancelar o ataque.',409,'ATTACK_CONTEXT_CHANGED');
      if (character.version!==input.expectedVersion) throw new HttpError('A ficha mudou; atualize a decisão.',409,'CONFLICT');
      if (input.useInspiration) {
        const originalRoll: DiceRollDto={id:attackOperationId,actorUserId:actor.userId,clientId:null,actorName:live.attackerName,kind:'free',label:live.attackName,dice:[],bonus:0,total:live.attackTotal,advantage:false,disadvantage:false,isPrivate:false,crit:false,lucky:false,at:new Date().toISOString()};
        const inspired=await consumeInspirationForRoll(db,live.characterId,input.expectedVersion,live.effectId,originalRoll);
        const die=inspired.effectModifiers!.dice.at(-1)!;continuation.inspirationDie={sides:die.sides,value:die.value,sign:die.sign};
      }
    },
  });
  await publishEffects([{kind:'character',id:checkpoint.characterId}]);
  return response;
}

export async function cancelWeaponInspiration(actor: CombatActor, combatId:string, attackOperationId:string, input:z.infer<typeof weaponInspirationCancelSchema>) {
  if(actor.role!=='MASTER')throw new HttpError('Somente o Mestre cancela o ataque já rolado.',403,'FORBIDDEN');
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,attackOperationId};
  return runCombatOperation(actor,operationInput,'weapon-inspiration-decision',async(db,combat)=>{
    const key={combatId_operationId:{combatId,operationId:attackOperationId}};
    const original=await db.combatOperation.findUnique({where:key});
    if(!weaponCheckpoint(original?.snapshot))throw new HttpError('Ataque não aguarda decisão.',409,'CONFLICT');
    await appendCombatJournal({combatId,actorName:actor.username,action:'weapon-inspiration-cancel',message:'Ataque cancelado pelo Mestre após o d20; Ação/munição já gastas permanecem consumidas.'},db);
    const dto=toCombatDto(combat,'MASTER');
    await db.combatOperation.update({where:key,data:{snapshot:{combat:hideMasterPrivateState(dto),result:null,inspirationCancelled:true} as unknown as Prisma.InputJsonValue}});
    return{combat:dto};
  });
}

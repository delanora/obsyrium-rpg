import { alcanceDoEmpurraoSchema, MANOBRAS_DE_ACERTO, manobraDeAcertoSchema } from '../shared/manobras-de-acerto.js';
import { assertInspiredOpportunity, settleOpportunityAttack, cancelInspiredOpportunity, publishContinuationVisual, type ContinuationSegment, type OpportunitySettlement } from './spatial/opportunity-attack.service.js';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { resolveAttack, runCombatOperation, hideTargetStats, loadCombatById, publishCharacter, type AttackResolutionHooks, type CombatActor } from './combat.service.js';
import { hasPrivateMechanicalState, hideMasterPrivateState, toCombatDto } from './combat.dto.js';
import { weaponCheckpoint,weaponTargetHash } from './weapon-inspiration.js';
import { consumeEntityInspirationForRoll } from '../effects/inspiration-consumption.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import { appendCombatJournal } from './combat-journal.js';
import { publishEffects } from '../effects/effects.service.js';
import { gastarDadoDeSuperioridade } from '../characters/combat-superiority.service.js';

export const weaponInspirationDecisionSchema=z.object({useInspiration:z.boolean(),manobra:manobraDeAcertoSchema.optional(),alvoSecundarioId:z.string().min(1).max(128).optional(),empurrarPes:alcanceDoEmpurraoSchema.optional(),itemDesarmeId:z.string().min(1).max(128).optional(),atributoDaCd:z.enum(['strength','dexterity']).optional(),expectedVersion:z.number().int().nonnegative(),expectedTestVersion:z.literal(1),expectedCombatVersion:z.number().int().nonnegative(),operationId:z.string().uuid()}).strict();
export const weaponInspirationCancelSchema=weaponInspirationDecisionSchema.pick({expectedCombatVersion:true,operationId:true});

export async function decideWeaponInspiration(actor: CombatActor, combatId: string, attackOperationId: string, input: z.infer<typeof weaponInspirationDecisionSchema>) {
  const original=await prisma.combatOperation.findUnique({where:{combatId_operationId:{combatId,operationId:attackOperationId}}});
  const checkpoint=weaponCheckpoint(original?.snapshot);
  // Retry concluído não precisa de um checkpoint ainda aberto.
  const prior=await prisma.combatOperation.findUnique({where:{combatId_operationId:{combatId,operationId:input.operationId}}});
  if (!checkpoint && !prior) throw new HttpError('Ataque não aguarda Inspiração.',409,'CONFLICT');
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,attackOperationId,useInspiration:input.useInspiration,expectedCharacterVersion:input.expectedVersion,
    ...(input.manobra ? { manobra: input.manobra } : {}),
    ...(input.alvoSecundarioId ? { alvoSecundarioId: input.alvoSecundarioId } : {}),
    ...(input.empurrarPes !== undefined ? { empurrarPes: input.empurrarPes } : {}),
    ...(input.itemDesarmeId ? { itemDesarmeId: input.itemDesarmeId } : {}),
    ...(input.atributoDaCd ? { atributoDaCd: input.atributoDaCd } : {}),
  };
  if (!checkpoint) {
    // runCombatOperation confere o fingerprint e o autor antes de devolver o recibo.
    const replay = await runCombatOperation<{combat:import('./combat.dto.js').CombatDto;result?:import('../../realtime/events.js').AttackResolvedPayload|null;weaponTargetId?:string}>(actor,operationInput,'weapon-inspiration-decision',async()=>{throw new HttpError('Decisão encerrada.',409,'CONFLICT');});
    const {pendingWords: _checkpointInterno, ...publicReplay}=replay as typeof replay & {pendingWords?:unknown};
    return {...publicReplay,...(actor.role!=='MASTER' && replay.result && hasPrivateMechanicalState(replay.combat.combatants.find(u=>u.id===replay.weaponTargetId)?.kind ?? 'CREATURE') ? {result:hideTargetStats(replay.result)} : {})};
  }
  if (checkpoint.entity?actor.role!=='MASTER':checkpoint.ownerUserId !== actor.userId) throw new HttpError('Somente o dono decide sobre a Inspiração.',403,'FORBIDDEN');
  const continuation={operationId:attackOperationId,checkpoint,inspirationDie:undefined as {sides:number;value:number;sign:1|-1}|undefined};
  let movementVisual:ContinuationSegment|null=null;
  const opportunityId=checkpoint.opportunityId;
  const onResolved:AttackResolutionHooks<OpportunitySettlement>['onResolved']=opportunityId
    ? async({db,hit,critical,damageRolled})=>settleOpportunityAttack(
        db,combatId,opportunityId,checkpoint.input.attackId,actor,hit,critical,damageRolled,
        segment=>{movementVisual=segment;},
      )
    : undefined;
  const response=await resolveAttack<OpportunitySettlement>(actor,checkpoint.input,{
    operationType:'weapon-inspiration-decision',operationInput,inspirationContinuation:continuation,
    cuttingWordsReceipts: checkpoint.recibos,
    cuttingWordsResolved: checkpoint.decisao === 'distracting-strike' || checkpoint.decisao === 'on-hit',
    forcedReaction:!!checkpoint.opportunityId,
    onResolved,
    beforeAttack:async({db,combat})=>{
      const stored=await db.combatOperation.findUniqueOrThrow({where:{combatId_operationId:{combatId,operationId:attackOperationId}}});
      const live=weaponCheckpoint(stored.snapshot);
      if (!live || live.turnSequence!==combat.turnSequence || (live.entity?actor.role!=='MASTER':live.ownerUserId!==actor.userId)) throw new HttpError('A decisão ou o turno mudou.',409,'CONFLICT');
      if(live.pauseCombatVersion+1!==combat.version)throw new HttpError('O combate mudou durante a espera; o Mestre deve cancelar o ataque.',409,'ATTACK_CONTEXT_CHANGED');
      const sourceVersion=live.entity?(await db.combatant.findUniqueOrThrow({where:{id:live.entity.id}})).mechanicalVersion:(await db.character.findUniqueOrThrow({where:{id:live.characterId}})).version;
      if(live.sourceRecordHash&&weaponTargetHash(combat.combatants.find(u=>u.id===live.attackerId)!)!==live.sourceRecordHash)throw new HttpError('A criatura mudou após a rolagem.',409,'ATTACK_CONTEXT_CHANGED');
      if(sourceVersion!==live.sourceVersion)throw new HttpError('A ficha mudou após a rolagem; o Mestre deve cancelar o ataque.',409,'ATTACK_CONTEXT_CHANGED');
      if (sourceVersion!==input.expectedVersion) throw new HttpError('A ficha mudou; atualize a decisão.',409,'CONFLICT');
      if(live.opportunityId)await assertInspiredOpportunity(db,combat,live.opportunityId,attackOperationId,live.attackerId,live.targetId);
      if ((input.manobra || input.atributoDaCd) && (live.decisao !== 'on-hit' || !input.useInspiration))
        throw new HttpError('Escolha de manobra incompatível com esta decisão.', 400, 'MANEUVER_INVALID_CONTEXT');
      if (input.itemDesarmeId && (live.decisao !== 'on-hit' || input.manobra !== 'disarming-attack' || !input.useInspiration))
        throw new HttpError('Esta decisão não permite escolher um objeto empunhado.', 400, 'MANEUVER_INVALID_CONTEXT');
      if (input.empurrarPes !== undefined && (live.decisao !== 'on-hit' || input.manobra !== 'pushing-attack' || !input.useInspiration))
        throw new HttpError('Só Ataque de Empurrão escolhe a distância do empurrão.', 400, 'MANEUVER_INVALID_CONTEXT');
      if (input.alvoSecundarioId && (live.decisao !== 'on-hit' || !['sweeping-attack','maneuvering-attack'].includes(input.manobra ?? '') || !input.useInspiration))
        throw new HttpError('Esta escolha não utiliza um alvo adicional.', 400, 'MANEUVER_INVALID_CONTEXT');
      if (input.useInspiration) {
        if (live.decisao) {
          const ficha = await db.character.findUniqueOrThrow({ where: { id: live.characterId } });
          const id = live.decisao === 'on-hit' ? input.manobra
            : live.decisao === 'precision' ? 'precision-attack' : live.decisao;
          if (!id || (live.decisao === 'on-hit' && (!input.manobra || !live.manobrasDeAcerto?.includes(input.manobra)))) {
            throw new HttpError('Escolha uma das manobras desta decisão.', 400, 'MANEUVER_INVALID_CONTEXT');
          }
          if (id === 'sweeping-attack' && !live.alvosDeAtaqueAmplo?.some(alvo => alvo.id === input.alvoSecundarioId))
            throw new HttpError('Escolha um segundo alvo ao alcance do Ataque Amplo.', 400, 'MANEUVER_INVALID_CONTEXT');
          if (id === 'maneuvering-attack' && !live.aliadosParaAtaqueManobrado?.some(aliado => aliado.id === input.alvoSecundarioId))
            throw new HttpError('Escolha um aliado disponível para o Ataque Manobrado.', 400, 'MANEUVER_INVALID_CONTEXT');
          if (id === 'disarming-attack' &&
              (input.itemDesarmeId || live.objetosParaDesarmar?.length) &&
              !live.objetosParaDesarmar?.some(objeto => objeto.id === input.itemDesarmeId))
            throw new HttpError('Escolha um dos objetos empunhados nesta decisão.', 400, 'MANEUVER_INVALID_CONTEXT');
          const gasto = await gastarDadoDeSuperioridade(db, ficha, id, input.atributoDaCd);
          continuation.checkpoint.manobra = {
            id, faces: gasto.faces, dado: gasto.dado, cd: gasto.cd,
            ...(input.alvoSecundarioId ? { alvoSecundarioId: input.alvoSecundarioId } : {}),
            ...(input.empurrarPes !== undefined ? { empurrarPes: input.empurrarPes } : {}),
            ...(input.itemDesarmeId ? { itemDesarmeId: input.itemDesarmeId } : {}),
          };
          if (live.decisao === 'precision') {
            continuation.inspirationDie = { sides: gasto.faces, value: gasto.dado, sign: 1 };
          }
          const efeito = id === 'precision-attack' ? 'à jogada de ataque' : id === 'sweeping-attack' ? 'ao dano do segundo alvo se acertar' : 'ao dano da arma';
          const nome = id === 'precision-attack' ? 'Ataque Preciso' : MANOBRAS_DE_ACERTO[id].nome;
          await appendCombatJournal({ combatId, actorName: ficha.name, action: id,
            message: `${nome} · +${gasto.dado} (d${gasto.faces}) ${efeito}.` }, db);
          return;
        }
        const originalRoll: DiceRollDto={id:attackOperationId,actorUserId:actor.userId,clientId:null,actorName:live.attackerName,kind:'free',label:live.attackName,dice:[],bonus:0,total:live.attackTotal,advantage:false,disadvantage:false,isPrivate:false,crit:false,lucky:false,at:new Date().toISOString()};
        const inspired=await consumeEntityInspirationForRoll(db,live.entity??{kind:'character',id:live.characterId},input.expectedVersion,live.effectId,originalRoll);
        const die=inspired.effectModifiers!.dice.at(-1)!;continuation.inspirationDie={sides:die.sides,value:die.value,sign:die.sign};
      }
    },
  });
  if(movementVisual)await publishContinuationVisual(combatId,movementVisual,input.operationId);
  if (checkpoint.decisao && input.useInspiration) await publishCharacter(checkpoint.characterId);
  await publishEffects([checkpoint.entity??{kind:'character',id:checkpoint.characterId}]);
  return response;
}

export async function cancelWeaponInspiration(actor: CombatActor, combatId:string, attackOperationId:string, input:z.infer<typeof weaponInspirationCancelSchema>) {
  if(actor.role!=='MASTER')throw new HttpError('Somente o Mestre cancela o ataque já rolado.',403,'FORBIDDEN');
  const operationInput={combatId,expectedVersion:input.expectedCombatVersion,operationId:input.operationId,attackOperationId};
  let movementVisual:ContinuationSegment|null=null;
  const response=await runCombatOperation(actor,operationInput,'weapon-inspiration-decision',async(db,combat)=>{
    const key={combatId_operationId:{combatId,operationId:attackOperationId}};
    const original=await db.combatOperation.findUnique({where:key});
    const checkpoint=weaponCheckpoint(original?.snapshot);
    if(!checkpoint)throw new HttpError('Ataque não aguarda decisão.',409,'CONFLICT');
    await appendCombatJournal({combatId,actorName:actor.username,action:'weapon-inspiration-cancel',message:'Ataque cancelado pelo Mestre após o d20; Ação, Reação e munição já gastas permanecem consumidas.'},db);
    if(checkpoint.opportunityId)await cancelInspiredOpportunity(db,combat,checkpoint.opportunityId,attackOperationId,segment=>{movementVisual=segment;});
    const dto=toCombatDto(await loadCombatById(combatId,db),'MASTER');
    await db.combatOperation.updateMany({where:{combatId,operationId:{in:[attackOperationId,...(checkpoint.recibos??[])]}},
      data:{snapshot:{combat:hideMasterPrivateState(dto),result:null,inspirationCancelled:true} as unknown as Prisma.InputJsonValue}});
    return{combat:dto};
  });
  if(movementVisual)await publishContinuationVisual(combatId,movementVisual,input.operationId);
  return response;
}

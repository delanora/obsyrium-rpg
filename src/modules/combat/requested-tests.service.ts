import {deferPeerless,mayPeerless} from './peerless-skill.js';
import {deferCuttingWordsTest,mayQueueCuttingWordsTest} from './cutting-words-tests.js';
import {assertNoPendingWeapon} from './weapon-inspiration.js';
import {pendingWordsTest} from './cutting-words-checkpoint.js';
import {runCombatOperation} from './combat.service.js';
import { BARDIC_INSPIRATION_IDS } from '../effects/definitions/bardic-inspiration.js';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { ServerEvents } from '../../realtime/events.js';
import { toCharacterDto, characterClassAdjustments } from '../characters/characters.dto.js';
import { halfProficiencyForAbility, abilityModifier } from '../shared/dnd5e.js';
import { savingThrowBonus } from '../shared/saving-throws.js';
import { requestedTestDefinition, type RequestedTestKind, requestedTestSchema } from '../shared/requested-tests.js';
import type { MechanicalEntity } from '../shared/conditions.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import type { TableRollInput } from '../dice/dice.schema.js';
import { runSpatialOperation } from './spatial/spatial-scene.service.js';
import { emitCombat, loadCombatById, type CombatActor } from './combat.service.js';
import { toCombatDto } from './combat.dto.js';
import { appendCombatJournal } from './combat-journal.js';
import type { z } from 'zod';

function requireMaster(actor: CombatActor) {
  if (actor.role !== 'MASTER') throw new HttpError('Apenas o Mestre solicita ou cancela testes.', 403, 'FORBIDDEN');
}
export async function requestCombatTest(actor: CombatActor, combatId: string, combatantId: string, input: z.infer<typeof requestedTestSchema>) {
  requireMaster(actor);
  return runSpatialOperation(actor, { ...input, combatId, combatantId }, 'combat-test-request', async (db, combat) => {
    if (!combat.combatants.some(item => item.id === combatantId)) throw new HttpError('Participante não encontrado.', 404);
    await db.combatTestRequest.create({ data: { combatId, combatantId, kind: input.kind, key: input.key, dc: input.dc,...(input.privateWordsAllowed?{result:{kind:'requested-test-options',privateWordsAllowed:true}}:{}) } });
    return { combat: toCombatDto(combat, actor.role) };
  });
}
export async function cancelCombatTest(actor: CombatActor, combatId: string, requestId: string, input: { expectedVersion: number; operationId: string }) {
  requireMaster(actor);
  const cancelOperation={...input,combatId,testRequestId:requestId};
  const previous=await prisma.combatOperation.findUnique({where:{combatId_operationId:{combatId,operationId:input.operationId}}});
  if((await pendingWordsTest(prisma,combatId))?.id===requestId||(previous?.snapshot as {cuttingWordsTestCancelled?:string}|null)?.cuttingWordsTestCancelled===requestId)return runCombatOperation(actor,cancelOperation,'cutting-words-test-decision',async(db,combat)=>{
    const changed=await db.combatTestRequest.updateMany({where:{id:requestId,combatId,status:'pending'},data:{status:'cancelled',version:{increment:1}}});if(changed.count!==1)throw new HttpError('Solicitação já encerrada.',409,'CONFLICT');
    await db.reactionOpportunity.updateMany({where:{combatId,kind:'cutting-words',status:'pending',resolution:{path:['testRequestId'],equals:requestId}},data:{status:'cancelled',resolvedAt:new Date()}});
    return{combat:toCombatDto(combat,actor.role),cuttingWordsTestCancelled:requestId};
  });
  return runSpatialOperation(actor, { ...input, combatId, testRequestId: requestId }, 'combat-test-cancel', async (db, combat) => {
    const changed = await db.combatTestRequest.updateMany({ where: { id: requestId, combatId, status: 'pending' }, data: { status: 'cancelled', version: { increment: 1 } } });
    if (changed.count !== 1) throw new HttpError('Solicitação já resolvida ou cancelada.', 409, 'CONFLICT');
    return { combat: toCombatDto(combat, actor.role) };
  });
}

/** A pendência fixa entidade, atributo, CD e bônus; o motor de dados aplica condições e efeitos. */
export async function resolveCombatTest(
  actor: CombatActor, input: TableRollInput,
  roll: (input: TableRollInput) => Promise<DiceRollDto>,
): Promise<{ roll: DiceRollDto; replayed: boolean }> {
  if (!input.pendingCombatTestId || !input.clientId || input.expectedTestVersion === undefined)
    throw new HttpError('Informe a solicitação, sua versão e a chave da rolagem.', 400, 'VALIDATION_ERROR');
  const seed = await prisma.combatTestRequest.findUnique({ where: { id: input.pendingCombatTestId }, select: { combatId: true } });
  if (!seed) throw new HttpError('Solicitação não encontrada.', 404);
  const fingerprint = createHash('sha256').update(JSON.stringify({ actor: actor.userId, input })).digest('hex');
  const outcome = await prisma.$transaction(async db => {
    // Mesma fronteira do combate: término, remoção e duas rolagens não podem vencer juntos.
    await db.$queryRaw`SELECT id FROM combats WHERE id = ${seed.combatId} FOR UPDATE`;
    const request = await db.combatTestRequest.findUnique({ where: { id: input.pendingCombatTestId }, include: { combat: true, combatant: { include: { character: true, creature: true } } } });
    if (!request) throw new HttpError('Solicitação não encontrada.', 404);
    const unit = request.combatant;
    const owner = unit.character?.userId ?? unit.ownerUserId;
    if (actor.role !== 'MASTER' && (!unit.character || owner !== actor.userId)) throw new HttpError('Este teste pertence a outro participante.', 403, 'FORBIDDEN');
    if ((request.status === 'resolved' || request.status === 'pending') && request.resolutionFingerprint === fingerprint && request.result)
      return { roll: request.result as unknown as DiceRollDto, replayed: true };
    if (request.result && (request.result as unknown as DiceRollDto).clientId === input.clientId)
      throw new HttpError('Chave de rolagem reutilizada com outro payload.', 409, 'IDEMPOTENCY_KEY_REUSED');
    const configured=(request.result as {kind?:string;privateWordsAllowed?:boolean}|null)?.kind==='requested-test-options';
    if (request.result&&!configured || request.status !== 'pending' || request.version !== input.expectedTestVersion || request.combat.status === 'ENDED')
      throw new HttpError('Solicitação já resolvida, cancelada ou desatualizada.', 409, 'CONFLICT');
    await assertNoPendingWeapon(db,seed.combatId);
    const definition = requestedTestDefinition(request.kind as RequestedTestKind, request.key);
    if (!definition) throw new HttpError('Teste inválido.', 409);
    const entity: MechanicalEntity = unit.characterId ? { kind: 'character', id: unit.characterId } : { kind: 'combatant', id: unit.id };
    let bonus: number;
    if (request.kind === 'save') bonus = await savingThrowBonus(entity, definition.ability, db);
    else if (unit.character) {
      const derived = toCharacterDto(unit.character).derived;
      bonus = request.kind === 'skill' ? derived.skills[request.key].total
        : derived.modifiers[definition.ability] + halfProficiencyForAbility(characterClassAdjustments(unit.character).halfProficiency, derived.proficiencyBonus, definition.ability);
    } else {
      if (!unit.creature) throw new HttpError('Cadastro do participante não encontrado.', 404);
      bonus = abilityModifier(unit.creature[definition.ability]);
    }
    const privateRoll = actor.role === 'MASTER' && input.visibility === 'private';
    const rolled = await roll({ ...input, pendingCombatTestId: undefined, pendingEffectSaveId: undefined,
      pendingConcentrationSaveId: undefined, entity, ability: definition.ability,
      kind: request.kind === 'save' ? 'save' : 'skill', skillKey: request.kind === 'skill' ? request.key : undefined, toolKey: undefined, dice: [{ sides: 20 }], bonus,
      private: privateRoll, label: definition.label });
    const result:DiceRollDto={...rolled,...(privateRoll&&configured&&(request.result as {privateWordsAllowed?:boolean}).privateWordsAllowed?{masterOpenedWords:true}:{}),
      ...(privateRoll && request.kind === 'save' && unit.character && input.inviteReservedSaveDecision
        ? { reservedSaveDecisionInvited: true } : {})};
    // A rolagem fica persistida, sem decidir sucesso nem permitir um segundo d20.
    const inspiration = !result.autoFail && (!result.isPrivate||result.reservedSaveDecisionInvited||!unit.character&&actor.role==='MASTER') ? await db.effectInstance.findFirst({ where: {
      targetEntityKind:entity.kind,targetEntityId:entity.id,status:'active',
      definitionId: { in: [...BARDIC_INSPIRATION_IDS] },
    }, orderBy: { createdAt: 'asc' } }) : null;
    if (inspiration) {
      const snapshot = { ...result, peerlessQueued:await mayPeerless(db,request.id,result),cuttingWordsQueued:await mayQueueCuttingWordsTest(db,request.id,result), inspirationPending: true, inspiration: {
        effectId: inspiration.id, sides: Number(inspiration.definitionId!.split('.d')[1]),
      } };
      await db.combatTestRequest.update({ where: { id: request.id }, data: { version: { increment: 1 },
        resolutionFingerprint: fingerprint, result: snapshot as unknown as Prisma.InputJsonValue } });
      await db.combat.update({ where: { id: request.combatId }, data: { version: { increment: 1 } } });
      return { roll: snapshot, replayed: false };
    }
    const marked=await db.combatTestRequest.updateMany({where:{id:request.id,status:'pending',version:request.version},data:{resolutionFingerprint:fingerprint}});
    if(!marked.count)throw new HttpError('O teste mudou.',409,'CONFLICT');
    const deferred=await deferPeerless(db,request.id,result)??await deferCuttingWordsTest(db,request.id,result,actor);
    const final=deferred??await finalizeRequestedTest(db,request.id,result);
    await db.combat.update({ where: { id: request.combatId }, data: { version: { increment: 1 } } });
    return { roll: final, replayed: false };
  }, { timeout: 15000 });
  if (!outcome.replayed) emitCombat(ServerEvents.COMBAT_UPDATED, toCombatDto(await loadCombatById(seed.combatId), 'MASTER'));
  return outcome;
}

/** Um único encerramento anuncia o veredito somente após todas as decisões. */
export async function finalizeRequestedTest(db:Prisma.TransactionClient,requestId:string,roll:DiceRollDto,indomitableDecided=false):Promise<DiceRollDto>{
 const request=await db.combatTestRequest.findUniqueOrThrow({where:{id:requestId},include:{combatant:{include:{character:true}}}});
 const final={...roll,inspirationPending:false,peerlessPending:false,peerlessQueued:false,cuttingWordsPending:false,cuttingWordsQueued:false};
 delete(final as DiceRollDto&{inspiration?:unknown}).inspiration;
 delete final.indomitablePending;
 const ficha = request.combatant.character;
 if (!indomitableDecided && ficha && request.kind === 'save' && !final.autoFail && (!final.isPrivate || final.reservedSaveDecisionInvited) &&
     final.total < request.dc && final.dice.some(dado => dado.sides === 20 && !dado.dropped) &&
     (await import('../characters/indomitable.service.js')).indomitableResource(ficha)) {
   const pendente = { ...final, inspirationPending: true, indomitablePending: true };
   const changed = await db.combatTestRequest.updateMany({
     where: { id: request.id, status: 'pending', version: request.version },
     data: { version: { increment: 1 }, result: pendente as unknown as Prisma.InputJsonValue },
   });
   if (!changed.count) throw new HttpError('O teste mudou.',409,'CONFLICT');
   return pendente;
 }
 const changed=await db.combatTestRequest.updateMany({where:{id:request.id,status:'pending',version:request.version},data:{status:'resolved',version:{increment:1},result:final as unknown as Prisma.InputJsonValue}});if(!changed.count)throw new HttpError('O teste mudou.',409,'CONFLICT');
 if(request.combatant.characterId){
 const receipts=await db.characterOperation.findMany({where:{characterId:request.combatant.characterId,type:{in:['bardic-inspiration-decision','peerless-skill-decision']},result:{path:['roll','id'],equals:final.id}}});
 for(const receipt of receipts)await db.characterOperation.update({where:{id:receipt.id},data:{result:{...(receipt.result as object),roll:final} as unknown as Prisma.InputJsonValue}});
 }
 if(!request.combatant.characterId){const receipts=await db.combatOperation.findMany({where:{combatId:request.combatId,snapshot:{path:['npcInspirationRequestId'],equals:request.id}}});for(const receipt of receipts)await db.combatOperation.update({where:{id:receipt.id},data:{snapshot:{...(receipt.snapshot as object),roll:final} as unknown as Prisma.InputJsonValue}});}
 await appendCombatJournal({combatId:request.combatId,actorName:request.combatant.name,action:'requested-test',private:final.isPrivate,message:`${requestedTestDefinition(request.kind as RequestedTestKind,request.key)?.label??final.label}: ${final.total} vs CD ${request.dc} → ${!final.autoFail&&final.total>=request.dc?'SUCESSO':'FALHA'}.`},db);
 return final;
}

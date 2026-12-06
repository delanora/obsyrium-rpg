import {deferPeerless} from './peerless-skill.js';
import {deferCuttingWordsTest} from './cutting-words-tests.js';
import {finalizeRequestedTest} from './requested-tests.service.js';
import { consumeInspirationForRoll } from '../effects/inspiration-consumption.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import { publishEffects } from '../effects/effects.service.js';
import { emitCombat, loadCombatById, type CombatActor } from './combat.service.js';
import { toCombatDto } from './combat.dto.js';
import { appendCombatJournal } from './combat-journal.js';
import { ServerEvents } from '../../realtime/events.js';
import { rerollIndomitable } from '../characters/indomitable.service.js';
import { savingThrowBonus } from '../shared/saving-throws.js';
import type { AbilityKey } from '../shared/dnd5e.js';
import { hideReservedSave } from '../dice/reserved-save.js';

export const inspirationDecisionSchema = z.object({
  expectedCombatVersion:z.number().int().nonnegative().optional(),
  useInspiration: z.boolean(), expectedTestVersion: z.number().int().nonnegative(),
  expectedVersion: z.number().int().nonnegative(), operationId: z.string().uuid(),
}).strict();
export type InspirationRoll = DiceRollDto & { inspiration: { effectId: string; sides: number } };

/** Decide uma única vez sobre o d20 já persistido; nunca recebe resultado do cliente. */
export async function decideRequestedTestInspiration(actor: CombatActor, combatId: string, requestId: string, input: z.infer<typeof inspirationDecisionSchema>) {
  const unit=await prisma.combatTestRequest.findUnique({where:{id:requestId},include:{combatant:true}});
  if(unit&&!unit.combatant.characterId){if(unit.status==='cancelled')throw new HttpError('Teste cancelado.',409,'CONFLICT');return (await import('./npc-inspiration-test.js')).decideNpcTestInspiration(actor,combatId,requestId,input);}
  const fingerprint = createHash('sha256').update(JSON.stringify({ requestId, combatId, useInspiration: input.useInspiration })).digest('hex');
  const outcome = await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT id FROM combats WHERE id = ${combatId} FOR UPDATE`;
    const request = await db.combatTestRequest.findUnique({ where: { id: requestId }, include: { combat: true, combatant: { include: { character: true } } } });
    const character = request?.combatant.character;
    if (!request || request.combatId !== combatId) throw new HttpError('Teste não encontrado.', 404);
    // A decisão é do beneficiário. Assumir o turno não concede esse consentimento.
    if (!character || character.userId !== actor.userId) throw new HttpError('Somente o dono do personagem decide sobre a Inspiração.', 403, 'FORBIDDEN');
    const key = { characterId_operationId: { characterId: character.id, operationId: input.operationId } };
    const previous = await db.characterOperation.findUnique({ where: key });
    if (previous) {
      if (previous.type !== 'bardic-inspiration-decision' || previous.requestFingerprint !== fingerprint) throw new HttpError('Chave reutilizada.', 409, 'IDEMPOTENCY_KEY_REUSED');
      if(request.status==='cancelled')throw new HttpError('O teste foi cancelado.',409,'CONFLICT');
      return { ...(previous.result as unknown as { roll: DiceRollDto }), replayed: true, characterId: character.id };
    }
    if (request.status !== 'pending' || request.version !== input.expectedTestVersion || request.combat.status !== 'ACTIVE') throw new HttpError('O teste mudou ou foi encerrado.', 409, 'CONFLICT');
    const pending = request.result as unknown as InspirationRoll | null;
    if (!pending?.inspirationPending || (!pending.inspiration && !pending.indomitablePending)) throw new HttpError('Não existe decisão neste teste.', 409, 'CONFLICT');
    if (character.version !== input.expectedVersion) throw new HttpError('A ficha mudou; atualize a decisão.', 409, 'CONFLICT');
    let result: DiceRollDto = { ...pending, id: randomUUID(), inspirationPending: false };
    delete (result as Partial<InspirationRoll>).inspiration;
    if (input.useInspiration && pending.indomitablePending) {
      if (request.kind !== 'save' || pending.isPrivate && !pending.reservedSaveDecisionInvited || pending.total >= request.dc)
        throw new HttpError('Indomável indisponível neste teste.', 409, 'CONFLICT');
      const entity = { kind: 'character' as const, id: character.id };
      const ability = request.key as AbilityKey;
      const mestre = pending.isPrivate ? await db.user.findFirst({ where: { id: pending.actorUserId, role: 'MASTER' } }) : null;
      if (pending.isPrivate && !mestre) throw new HttpError('Rolagem reservada indisponível.',409,'CONFLICT');
      const rolador = mestre ? { userId: mestre.id, role: mestre.role, displayName: mestre.displayName, username: mestre.username } : { ...actor, displayName: actor.username };
      const rerrolado = await rerollIndomitable(db, character, rolador, {
        kind: 'save', entity, ability, dice: [{ sides: 20 }],
        bonus: await savingThrowBonus(entity, ability, db),
        advantage: pending.advantage, disadvantage: pending.disadvantage,
        label: `${pending.label} · Indomável`, private: pending.isPrivate,
      });
      result = { ...rerrolado, clientId: pending.clientId };
    } else if (input.useInspiration && pending.inspiration) {
      Object.assign(result, await consumeInspirationForRoll(db, character.id, input.expectedVersion, pending.inspiration.effectId, result));
    }
    result = pending.indomitablePending
      ? await finalizeRequestedTest(db, request.id, result, true)
      : await deferPeerless(db,request.id,result)??await deferCuttingWordsTest(db,request.id,result,actor)??await finalizeRequestedTest(db,request.id,result);
    await db.combat.update({ where: { id: combatId }, data: { version: { increment: 1 } } });
    const snapshot = { roll: result };
    await db.characterOperation.create({ data: { characterId: character.id, operationId: input.operationId, type: 'bardic-inspiration-decision', requestFingerprint: fingerprint, result: snapshot as unknown as Prisma.InputJsonValue } });
    return { ...snapshot, replayed: false, characterId: character.id };
  });
  if (!outcome.replayed) {
    try {
    await publishEffects([{ kind: 'character', id: outcome.characterId }]);
    emitCombat(ServerEvents.COMBAT_UPDATED, toCombatDto(await loadCombatById(combatId), 'MASTER'));
    const { publishFinalRequestedRoll } = await import('../dice/dice.service.js');
    if(!outcome.roll.inspirationPending&&!outcome.roll.peerlessPending&&!outcome.roll.peerlessQueued&&!outcome.roll.cuttingWordsPending&&!outcome.roll.cuttingWordsQueued)publishFinalRequestedRoll(outcome.roll);
    } catch (error) { console.error('[Inspiração] decisão confirmada; falha na notificação:', error); }
  }
  return { roll: outcome.roll.isPrivate ? hideReservedSave(outcome.roll) : outcome.roll, replayed: outcome.replayed };
}

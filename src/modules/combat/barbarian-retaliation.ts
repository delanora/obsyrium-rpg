import { economyOf } from '../shared/action-economy.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import type { Prisma } from '@prisma/client';
import type { MechanicalEntity } from '../shared/conditions.js';
import { barbarianProfile } from '../shared/barbarian.js';
import { loadCombatById } from './combat.service.js';
import { combatSpatialIndex, evaluateEntityDistance } from './spatial/spatial-distance.service.js';
import { opportunityAttackProfilesOf } from './spatial/opportunity-openers.js';
/** Retaliação não exige hostilidade, visão, Fúria ou estar fora do próprio turno. */
export async function openBarbarianRetaliation(db: Prisma.TransactionClient, characterId: string, source: MechanicalEntity, eventId: string) {
    const participant = await db.combatant.findFirst({ where: { characterId, combat: { status: 'ACTIVE' } } });
    if (!participant)
        return;
    const combat = await loadCombatById(participant.combatId, db);
    const reactor = combat.combatants.find(unit => unit.id === participant.id)!;
    if (!reactor.character)
        return;
    if (!economyOf(reactor.turnEconomy).reactionAvailable || !deriveConditionEffects(reactor.character.mechanicalState).canReact)
        return;
    const profile = barbarianProfile(reactor.character);
    if (!profile.berserker || profile.level < 14)
        return;
    const attacker = combat.combatants.find(unit => source.kind === 'character' ? unit.characterId === source.id : source.kind === 'combatant' ? unit.id === source.id : unit.creatureId === source.id);
    if (!attacker || attacker.id === reactor.id)
        return;
    const distance = evaluateEntityDistance(combatSpatialIndex(combat), { kind: 'combatant', id: reactor.id }, { kind: 'combatant', id: attacker.id });
    if (distance.status === 'known' && distance.distanceFeet > 5)
        return;
    const options = opportunityAttackProfilesOf(reactor).map(profile => ({ id: profile.attackId, attackId: profile.attackId, label: profile.attackName, description: 'Retaliação: um ataque corpo a corpo usando Reação.', reachFeet: profile.reachFeet }));
    if (!options.length)
        return;
    const hidden = attacker.kind !== 'CHARACTER' && attacker.spatialVisibility === 'master-only';
    const existing = await db.reactionOpportunity.findFirst({ where: { combatId: combat.id, kind: 'barbarian-retaliation', resolution: { path: ['damageEventId'], equals: eventId } } });
    if (existing)
        return;
    await db.reactionOpportunity.create({ data: { combatId: combat.id, moverCombatantId: attacker.id, reactorCombatantId: reactor.id, reactorUserId: reactor.ownerUserId, kind: 'barbarian-retaliation', reachFeet: 5, boundaryIndex: 0, orderIndex: combat.turnSequence, options, visibilityStatus: distance.status === 'known' && !hidden ? 'known-visible' : 'unknown', resolution: { damageEventId: eventId } } });
}

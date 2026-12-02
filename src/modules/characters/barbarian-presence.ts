import type { Character, PendingEffectSave, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../../lib/http-error.js';
import { barbarianProfile } from '../shared/barbarian.js';
import { abilityModifier, proficiencyBonus } from '../shared/dnd5e.js';
import { normalizeClassEntries, totalCharacterLevel } from '../shared/classes.js';
import { deriveConditionEffects, type MechanicalEntity } from '../shared/conditions.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { conditionBlockedReason } from '../mechanical/condition-instances.js';
import { loadCombatById } from '../combat/combat-load.js';
import type { CombatSourced, CombatantSourced } from '../combat/combat.dto.js';
import { combatSpatialIndex, evaluateEntityDistance } from '../combat/spatial/spatial-distance.service.js';
import { reactionVisibilityAt } from '../combat/spatial/opportunity-openers.js';
import { parseStoredPosition } from '../combat/spatial/occupied-space.js';
import { effectiveSizeOf } from '../combat/spatial/spatial-size.js';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
export const PRESENCE_ID = 'feature.barbarian.intimidating-presence';
export const PRESENCE_IMMUNITY_ID = 'feature.barbarian.intimidation-immunity';
type Evidence = {
    withinRange: boolean;
    sourceSeesTarget: boolean;
    targetSeesOrHears: boolean;
};
function unitFor(combat: CombatSourced, entity: MechanicalEntity) { return combat.combatants.find(unit => entity.kind === 'character' ? unit.characterId === entity.id : entity.kind === 'combatant' ? unit.id === entity.id : unit.creatureId === entity.id); }
function sees(combat: CombatSourced, viewer: CombatantSourced, subject: CombatantSourced) { const position = parseStoredPosition(subject.spatialPosition); return position ? reactionVisibilityAt(combat, viewer, subject, position, effectiveSizeOf(subject.baseSize ?? 'medium')) : 'unknown'; }
/** CD, alvo e fatos são conferidos no commit; o cliente nunca envia CD ou resultado. */
export async function beginIntimidatingPresence(db: Prisma.TransactionClient, row: Character, targetRef: MechanicalEntity, actor: {
    userId: string;
    role?: string;
}, operationId: string, confirmation: Evidence | undefined, spend: () => Promise<void>) {
    if (!barbarianProfile(row).berserker || barbarianProfile(row).level < 10)
        throw new HttpError('Presença Intimidante exige Berserker de nível 10.', 403, 'FEATURE_NOT_AVAILABLE');
    if (confirmation && actor.role !== 'MASTER')
        throw new HttpError('Somente o Mestre confirma fatos sensoriais desconhecidos.', 403, 'FORBIDDEN');
    const source = await loadEntity({ kind: 'character', id: row.id }, db), target = await loadEntity(targetRef, db);
    if (target.entity.kind === 'character' && target.entity.id === row.id)
        throw new HttpError('Escolha outra criatura para intimidar.', 400, 'FEATURE_TARGET_INVALID');
    const immunity = await db.effectInstance.findFirst({ where: { definitionId: PRESENCE_IMMUNITY_ID, status: 'active', sourceEntityKind: 'character', sourceEntityId: row.id, targetEntityKind: target.entity.kind, targetEntityId: target.entity.id } });
    if (immunity)
        throw new HttpError('Este alvo está imune à sua Presença Intimidante; o Mestre encerra a imunidade após 24 horas.', 409, 'BARBARIAN_FEAR_IMMUNITY');
    if (await db.pendingEffectSave.findFirst({ where: { definitionId: PRESENCE_ID, casterEntityKind: 'character', casterEntityId: row.id, status: 'pending' } }))
        throw new HttpError('Conclua a salvaguarda anterior.', 409, 'SAVE_PENDING');
    let range: 'pass' | 'fail' | 'unknown' = 'unknown', sourceSight: 'known-visible' | 'known-not-visible' | 'unknown' = 'unknown', perception: 'known-visible' | 'known-not-visible' | 'unknown' = 'unknown';
    const sourceEffects = deriveConditionEffects(source.state), targetEffects = deriveConditionEffects(target.state);
    if (sourceEffects.sightChecksAutoFail)
        sourceSight = 'known-not-visible';
    if (targetEffects.sightChecksAutoFail && targetEffects.hearingChecksAutoFail)
        perception = 'known-not-visible';
    if (source.combat?.status === 'ACTIVE') {
        const combat = await loadCombatById(source.combat.id, db), caster = unitFor(combat, source.entity), unit = unitFor(combat, target.entity);
        if (!caster || !unit || targetRef.kind === 'creature')
            throw new HttpError('Escolha uma instância deste combate.', 400, 'FEATURE_TARGET_INVALID');
        if (actor.role !== 'MASTER' && unit.kind !== 'CHARACTER' && unit.spatialVisibility === 'master-only')
            throw new HttpError('Alvo não encontrado.', 404);
        const distance = evaluateEntityDistance(combatSpatialIndex(combat), source.entity, target.entity);
        range = distance.status === 'known' ? (distance.distanceFeet <= 30 ? 'pass' : 'fail') : 'unknown';
        sourceSight = sees(combat, caster, unit);
        const targetSight = sees(combat, unit, caster);
        if (targetSight === 'known-visible')
            perception = 'known-visible';
    }
    if (range === 'fail' || sourceSight === 'known-not-visible' || perception === 'known-not-visible')
        throw new HttpError('Alcance ou sentidos impedem a Presença Intimidante.', 409, 'FEATURE_TARGET_INVALID');
    if ((range === 'unknown' && !confirmation?.withinRange) || (sourceSight === 'unknown' && !confirmation?.sourceSeesTarget) || (perception === 'unknown' && !confirmation?.targetSeesOrHears))
        throw new HttpError('O Mestre precisa confirmar alcance e percepção que a cena não conhece.', 409, 'FEATURE_SENSORY_CONFIRMATION_REQUIRED');
    await spend();
    if (conditionBlockedReason(target.state, 'frightened'))
        return { immune: true };
    const dc = 8 + proficiencyBonus(totalCharacterLevel(normalizeClassEntries(row.classes))) + abilityModifier(row.charisma);
    const pending = await db.pendingEffectSave.create({ data: { definitionId: PRESENCE_ID, casterEntityKind: 'character', casterEntityId: row.id, targetEntityKind: target.entity.kind, targetEntityId: target.entity.id, ability: 'wisdom', dc, casterLabel: row.name, operationId: 'intimidate:' + operationId, fingerprint: operationId, createdBy: actor.userId, visibility: target.entity.kind === 'character' ? 'public' : actor.role === 'MASTER' ? 'private' : 'public', resolutionSnapshot: { barbarianFear: { combatId: source.combat?.id ?? null, sourceEndsRemaining: 2, lastEndSequence: -1, lastExtendedSequence: source.combat?.turnSequence ?? 0 } } } });
    return { pendingSaveId: pending.id };
}
/** O sucesso recebe imunidade por fonte; sua passagem de 24 h é confirmada pelo Mestre. */
export async function presenceSaveSucceeded(db: Prisma.TransactionClient, row: PendingEffectSave) {
    await db.effectInstance.create({ data: { id: randomUUID(), definitionId: PRESENCE_IMMUNITY_ID, label: 'Imunidade à Presença Intimidante', sourceType: 'feature', sourceId: row.id, sourceEntityKind: row.casterEntityKind, sourceEntityId: row.casterEntityId, targetEntityKind: row.targetEntityKind, targetEntityId: row.targetEntityId, visibility: row.visibility, createdBy: row.createdBy, conditions: [], modifiers: [] } });
}
export async function extendPresence(db: Prisma.TransactionClient, row: Character, pendingId: string, sequence: number, spend: () => Promise<void>) {
    const pending = await db.pendingEffectSave.findUnique({ where: { id: pendingId } });
    if (!pending || pending.definitionId !== PRESENCE_ID || pending.casterEntityId !== row.id || !pending.effectId || pending.result !== 'failure')
        throw new HttpError('Presença Intimidante não está ativa.', 409, 'FEATURE_NOT_ACTIVE');
    const effect = await db.effectInstance.findUnique({ where: { id: pending.effectId } });
    if (effect?.status !== 'active')
        throw new HttpError('O medo já terminou.', 409, 'FEATURE_NOT_ACTIVE');
    const snapshot = pending.resolutionSnapshot as any, fear = snapshot?.barbarianFear;
    if (!fear || fear.lastExtendedSequence === sequence)
        throw new HttpError('A duração já foi mantida neste turno.', 409, 'FEATURE_ALREADY_EXTENDED');
    await spend();
    fear.sourceEndsRemaining = 2;
    fear.lastExtendedSequence = sequence;
    await db.pendingEffectSave.update({ where: { id: pendingId }, data: { resolutionSnapshot: snapshot } });
}
/** Fonte e alvo processam limites diferentes no mesmo hook de fim de turno. */
export async function presenceTurnEnd(db: Prisma.TransactionClient, combat: CombatSourced, outgoing: CombatantSourced) {
    const entity = outgoing.characterId ? { kind: 'character', id: outgoing.characterId } : { kind: 'combatant', id: outgoing.id };
    const rows = await db.pendingEffectSave.findMany({ where: { definitionId: PRESENCE_ID, status: { in: ['pending', 'resolved'] }, OR: [{ casterEntityKind: entity.kind, casterEntityId: entity.id }, { targetEntityKind: entity.kind, targetEntityId: entity.id }] } });
    for (const pending of rows) {
        const snapshot = pending.resolutionSnapshot as any, fear = snapshot?.barbarianFear;
        if (!fear || fear.combatId !== combat.id)
            continue;
        let end = false;
        if (pending.casterEntityKind === entity.kind && pending.casterEntityId === entity.id && fear.lastEndSequence !== (combat.turnSequence ?? 0)) {
            fear.lastEndSequence = combat.turnSequence ?? 0;
            fear.sourceEndsRemaining--;
            end = fear.sourceEndsRemaining <= 0;
            await db.pendingEffectSave.update({ where: { id: pending.id }, data: { resolutionSnapshot: snapshot } });
        }
        if (pending.targetEntityKind === entity.kind && pending.targetEntityId === entity.id) {
            const source = unitFor(combat, { kind: pending.casterEntityKind as MechanicalEntity['kind'], id: pending.casterEntityId });
            if (!source)
                end = true;
            else {
                const distance = evaluateEntityDistance(combatSpatialIndex(combat), { kind: 'combatant', id: source.id }, { kind: 'combatant', id: outgoing.id });
                if (distance.status === 'known' && distance.distanceFeet > 60 || sees(combat, outgoing, source) === 'known-not-visible')
                    end = true;
            }
        }
        if (end) {
            if (pending.effectId)
                await endEffectInstances({ id: pending.effectId }, 'manual', db);
            await db.pendingEffectSave.updateMany({ where: { id: pending.id, status: 'pending' }, data: { status: 'cancelled', resolvedAt: new Date() } });
        }
    }
}

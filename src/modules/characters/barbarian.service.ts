import { characterClassAdjustments } from './characters.dto.js';
import { barbarianAuraSignature } from '../combat/barbarian-auras.js';
import { applyConditionInstances } from '../mechanical/condition-instances.js';
import { saveMechanicalState } from '../effects/effect-conditions.js';
import { effectiveSizeOf } from '../combat/spatial/spatial-size.js';
import { getSpell } from '../shared/spells/index.js';
import { resolveSpellComponents, assertSpellComponents } from '../spells/execution/spell-components.service.js';
import { beginIntimidatingPresence, extendPresence, PRESENCE_ID, PRESENCE_IMMUNITY_ID } from './barbarian-presence.js';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import { publishPendingEffectSaves } from '../effects/pending-effect-saves.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { Prisma, Character } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { barbarianProfile, barbarianStateOf, rageEndsAtTurnEnd } from '../shared/barbarian.js';
import { normalizeClassState } from '../shared/classes.js';
import { deriveConditionEffects, mechanicalStateOf, entitySchema } from '../shared/conditions.js';
import { economyOf, spendEconomy } from '../shared/action-economy.js';
import { deathStateOf, HP_ZERO_SOURCE } from '../shared/death.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { castingTurnContext } from '../spells/execution/spell-casting-economy.js';
import { endEffectsForConcentration } from '../effects/effects.service.js';
import { assertNoPendingWeapon } from '../combat/weapon-inspiration.js';
import { publishCharacter, refreshCombatForEffects, loadCombatById } from '../combat/combat.service.js';
import { toSheetDto } from './characters.service.js';
const actions = ['rage', 'end-rage', 'reckless', 'eagle-dash', 'expire-rage', 'ritual-start', 'ritual-complete', 'ritual-end', 'intimidate', 'extend-fear', 'expire-fear', 'expire-immunity', 'danger-sense', 'wolf-knockdown', 'eagle-flight-start', 'eagle-flight-land', 'totem-adjudicate','ritual-expire'] as const;
export const barbarianFeatureSchema = z.object({
    expectedVersion: z.number().int().nonnegative(), operationId: z.string().uuid(), action: z.enum(actions),
    target: entitySchema.optional(), relatedId: z.string().min(1).max(150).optional(),
    aura: z.enum(['wolf', 'bear']).optional(), applies: z.boolean().optional(),
    visible: z.boolean().optional(),
    confirmation: z.object({ withinRange: z.boolean(), sourceSeesTarget: z.boolean(), targetSeesOrHears: z.boolean() }).strict().optional(),
    frenzy: z.boolean().optional(), spellId: z.enum(['speak-with-animals', 'beast-sense', 'commune-with-nature']).optional(),
}).strict();
type Actor = {
    userId: string;
    username: string;
    role?: 'MASTER' | 'PLAYER';
};
/** Final único da Fúria: Frenesi paga Exaustão exatamente uma vez, mesmo com a regra desligada. */
export function finishBarbarianRage(character: {
    classState: unknown;
    mechanicalState: unknown;
}) {
    const state = mechanicalStateOf(character.mechanicalState), classState = normalizeClassState(character.classState);
    const barbarian = barbarianStateOf(state.barbarian);
    if (!classState.active.includes('rage') && !barbarian.rage)
        return { state, classState, changed: false };
    if (barbarian.rage?.frenzy)
        state.exhaustionLevel = Math.min(6, state.exhaustionLevel + 1);
    barbarian.rage = null;
    state.barbarian = barbarian;
    classState.active = classState.active.filter(id => id !== 'rage');
    return { state, classState, changed: true };
}
/** Hook do MESMO avanço de turnos; nenhum temporizador em tempo real. */
export async function barbarianTurnBoundary(db: Prisma.TransactionClient, characterId: string, phase: 'start' | 'end', combatId: string) {
    const row = await db.character.findUniqueOrThrow({ where: { id: characterId } }), profile = barbarianProfile(row);
    if (!profile.level)
        return false;
    const state = mechanicalStateOf(row.mechanicalState), barbarian = barbarianStateOf(state.barbarian);
    let changed = false, classes = normalizeClassState(row.classState);
    if (phase === 'start' && barbarian.wolfHits.length) {
        barbarian.wolfHits = [];
        changed = true;
    }
    if (phase === 'start' && barbarian.reckless?.combatId === combatId) {
        barbarian.reckless = null;
        classes.active = classes.active.filter(id => id !== 'reckless-attack');
        changed = true;
    }
    if (phase === 'start' && barbarian.rage && !barbarian.rage.combatId) {
        barbarian.rage.combatId = combatId;
        changed = true;
    }
    if(phase==='end'&&barbarian.ongoingRituals.length){
        const sequence=(await db.combat.findUniqueOrThrow({where:{id:combatId},select:{turnSequence:true}})).turnSequence;
        for(const ritual of barbarian.ongoingRituals)if(ritual.lastEndSequence!==sequence){ritual.lastEndSequence=sequence;ritual.remainingTurns--;changed=true;}
        barbarian.ongoingRituals=barbarian.ongoingRituals.filter(ritual=>ritual.remainingTurns>0);
    }
    if (barbarian.rage?.combatId === combatId) {
        if (phase === 'end') {
            const sequence = (await db.combat.findUniqueOrThrow({ where: { id: combatId }, select: { turnSequence: true } })).turnSequence;
            if (barbarian.rage.lastEndSequence === sequence)
                return false;
            barbarian.rage.lastEndSequence = sequence;
            if (rageEndsAtTurnEnd(profile.level, barbarian)) {
                const end = finishBarbarianRage({ ...row, mechanicalState: { ...state, barbarian } });
                await db.character.update({ where: { id: row.id }, data: { mechanicalState: end.state as unknown as Prisma.InputJsonValue, classState: end.classState as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
                await checkBarbarianFatalExhaustion(db, row.id);
                return true;
            }
            barbarian.rage.turnsRemaining--;
            barbarian.rage.attacked = false;
            barbarian.rage.damaged = false;
            changed = true;
        }
    }
    if (changed) {
        state.barbarian = barbarian;
        await db.character.update({ where: { id: row.id }, data: { mechanicalState: state as unknown as Prisma.InputJsonValue, classState: classes as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
    }
    return changed;
}
/** Uso autoritativo, atômico e idempotente. Operações de tempo/ritual são exclusivas do Mestre. */
export async function useBarbarianFeature(actor: Actor, input: z.infer<typeof barbarianFeatureSchema>, targetId?: string) {
    if (targetId && actor.role !== 'MASTER')
        throw new HttpError('Somente o Mestre administra outro personagem.', 403, 'FORBIDDEN');
    const seed = await prisma.character.findFirst({ where: targetId ? { id: targetId } : { userId: actor.userId } });
    if (!seed)
        throw new HttpError('Personagem não encontrado.', 404);
    const fingerprint = JSON.stringify({ action: input.action, frenzy: input.frenzy ?? false, spellId: input.spellId ?? null, target: seed.id, actor: actor.userId, targetEntity: input.target ?? null, relatedId: input.relatedId ?? null, confirmation: input.confirmation ?? null, visible: input.visible ?? null, aura: input.aura ?? null, applies: input.applies ?? null });
    const key = { characterId_operationId: { characterId: seed.id, operationId: input.operationId } };
    const replay = (previous: {
        type: string;
        requestFingerprint: string;
        result: unknown;
    }) => {
        if (previous.type !== 'barbarian.feature' || previous.requestFingerprint !== fingerprint)
            throw new HttpError('Chave reutilizada em outra operação.', 409, 'IDEMPOTENCY_KEY_REUSED');
        return { ...previous.result as object, replayed: true };
    };
    const existing = await prisma.characterOperation.findUnique({ where: key });
    if (existing)
        return { ...replay(existing), character: await toSheetDto(await dbCharacter(seed.id), actor.username) };
    try {
        const outcome = await prisma.$transaction(async (db) => {
            const previous = await db.characterOperation.findUnique({ where: key });
            if (previous)
                return replay(previous);
            const row = await db.character.findUniqueOrThrow({ where: { id: seed.id } });
            if (row.version !== input.expectedVersion)
                throw new HttpError('A ficha mudou; atualize antes de usar o recurso.', 409, 'CONFLICT');
            const profile = barbarianProfile(row);
            if (!profile.level || !row.creationFinalized)
                throw new HttpError('Este recurso exige um Bárbaro com a criação finalizada.', 403, 'FEATURE_NOT_AVAILABLE');
            let state = mechanicalStateOf(row.mechanicalState), classes = normalizeClassState(row.classState);
            const barbarian = barbarianStateOf(state.barbarian);
            let extraResult: Record<string, unknown> = {};
            const administrative = ['expire-rage', 'ritual-complete', 'expire-fear', 'expire-immunity', 'danger-sense', 'eagle-flight-land', 'totem-adjudicate', 'ritual-expire'].includes(input.action);
            if (administrative && actor.role !== 'MASTER')
                throw new HttpError('O Mestre confirma tempo e conclusão do ritual.', 403, 'FORBIDDEN');
            const loaded = await loadEntity({ kind: 'character', id: row.id }, db);
            const activeCombat = loaded.combat?.status === 'ACTIVE' ? loaded.combat : null;
            let turn: Awaited<ReturnType<typeof castingTurnContext>> = null;
            if (activeCombat) {
                await assertNoPendingWeapon(db, activeCombat.id);
                const locked = await db.combat.updateMany({ where: { id: activeCombat.id, version: activeCombat.version, status: 'ACTIVE' }, data: { version: { increment: 1 } } });
                if (locked.count !== 1)
                    throw new HttpError('O combate mudou.', 409, 'CONFLICT');
                turn = await castingTurnContext(db, loaded);
            }
            const spend = async (kind: 'bonus-action' | 'action') => {
                if (!activeCombat)
                    return;
                if (!turn?.isCasterTurn)
                    throw new HttpError('Aguarde seu turno.', 409, 'FEATURE_OUT_OF_TURN');
                const unit = await db.combatant.findUniqueOrThrow({ where: { id: turn.combatantId } }), economy = economyOf(unit.turnEconomy);
                spendEconomy(economy, kind);
                await db.combatant.update({ where: { id: unit.id }, data: { turnEconomy: economy as unknown as Prisma.InputJsonValue, mechanicalVersion: { increment: 1 } } });
            };
            if (!administrative && input.action !== 'ritual-end' && (row.hpCurrent <= 0 || deathStateOf(row.deathState).dead || deriveConditionEffects(state).incapacitated))
                throw new HttpError('O personagem não pode agir.', 409, 'FEATURE_INCAPACITATED');
            const surprised = !!state.surprise && state.surprise.combatId === activeCombat?.id && state.surprise.surprised && !state.surprise.firstTurnEnded && !state.surprise.feralEscape;
            if (surprised && !administrative && !(input.action === 'rage' && profile.level >= 7))
                throw new HttpError('Surpreendido: aguarde o fim do primeiro turno ou entre em Fúria com Instinto Selvagem.', 409, 'SURPRISED');
            if (input.action === 'rage') {
                if (profile.rage)
                    throw new HttpError('A Fúria já está ativa.', 409, 'FEATURE_ALREADY_ACTIVE');
                if (input.frenzy && (!profile.berserker || profile.level < 3))
                    throw new HttpError('Frenesi exige Caminho do Berserker no nível 3.', 403, 'FEATURE_NOT_AVAILABLE');
                const resource=characterClassAdjustments(row).resources.find(resource=>resource.id==='rage');
                const maximum=resource?.unlimited?Infinity:resource?.max??0;
                if ((classes.used.rage ?? 0) >= maximum)
                    throw new HttpError('Sem usos de Fúria; recupere no Descanso Longo.', 409, 'INSUFFICIENT_RESOURCE');
                if (surprised && state.surprise) {
                    if (!turn?.isCasterTurn)
                        throw new HttpError('Instinto Selvagem exige entrar em Fúria no seu primeiro turno.', 409, 'FEATURE_OUT_OF_TURN');
                    const unit = await db.combatant.findUniqueOrThrow({ where: { id: turn.combatantId } });
                    const economy = economyOf(unit.turnEconomy);
                    if (economy.actionsUsed || economy.bonusActionUsed || economy.movementUsed)
                        throw new HttpError('Entre em Fúria antes de fazer qualquer outra coisa.', 409, 'FEATURE_TOO_LATE');
                    state.surprise.feralEscape = true;
                }
                await spend('bonus-action');
                if (Number.isFinite(maximum))
                    classes.used.rage = (classes.used.rage ?? 0) + 1;
                classes.active.push('rage');
                barbarian.rage = { combatId: activeCombat?.id ?? null, startSequence: activeCombat?.turnSequence ?? 0, turnsRemaining: 10, lastEndSequence: -1, frenzy: input.frenzy ?? false, attacked: false, damaged: false, strengthBenefits: !profile.heavy, suppressCharmFear: profile.berserker && profile.level >= 6 };
                if (state.concentration) {
                    await endEffectsForConcentration(state.concentration, db, { entity: loaded.entity, state });
                    state.concentration = null;
                    state.pendingConcentrationSaves = [];
                }
                barbarian.ritual = null;
            }
            else if (input.action === 'end-rage' || input.action === 'expire-rage') {
                if (!profile.rage)
                    throw new HttpError('A Fúria não está ativa.', 409, 'FEATURE_NOT_ACTIVE');
                if (input.action === 'end-rage')
                    await spend('bonus-action');
                const ended = finishBarbarianRage(row);
                state = ended.state;
                classes = ended.classState;
                barbarian.rage = null;
            }
            else if (input.action === 'reckless') {
                if (profile.level < 2 || !activeCombat || !turn?.isCasterTurn)
                    throw new HttpError('Ataque Descuidado exige seu turno e nível 2.', 409, 'FEATURE_TURN_REQUIRED');
                const unit = await db.combatant.findUniqueOrThrow({ where: { id: turn.combatantId } }), economy = economyOf(unit.turnEconomy);
                if (economy.attacksAttempted || economy.attackAction?.attacksMade || barbarian.reckless)
                    throw new HttpError('Declare Ataque Descuidado antes do primeiro ataque do turno.', 409, 'FEATURE_TOO_LATE');
                barbarian.reckless = { combatId: activeCombat.id, turnSequence: activeCombat.turnSequence };
                classes.active = [...new Set([...classes.active, 'reckless-attack'])];
            }
            else if (input.action === 'eagle-dash') {
                if (!profile.rage || profile.spirit !== 'eagle' || profile.heavy || !turn?.isCasterTurn)
                    throw new HttpError('Disparada da Águia exige Fúria, totem e seu turno, sem armadura pesada.', 409, 'FEATURE_NOT_AVAILABLE');
                await spend('bonus-action');
                const unit = await db.combatant.findUniqueOrThrow({ where: { id: turn.combatantId } }), economy = economyOf(unit.turnEconomy);
                economy.movementDashCount++;
                economy.movementBudget += row.speed;
                await db.combatant.update({ where: { id: unit.id }, data: { turnEconomy: economy as unknown as Prisma.InputJsonValue } });
            }
            else if (input.action === 'totem-adjudicate') {
                if (!activeCombat || !input.target || !input.aura || input.applies === undefined)
                    throw new HttpError('Escolha aura e alvo deste combate.', 400, 'VALIDATION_ERROR');
                if (input.aura === 'wolf' && profile.spirit !== 'wolf' || input.aura === 'bear' && profile.attunement !== 'bear')
                    throw new HttpError('Este totem não pertence ao personagem.', 409, 'FEATURE_NOT_AVAILABLE');
                const combat = await loadCombatById(activeCombat.id, db), source = combat.combatants.find(unit => unit.characterId === row.id)!;
                const target = combat.combatants.find(unit => input.target!.kind === 'character' ? unit.characterId === input.target!.id : input.target!.kind === 'combatant' ? unit.id === input.target!.id : unit.creatureId === input.target!.id);
                if (!target)
                    throw new HttpError('Alvo não encontrado.', 404);
                barbarian.auraConfirmations = [...barbarian.auraConfirmations.filter(value => value.combatId === combat.id && value.turnSequence === (combat.turnSequence ?? 0) && !(value.targetId === target.id && value.aura === input.aura)), { combatId: combat.id, turnSequence: combat.turnSequence ?? 0, targetId: target.id, aura: input.aura, applies: input.applies, signature: barbarianAuraSignature(combat, source, target) }].slice(-40);
            }
            else if (input.action === 'eagle-flight-start') {
                if (!profile.rage || profile.attunement !== 'eagle' || !activeCombat || !turn?.isCasterTurn)
                    throw new HttpError('O voo da Águia exige Sintonia, Fúria e seu turno.', 409, 'FEATURE_NOT_AVAILABLE');
                if (!deriveConditionEffects(state).canAct || deriveConditionEffects(state).speedZero)
                    throw new HttpError('O personagem não pode se deslocar.', 409, 'FEATURE_MOVEMENT_BLOCKED');
                barbarian.flight = { combatId: activeCombat.id, turnSequence: activeCombat.turnSequence, awaitingLanding: true };
            }
            else if (input.action === 'eagle-flight-land') {
                if (!barbarian.flight?.awaitingLanding)
                    throw new HttpError('Nenhum voo aguarda resolução.', 409, 'FEATURE_NOT_ACTIVE');
                barbarian.flight = null;
                state.log = [...state.log, { id: randomUUID(), message: 'Mestre confirmou pouso, apoio ou resolução da queda do voo da Águia.', actorName: actor.username, at: new Date().toISOString() }].slice(-100);
            }
            else if (input.action === 'wolf-knockdown') {
                if (!activeCombat || !turn?.isCasterTurn || !profile.rage || profile.attunement !== 'wolf' || !input.relatedId)
                    throw new HttpError('Derrubar do Lobo exige Sintonia, Fúria e um acerto no próprio turno.', 409, 'FEATURE_NOT_AVAILABLE');
                if (!barbarian.wolfHits.some(hit => hit.combatId === activeCombat.id && hit.turnSequence === activeCombat.turnSequence && hit.targetId === input.relatedId))
                    throw new HttpError('Não existe acerto corpo a corpo contra esse alvo neste turno.', 409, 'FEATURE_HIT_REQUIRED');
                const victim = (await loadCombatById(activeCombat.id, db)).combatants.find(unit => unit.id === input.relatedId);
                if(!victim||actor.role!=='MASTER'&&victim.kind!=='CHARACTER'&&victim.spatialVisibility==='master-only')throw new HttpError('Alvo não encontrado.',404);
                if (['huge', 'gargantuan'].includes(effectiveSizeOf(victim.baseSize ?? 'medium')))
                    throw new HttpError('O Lobo só derruba alvos Grandes ou menores.', 409, 'FEATURE_TARGET_SIZE');
                const target = await loadEntity(victim.characterId ? { kind: 'character', id: victim.characterId } : { kind: 'combatant', id: victim.id }, db);
                if (target.entity.kind === 'character' && target.entity.id === row.id)
                    throw new HttpError('Escolha outro alvo.', 400, 'FEATURE_TARGET_INVALID');
                await spend('bonus-action');
                applyConditionInstances(target.state, ['prone'], { sourceType: 'feature', sourceId: 'barbarian:wolf:' + row.id, sourceLabel: 'Sintonia Totêmica do Lobo', sourceEntity: { kind: 'character', id: row.id } }, actor.userId);
                await saveMechanicalState(target, target.state, db);
                extraResult = { affectedEntity: target.entity };
            }
            else if (input.action === 'danger-sense') {
                if (profile.level < 2 || !input.relatedId || input.visible === undefined)
                    throw new HttpError('Informe uma salvaguarda e se o efeito pode ser visto.', 400, 'VALIDATION_ERROR');
                const pending = await db.pendingEffectSave.findFirst({ where: { id: input.relatedId, targetEntityKind: 'character', targetEntityId: row.id, ability: 'dexterity', status: 'pending' } });
                if (!pending)
                    throw new HttpError('Salvaguarda de Destreza pendente não encontrada.', 409, 'CONFLICT');
                const snapshot = pending.resolutionSnapshot && typeof pending.resolutionSnapshot === 'object' && !Array.isArray(pending.resolutionSnapshot) ? pending.resolutionSnapshot : {};
                const changed = await db.pendingEffectSave.updateMany({ where: { id: pending.id, status: 'pending' }, data: { resolutionSnapshot: { ...snapshot, dangerSenseVisible: input.visible, dangerSenseConfirmedBy: actor.userId } } });
                if (!changed.count)
                    throw new HttpError('A salvaguarda já foi resolvida.', 409, 'CONFLICT');
            }
            else if (input.action === 'intimidate') {
                if (!input.target)
                    throw new HttpError('Escolha o alvo.', 400, 'FEATURE_TARGET_REQUIRED');
                extraResult = await beginIntimidatingPresence(db, row, input.target, actor, input.operationId, input.confirmation, () => spend('action'));
            }
            else if (input.action === 'extend-fear') {
                if (!input.relatedId)
                    throw new HttpError('Escolha a Presença Intimidante ativa.', 400, 'FEATURE_TARGET_REQUIRED');
                await extendPresence(db, row, input.relatedId, activeCombat?.turnSequence ?? -1, () => spend('action'));
            }
            else if (input.action === 'expire-immunity') {
                if (!input.relatedId)
                    throw new HttpError('Escolha a imunidade cuja duração passou.', 400, 'FEATURE_TARGET_REQUIRED');
                const effect = await db.effectInstance.findFirst({ where: { id: input.relatedId, definitionId: PRESENCE_IMMUNITY_ID, sourceEntityKind: 'character', sourceEntityId: row.id, status: 'active' } });
                if (!effect)
                    throw new HttpError('Imunidade não encontrada.', 404);
                await endEffectInstances({ id: effect.id }, 'manual', db);
            }
            else if (input.action === 'expire-fear') {
                if (!input.relatedId)
                    throw new HttpError('Escolha o efeito cuja duração passou.', 400, 'FEATURE_TARGET_REQUIRED');
                const pending = await db.pendingEffectSave.findFirst({ where: { id: input.relatedId, definitionId: PRESENCE_ID, casterEntityKind: 'character', casterEntityId: row.id } });
                if (!pending)
                    throw new HttpError('Presença Intimidante não encontrada.', 404);
                if (pending.effectId)
                    await endEffectInstances({ id: pending.effectId }, 'manual', db);
                await db.pendingEffectSave.updateMany({ where: { id: pending.id, status: 'pending' }, data: { status: 'cancelled', resolvedAt: new Date() } });
            }
            else if (input.action === 'ritual-start') {
                if (!profile.totem || profile.level < 3 || !input.spellId || profile.rage || activeCombat)
                    throw new HttpError('Inicie este ritual em exploração, sem Fúria e com o caminho totêmico.', 409, 'FEATURE_NOT_AVAILABLE');
                if(barbarian.ritual){const expected=(barbarian.ritual.status==='casting'?'barbarian:ritual:':'barbarian:beast-sense:')+barbarian.ritual.id;if(state.concentration?.sourceId!==expected)barbarian.ritual=null;}
                if (barbarian.ritual)
                    throw new HttpError('Encerre o ritual anterior.', 409, 'FEATURE_ALREADY_ACTIVE');
                if (input.spellId === 'commune-with-nature' && (profile.level < 10 || (classes.used['spirit-walker'] ?? 0) > 0))
                    throw new HttpError('Comunhão com a Natureza requer nível 10 e um uso disponível.', 409, 'INSUFFICIENT_RESOURCE');
                const spell = getSpell(input.spellId);
                if (!spell)
                    throw new HttpError('Ritual não encontrado no catálogo.', 409, 'SPELL_NOT_FOUND');
                assertSpellComponents(await resolveSpellComponents({ db, spell, source: { kind: 'subclass', id: 'totem-warrior', label: 'Ritual totêmico', ability: null }, entity: loaded.entity }));
                if (state.concentration)
                    await endEffectsForConcentration(state.concentration, db, { entity: loaded.entity, state });
                barbarian.ritual = { spellId: input.spellId, status: 'casting', id: randomUUID() };
                state.concentration = { id: randomUUID(), label: 'Ritual totêmico', sourceType: 'feature', sourceId: 'barbarian:ritual:' + barbarian.ritual.id, visibility: 'public', startedAt: new Date().toISOString(), startedBy: actor.userId };
                state.pendingConcentrationSaves = [];
            }
            else if (input.action === 'ritual-complete') {
                if (!profile.totem || profile.level < 3 || !barbarian.ritual || barbarian.ritual.status !== 'casting' || profile.rage || barbarian.ritual.spellId === 'commune-with-nature' && profile.level < 10)
                    throw new HttpError('Não existe ritual aguardando conclusão.', 409, 'FEATURE_NOT_ACTIVE');
                if (barbarian.ritual.spellId === 'commune-with-nature') {
                    if ((classes.used['spirit-walker'] ?? 0) > 0)
                        throw new HttpError('Uso já consumido.', 409, 'INSUFFICIENT_RESOURCE');
                    classes.used['spirit-walker'] = 1;
                }
                if (state.concentration?.sourceId !== 'barbarian:ritual:' + barbarian.ritual.id)
                    throw new HttpError('A concentração no ritual foi interrompida; reinicie a conjuração.', 409, 'CONCENTRATION_CHANGED');
                barbarian.ritual.status = 'active';
                if (barbarian.ritual.spellId === 'beast-sense') {
                    state.concentration = { ...state.concentration, label: 'Sentido Bestial', sourceId: 'barbarian:beast-sense:' + barbarian.ritual.id };
                }
                else {
                    state.concentration = null;
                    state.pendingConcentrationSaves = [];
                    if(barbarian.ritual.spellId==='speak-with-animals')barbarian.ongoingRituals=[{id:barbarian.ritual.id,spellId:'speak-with-animals',remainingTurns:100,lastEndSequence:-1}];
                    barbarian.ritual=null;
                }
            }
            else if(input.action==='ritual-expire'){
                if(!input.relatedId||!barbarian.ongoingRituals.some(ritual=>ritual.id===input.relatedId))throw new HttpError('Efeito ritual não encontrado.',404);
                barbarian.ongoingRituals=barbarian.ongoingRituals.filter(ritual=>ritual.id!==input.relatedId);
            }
            else if (input.action === 'ritual-end') {
                if (state.concentration?.sourceType === 'feature' && state.concentration.sourceId?.startsWith('barbarian:')) {
                    state.concentration = null;
                    state.pendingConcentrationSaves = [];
                }
                barbarian.ritual = null;
            }
            state.barbarian = barbarian;
            const written = await db.character.updateMany({ where: { id: row.id, version: input.expectedVersion }, data: { classState: classes as unknown as Prisma.InputJsonValue, mechanicalState: state as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
            if (written.count !== 1)
                throw new HttpError('A ficha mudou; nenhuma ação foi aplicada.', 409, 'CONFLICT');
            if (state.exhaustionLevel > mechanicalStateOf(row.mechanicalState).exhaustionLevel)
                await checkBarbarianFatalExhaustion(db, row.id);
            const result = { characterId: row.id, action: input.action, ...extraResult, replayed: false };
            await db.characterOperation.create({ data: { characterId: row.id, operationId: input.operationId, type: 'barbarian.feature', requestFingerprint: fingerprint, result } });
            return result;
        });
        await publishCharacter(seed.id);
        await refreshCombatForEffects();
        if (['intimidate', 'danger-sense', 'eagle-flight-land', 'totem-adjudicate', 'ritual-expire'].includes(input.action))
            await publishPendingEffectSaves([{ kind: 'character', id: seed.id }, ...(input.target ? [input.target] : [])]);
        if ('affectedEntity' in outcome && outcome.affectedEntity) {
            const target = outcome.affectedEntity as {
                kind: string;
                id: string;
            };
            if (target.kind === 'character')
                await publishCharacter(target.id);
        }
        const fresh = await dbCharacter(seed.id);
        return { ...outcome, character: await toSheetDto(fresh, actor.username) };
    }
    catch (error) {
        const previous = await prisma.characterOperation.findUnique({ where: key });
        if (previous)
            return { ...replay(previous), character: await toSheetDto(await dbCharacter(seed.id), actor.username) };
        throw error;
    }
}
const dbCharacter = (id: string) => prisma.character.findUniqueOrThrow({ where: { id } });
/** A mesma fronteira de dano registra a manutenção, inclusive dano absorvido por PV temporários. */
export async function noteBarbarianDamage(db: Prisma.TransactionClient, characterId: string, damage: number) {
    if (damage <= 0)
        return;
    const row = await db.character.findUniqueOrThrow({ where: { id: characterId } });
    const state = mechanicalStateOf(row.mechanicalState);
    if (!state.barbarian?.rage)
        return;
    state.barbarian.rage.damaged = true;
    await db.character.update({ where: { id: row.id }, data: { mechanicalState: state as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
}
/** Uma tentativa de ataque contra criatura hostil mantém Fúria mesmo se errar. */
export async function noteBarbarianAttack(db: Prisma.TransactionClient, characterId: string) {
    const row = await db.character.findUniqueOrThrow({ where: { id: characterId } }), state = mechanicalStateOf(row.mechanicalState);
    if (!state.barbarian?.rage)
        return;
    state.barbarian.rage.attacked = true;
    await db.character.update({ where: { id: row.id }, data: { mechanicalState: state as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
}
/** Descanso não devolve o uso de Fúria no curto; encerra execução e renova só a CD escalonada. */
export function barbarianRestMechanical(character: {
    classState: unknown;
    mechanicalState: unknown;
}) {
    const ended = finishBarbarianRage(character), state = ended.state;
    if (!state.barbarian)
        return state;
    state.barbarian.relentlessUses = 0;
    state.barbarian.reckless = null;
    state.barbarian.ritual = null;
    state.barbarian.ongoingRituals=[];
    if (state.concentration?.sourceType === 'feature' && state.concentration.sourceId?.startsWith('barbarian:')) {
        state.concentration = null;
        state.pendingConcentrationSaves = [];
    }
    return state;
}
/** Read model de classe; a interface não recalcula posse, nível, CD ou economia. */
export async function barbarianOptions(actor: Actor, targetId?: string) {
    if (targetId && actor.role !== 'MASTER')
        throw new HttpError('Somente o Mestre consulta outro personagem.', 403, 'FORBIDDEN');
    const row = await prisma.character.findFirst({ where: targetId ? { id: targetId } : { userId: actor.userId } });
    if (!row)
        throw new HttpError('Personagem não encontrado.', 404);
    const p = barbarianProfile(row), entity = await loadEntity({ kind: 'character', id: row.id }), turn = await castingTurnContext(prisma, entity);
    const unit = turn ? await prisma.combatant.findUnique({ where: { id: turn.combatantId } }) : null, economy = unit ? economyOf(unit.turnEconomy) : null;
    const rageResource=characterClassAdjustments(row).resources.find(resource=>resource.id==='rage');
    const reason = row.hpCurrent <= 0 || deriveConditionEffects(entity.state).incapacitated ? 'O personagem não pode agir.' : turn && !turn.isCasterTurn ? 'Aguarde seu turno.' : economy?.bonusActionUsed ? 'Ação Bônus já utilizada.' : !p.rage&&!rageResource?.unlimited&&(rageResource?.remaining??0)<=0?'Sem usos de Fúria; recupere no Descanso Longo.':null;
    const presences = await prisma.pendingEffectSave.findMany({ where: { definitionId: PRESENCE_ID, casterEntityKind: 'character', casterEntityId: row.id, OR: [{ status: 'pending' }, { effectId: { not: null } }] }, orderBy: { createdAt: 'desc' }, take: 30, include: {} });
    const activePresences = [];
    for (const pending of presences) {
        const effect = pending.effectId ? await prisma.effectInstance.findUnique({ where: { id: pending.effectId } }) : null;
        if (pending.status === 'pending' || effect?.status === 'active')
            activePresences.push({ id: pending.id, label: 'Presença Intimidante', pending: pending.status === 'pending' });
    }
    const immunities = actor.role === 'MASTER' ? await prisma.effectInstance.findMany({ where: { definitionId: PRESENCE_IMMUNITY_ID, sourceEntityKind: 'character', sourceEntityId: row.id, status: 'active' }, select: { id: true, label: true, targetEntityKind: true, targetEntityId: true } }) : [];
    const targets: {
        kind: 'character' | 'combatant' | 'creature';
        id: string;
        name: string;
    }[] = [];
    if (entity.combat) {
        const combat = await prisma.combat.findUniqueOrThrow({ where: { id: entity.combat.id }, include: { combatants: true } });
        for (const candidate of combat.combatants) {
            if (candidate.characterId === row.id || actor.role !== 'MASTER' && candidate.kind !== 'CHARACTER' && candidate.spatialVisibility === 'master-only')
                continue;
            targets.push(candidate.characterId ? { kind: 'character', id: candidate.characterId, name: candidate.name } : { kind: 'combatant', id: candidate.id, name: candidate.name });
        }
    }
    else if (actor.role === 'MASTER') {
        for (const c of await prisma.character.findMany({ where: { id: { not: row.id } }, select: { id: true, name: true } }))
            targets.push({ kind: 'character', ...c });
        for (const c of await prisma.creature.findMany({ select: { id: true, name: true } }))
            targets.push({ kind: 'creature', ...c });
    }
    const currentRitual=p.execution.ritual;
    const ritual=currentRitual&&entity.state.concentration?.sourceId===(currentRitual.status==='casting'?'barbarian:ritual:':'barbarian:beast-sense:')+currentRitual.id?currentRitual:null;
    const hitIds=p.execution.wolfHits.filter(hit=>hit.combatId===entity.combat?.id&&hit.turnSequence===entity.combat?.turnSequence).map(hit=>hit.targetId);
    const wolfTargets=entity.combat?await prisma.combatant.findMany({where:{id:{in:hitIds},combatId:entity.combat.id,...(actor.role==='MASTER'?{}:{OR:[{kind:'CHARACTER'},{spatialVisibility:{not:'master-only'}}]})},select:{id:true,name:true}}):[];
    return {legacyRage:p.rage&&!p.execution.rage, adjudicableAuras: [...(p.spirit === 'wolf' ? ['wolf'] : []), ...(p.attunement === 'bear' ? ['bear'] : [])], flight: p.execution.flight, canEagleFly: p.attunement === 'eagle', wolfTargets, characterId: row.id, version: row.version, level: p.level, subclass: p.berserker ? 'Berserker' : p.totem ? 'Guerreiro Totêmico' : null, raging: p.rage, frenzy: p.execution.rage?.frenzy ?? false, canFrenzyAttack: !!(p.rage && p.execution.rage?.frenzy && turn?.isCasterTurn && p.execution.rage.startSequence !== entity.combat?.turnSequence && !economy?.bonusActionUsed && deriveConditionEffects(entity.state).canAct), canChooseFrenzy: p.berserker && p.level >= 3, canReckless: p.level >= 2, canEagleDash: p.spirit === 'eagle' && !p.heavy, canIntimidate: p.berserker && p.level >= 10, rituals: p.totem && p.level >= 3 ? [{ id: 'speak-with-animals', name: 'Falar com Animais' }, { id: 'beast-sense', name: 'Sentido Bestial' }, ...(p.level >= 10 ? [{ id: 'commune-with-nature', name: 'Comunhão com a Natureza' }] : [])] : [], ritual, ongoingRituals:p.execution.ongoingRituals, relentlessDc: p.level >= 11 ? p.relentlessDc : null, reason, inCombat: !!turn, targets, activePresences, immunities, choices: { spirit: p.spirit, aspect: p.aspect, attunement: p.attunement } };
}
/** Unconscious é interpretado no escritor de Conditions; a oferta a 0 PV não antecipa o fim. */
export async function barbarianUnconsciousPatch(db: Prisma.TransactionClient, characterId: string, state: ReturnType<typeof mechanicalStateOf>) {
    const row = await db.character.findUniqueOrThrow({ where: { id: characterId } });
    const offer = (row.deathState as {
        relentless?: unknown;
    } | null)?.relentless;
    const independent=state.conditions.some(condition=>condition.condition==='unconscious'&&condition.sourceType!==HP_ZERO_SOURCE);
    if (!deriveConditionEffects(state).active.includes('unconscious') || offer&&!independent)
        return { state };
    const ended = finishBarbarianRage({ classState: row.classState, mechanicalState: state });
    return ended.changed ? { state: ended.state, classState: ended.classState } : { state };
}
export function barbarianRestPatch(character: Character) {
    return barbarianProfile(character).level || (character.mechanicalState as {
        barbarian?: unknown;
    } | null)?.barbarian ? { mechanicalState: barbarianRestMechanical(character) as unknown as Prisma.InputJsonValue } : {};
}
/** Mesmo fluxo de decisão da Exaustão fatal; a configuração da mesa continua soberana. */
export async function checkBarbarianFatalExhaustion(db: Prisma.TransactionClient, characterId: string) {
    const row = await db.character.findUniqueOrThrow({ where: { id: characterId } });
    if (!deriveConditionEffects(row.mechanicalState).fatalByExhaustion)
        return;
    const { registerFatalExhaustion } = await import('../death/death.service.js');
    await registerFatalExhaustion({ kind: 'character', id: characterId }, 'Frenesi', db);
}

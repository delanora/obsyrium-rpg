import { api } from './api';
import { newId } from './utils';
import type { Character, MechanicalEntity } from './types';
export type BarbarianAction = 'rage' | 'end-rage' | 'reckless' | 'eagle-dash' | 'expire-rage' | 'ritual-start' | 'ritual-complete' | 'ritual-end' | 'intimidate' | 'extend-fear' | 'expire-fear' | 'expire-immunity' | 'danger-sense' | 'wolf-knockdown' | 'eagle-flight-start' | 'eagle-flight-land' | 'totem-adjudicate' | 'ritual-expire';
export interface BarbarianOptions {
    legacyRage:boolean;
    ongoingRituals:{id:string;spellId:string;remainingTurns:number}[];
    adjudicableAuras: ('wolf' | 'bear')[];
    flight: {
        combatId: string;
        turnSequence: number;
        awaitingLanding: boolean;
    } | null;
    canEagleFly: boolean;
    wolfTargets: {
        id: string;
        name: string;
    }[];
    characterId: string;
    version: number;
    level: number;
    subclass: string | null;
    raging: boolean;
    frenzy: boolean;
    canFrenzyAttack: boolean;
    canChooseFrenzy: boolean;
    canReckless: boolean;
    canEagleDash: boolean;
    canIntimidate: boolean;
    ritual: {
        id: string;
        spellId: string;
        status: 'casting' | 'active';
    } | null;
    rituals: {
        id: string;
        name: string;
    }[];
    relentlessDc: number | null;
    reason: string | null;
    inCombat: boolean;
    targets: (MechanicalEntity & {
        name: string;
    })[];
    activePresences: {
        id: string;
        label: string;
        pending: boolean;
    }[];
    immunities: {
        id: string;
        label: string;
        targetEntityKind: string;
        targetEntityId: string;
    }[];
    choices: {
        spirit: string | null;
        aspect: string | null;
        attunement: string | null;
    };
}
const route = (targetId?: string) => '/api/characters/' + (targetId ?? 'me') + '/features/barbarian';
export const fetchBarbarianOptions = (targetId?: string) => api<BarbarianOptions>(route(targetId) + '/options');
export const useBarbarian = (expectedVersion: number, action: BarbarianAction, extra: {
    aura?: 'wolf' | 'bear';
    applies?: boolean;
    visible?: boolean;
    frenzy?: boolean;
    spellId?: string;
    target?: MechanicalEntity;
    relatedId?: string;
    confirmation?: {
        withinRange: boolean;
        sourceSeesTarget: boolean;
        targetSeesOrHears: boolean;
    };
} = {}, targetId?: string) => api<{
    character: Character;
    replayed: boolean;
    pendingSaveId?: string;
}>(route(targetId), { method: 'POST', body: { expectedVersion, operationId: newId(), action, ...extra } });

import {publicBardState} from './bard-state.js';
import { z } from 'zod';
import { armorPiecesFrom, type EquippedItemLike } from './armor-class.js';
import type { ClassAdjustments } from './classes/index.js';
/** Só estado de execução; nível, máximos, CD e bônus são sempre derivados. */
export const barbarianStateSchema = z.object({
    rage: z.object({
        combatId: z.string().nullable(), startSequence: z.number().int().nonnegative(),
        turnsRemaining: z.number().int().min(0).max(10), lastEndSequence: z.number().int().default(-1), frenzy: z.boolean(),
        attacked: z.boolean(), damaged: z.boolean(), suppressCharmFear: z.boolean(), strengthBenefits: z.boolean().default(true),
    }).nullable().default(null),
    reckless: z.object({ combatId: z.string(), turnSequence: z.number().int().nonnegative() }).nullable().default(null),
    auraConfirmations: z.array(z.object({ combatId: z.string(), turnSequence: z.number().int(), targetId: z.string(), aura: z.enum(['wolf', 'bear']), applies: z.boolean(), signature: z.string() })).max(40).default([]),
    flight: z.object({ combatId: z.string(), turnSequence: z.number().int(), awaitingLanding: z.boolean() }).nullable().default(null),
    wolfHits: z.array(z.object({ combatId: z.string(), turnSequence: z.number().int(), targetId: z.string() })).max(40).default([]),
    relentlessUses: z.number().int().min(0).default(0),
    ongoingRituals:z.array(z.object({id:z.string(),spellId:z.literal('speak-with-animals'),remainingTurns:z.number().int().min(0).max(100),lastEndSequence:z.number().int().default(-1)})).max(10).default([]),
    ritual: z.object({ spellId: z.enum(['speak-with-animals', 'beast-sense', 'commune-with-nature']), status: z.enum(['casting', 'active']), id: z.string() }).nullable().default(null),
});
export type BarbarianState = z.infer<typeof barbarianStateSchema>;
export const barbarianStateOf = (value: unknown): BarbarianState => barbarianStateSchema.parse(value ?? {});
export interface BarbarianCharacter {
    classes: unknown;
    classState?: unknown;
    mechanicalState?: unknown;
    inventory?: unknown;
    strength?: number;
    constitution?: number;
}
/** Não importa o catálogo de classes: também é utilizado pela montagem dele. */
export function barbarianProfile(character: BarbarianCharacter) {
    const entry = (Array.isArray(character.classes) ? character.classes : []).find(e => e?.classKey === 'barbarian');
    const level = Math.max(0, Math.min(20, Number(entry?.level) || 0));
    const sub = entry?.subclass ?? '';
    const berserker = ['berserker', 'Guerreiro Primitivo', 'Caminho do Berserker'].includes(sub);
    const totem = ['totem-warrior', 'Guerreiro Totêmico'].includes(sub);
    const state = (character.classState ?? {}) as {
        active?: string[];
        choices?: Record<string, string[]>;
    };
    const execution = barbarianStateOf((character.mechanicalState as {
        barbarian?: unknown;
    } | null)?.barbarian);
    const rage = level > 0 && (state.active ?? []).includes('rage');
    const inventory = Array.isArray(character.inventory) ? character.inventory.map(item => ({ ...item, details: item.details ?? {} })) : [];
    const heavy = armorPiecesFrom(inventory as EquippedItemLike[]).armor?.type === 'Pesada';
    const choice = (id: string) => totem ? (state.choices?.[id]?.[0] ?? null) : null;
    return { level, berserker, totem, heavy, rage, execution, spirit: level >= 3 ? choice('totem-spirit') : null,
        aspect: level >= 6 ? choice('aspect-of-the-beast') : null, attunement: level >= 14 ? choice('totemic-attunement') : null,
        rageDamage: level >= 16 ? 4 : level >= 9 ? 3 : 2, relentlessDc: 10 + 5 * execution.relentlessUses,
        strength: Math.min(level === 20 ? 24 : 30, (character.strength ?? 10) + (level === 20 ? 4 : 0)),
    };
}
/** PHB 2014: piso no total do teste, não substitui o resultado do d20. */
export function indomitableMightTotal(character: BarbarianCharacter, total: number): number {
    const profile = barbarianProfile(character);
    return profile.level >= 18 ? Math.max(total, profile.strength) : total;
}
/** Aplica as restrições de equipamento também nos leitores diretos de combate. */
export function adjustBarbarianPassives<T extends ClassAdjustments>(character: BarbarianCharacter, adjustments: T): T {
    const p = barbarianProfile(character);
    if (!p.level)
        return adjustments;
    if (p.heavy) {
        if (p.level >= 5)
            adjustments.speedBonus -= 3;
    }
    adjustments.hpBonus += barbarianChampionHpBonus(character);
    if (p.rage && p.spirit === 'bear')
        adjustments.resistances = [...new Set([...adjustments.resistances, 'Concussão', 'Cortante', 'Perfurante', 'Ácido', 'Frio', 'Fogo', 'Elétrico', 'Necrótico', 'Veneno', 'Radiante', 'Trovão', 'Força'])];
    return adjustments;
}
/** PHB 2014: a manutenção exige ataque contra hostil OU dano desde o turno anterior. */
export function rageEndsAtTurnEnd(level: number, state: BarbarianState) {
    const rage = state.rage;
    if (!rage)
        return false;
    return rage.turnsRemaining <= 1 || level < 15 && !rage.attacked && !rage.damaged;
}
/** Armadura pesada suspende os benefícios base sem apagar a Fúria ou resistências de outras fontes. */
export function barbarianClassStateForArmor<T extends {
    active: string[];
}>(character: BarbarianCharacter, state: T): T { return barbarianProfile(character).heavy ? { ...state, active: state.active.filter(id => id !== 'rage') } : state; }
/** Projeção recalculada em leitura: equipamento e troca de classe não congelam benefícios. */
export function projectBarbarianState<T extends {
    barbarian?: BarbarianState;
}>(character: BarbarianCharacter, state: T): T {
    if (!state.barbarian)
        return state;
    const p = barbarianProfile(character);
    return { ...state, barbarian: { ...state.barbarian, rage: p.rage && state.barbarian.rage ? { ...state.barbarian.rage, strengthBenefits: !p.heavy, suppressCharmFear: p.berserker && p.level >= 6 } : null, reckless: p.level >= 2 ? state.barbarian.reckless : null } };
}
/** Metros legados preservados; Movimento Rápido é um bônus derivado, nunca uma conversão persistida. */
export function barbarianWalkingSpeed(character: BarbarianCharacter & {
    speed: number;
}) { const p = barbarianProfile(character); return character.speed + (p.level >= 5 && !p.heavy ? 3 : 0); }
/** A Constituição do Campeão afeta retroativamente todos os níveis. */
export function barbarianChampionHpBonus(character: BarbarianCharacter) { const p = barbarianProfile(character); if (p.level !== 20)
    return 0; const before = Math.floor(((character.constitution ?? 10) - 10) / 2), after = Math.floor((Math.min(24, (character.constitution ?? 10) + 4) - 10) / 2); const total = (Array.isArray(character.classes) ? character.classes : []).reduce((sum, e) => sum + (Number(e.level) || 0), 0); return (after - before) * total; }

/** Evidências e acertos podem referenciar NPCs ocultos; só os executores usam esses IDs. */
export function publicBarbarianState<T extends {barbarian?:BarbarianState}>(state:T):T {
 return publicBardState(state.barbarian?{...state,barbarian:{...state.barbarian,wolfHits:[],auraConfirmations:[]}}:state);
}

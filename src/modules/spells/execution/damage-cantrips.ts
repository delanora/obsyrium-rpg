import type { SpellExecutionDefinition } from './spell-execution-definition.js';
import { DAMAGE_CANTRIP_SCALING } from '../../shared/spells/cantrip-scaling.js';

/** PHB 2014: o escalonamento usa nível total, não nível da classe conjuradora. */
export const FIRE_BOLT_DEFINITION: SpellExecutionDefinition = {
  spellId: 'fire-bolt', requiresConcentration: false,
  targeting: {
    kind: 'creatures', minTargets: 1,
    targetCount: { base: 1, baseSlotLevel: 0, additionalPerSlotLevel: 0 },
    range: { kind: 'distance', feet: 120 }, allowSelf: true,
    requiresSight: false, requiresClearPath: true, filters: [], groupConstraints: [],
  },
  // Objetos e ignição permanecem sob adjudicação: a engine só modela criaturas como alvos.
  resolution: { kind: 'attack-damage', attack: { kind: 'ranged' },
    damage: { components: [{ type: 'Fogo', dice: { count: 1, sides: 10 }, scaling: DAMAGE_CANTRIP_SCALING }] } },
};

export const ELDRITCH_BLAST_DEFINITION: SpellExecutionDefinition = {
  spellId: 'eldritch-blast', requiresConcentration: false,
  targeting: {
    kind: 'creatures', minTargets: 1,
    targetCount: { base: 1, baseSlotLevel: 0, additionalPerSlotLevel: 0 },
    range: { kind: 'distance', feet: 120 }, allowSelf: true, allowRepeatedTarget: true,
    requiresSight: false, requiresClearPath: true, filters: [], groupConstraints: [],
  },
  resolution: {
    kind: 'attack-damage', attacks: { count: DAMAGE_CANTRIP_SCALING }, attack: { kind: 'ranged' },
    damage: { components: [{ type: 'Força', dice: { count: 1, sides: 10 } }] },
  },
};

export const POISON_SPRAY_DEFINITION: SpellExecutionDefinition = {
  spellId: 'poison-spray', requiresConcentration: false,
  combatPrompt: 'Uma nuvem de veneno se projeta em sua direção.',
  targeting: {
    kind: 'creatures', minTargets: 1,
    targetCount: { base: 1, baseSlotLevel: 0, additionalPerSlotLevel: 0 },
    range: { kind: 'distance', feet: 10 }, allowSelf: true,
    requiresSight: true, requiresClearPath: true, filters: [], groupConstraints: [],
  },
  resolution: { kind: 'save-damage', ability: 'constitution', outcome: { success: 'none', failure: 'full' },
    damage: { components: [{ type: 'Veneno', dice: { count: 1, sides: 12 }, scaling: DAMAGE_CANTRIP_SCALING }] } },
};

export const ACID_SPLASH_DEFINITION: SpellExecutionDefinition = {
  spellId: 'acid-splash', requiresConcentration: false,
  combatPrompt: 'Uma bolha de ácido se desfaz sobre você.',
  targeting: {
    kind: 'creatures', minTargets: 1,
    targetCount: { base: 2, baseSlotLevel: 0, additionalPerSlotLevel: 0 },
    range: { kind: 'distance', feet: 60 }, allowSelf: true,
    requiresSight: true, requiresClearPath: true, filters: [],
    groupConstraints: [{ kind: 'mutual-distance', feet: 5 }],
  },
  resolution: { kind: 'save-damage', ability: 'dexterity', outcome: { success: 'none', failure: 'full' },
    damage: { components: [{ type: 'Ácido', dice: { count: 1, sides: 6 }, scaling: DAMAGE_CANTRIP_SCALING }] } },
};

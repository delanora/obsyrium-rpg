import type { SpellExecutionDefinition } from './spell-execution-definition.js';

/** PHB 2014: cones/linha partem do conjurador; a engine deriva todos os atingidos. */
export const BURNING_HANDS_DEFINITION: SpellExecutionDefinition = {
  spellId: 'burning-hands', requiresConcentration: false,
  combatPrompt: 'Um leque de chamas avança sobre a área.',
  targeting: {
    kind: 'area', origin: { kind: 'self' },
    area: { shape: { kind: 'cone', lengthFeet: 15 }, affects: { kind: 'all-valid-creatures' } },
  },
  resolution: {
    kind: 'save-damage', ability: 'dexterity', outcome: { success: 'half', failure: 'full' },
    damageRollScope: 'shared',
    damage: { components: [{ type: 'Fogo', dice: { count: 3, sides: 6 },
      slotScaling: { baseSpellLevel: 1, baseDice: 3, dicePerLevelAboveBase: 1 } }] },
  },
  // Decisão do responsável: S segue a regra geral; o gesto das duas mãos é assistido.
  // Ignição de objetos não vestidos/carregados permanece sob resolução do Mestre.
};

export const LIGHTNING_BOLT_DEFINITION: SpellExecutionDefinition = {
  spellId: 'lightning-bolt', requiresConcentration: false,
  combatPrompt: 'Uma linha de relâmpago atravessa a área.',
  targeting: {
    kind: 'area', origin: { kind: 'self' },
    area: { shape: { kind: 'line', lengthFeet: 100, widthFeet: 5 }, affects: { kind: 'all-valid-creatures' } },
  },
  resolution: {
    kind: 'save-damage', ability: 'dexterity', outcome: { success: 'half', failure: 'full' },
    damageRollScope: 'shared',
    damage: { components: [{ type: 'Elétrico', dice: { count: 8, sides: 6 },
      slotScaling: { baseSpellLevel: 3, baseDice: 8, dicePerLevelAboveBase: 1 } }] },
  },
};

export const CONE_OF_COLD_DEFINITION: SpellExecutionDefinition = {
  spellId: 'cone-of-cold', requiresConcentration: false,
  combatPrompt: 'Uma rajada de ar gélido varre a área.',
  targeting: {
    kind: 'area', origin: { kind: 'self' },
    area: { shape: { kind: 'cone', lengthFeet: 60 }, affects: { kind: 'all-valid-creatures' } },
  },
  resolution: {
    kind: 'save-damage', ability: 'constitution', outcome: { success: 'half', failure: 'full' },
    damageRollScope: 'shared',
    damage: { components: [{ type: 'Frio', dice: { count: 8, sides: 8 },
      slotScaling: { baseSpellLevel: 5, baseDice: 8, dicePerLevelAboveBase: 1 } }] },
  },
  // Transformar um cadáver em estátua de gelo e o descongelamento são narrativos.
};

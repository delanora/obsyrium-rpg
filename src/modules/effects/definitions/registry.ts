import { BARDIC_INSPIRATION_DEFINITIONS } from './bardic-inspiration.js';
import type { Condition } from '../../shared/conditions.js';
import type { EffectModifier } from '../effect-modifiers.js';
import {
  BLESS_DEFINITION_ID,
  BLESS_LABEL,
  BLESS_MAX_TARGETS,
  blessModifiers,
  blessTurnTriggers,
} from './bless.js';
import {
  HOLD_PERSON_CONDITIONS,
  HOLD_PERSON_DEFINITION_ID,
  HOLD_PERSON_LABEL,
  holdPersonTurnTriggers,
} from './hold-person.js';
import type { EffectTurnTriggerDefinition } from '../effect-turn-triggers.js';

export const EQUIPAMENTO_NO_CHAO = 'feature.disarmed-equipment';

/**
 * FASE 6.6A — REGISTRY DE EFFECT DEFINITIONS.
 *
 * Uma Effect Definition diz QUAL estado mecânico durável o efeito produz
 * (modificadores/conditions), separada da Spell Execution Definition — que diz
 * COMO a magia resolve. A execução referencia `effectDefinitionId`; nunca copia
 * de novo os modificadores/Conditions.
 *
 * As funções devolvem valores NOVOS a cada uso: o JSON gravado na instância não
 * compartilha array com o registry.
 */
export interface EffectDefinition {
  definitionId: string;
  label: string;
  requiresConcentration: boolean;
  maxTargets: number;
  modifiers: () => EffectModifier[];
  conditions: () => Condition[];
  /**
   * TRIGGERS DE TURNO (6.6H): comportamento do EFEITO contínuo, snapshotado na
   * instância. Bless não tem nenhum; Hold Person oferece a salvaguarda repetida
   * de Sabedoria no fim do turno do alvo.
   */
  turnTriggers: () => EffectTurnTriggerDefinition[];
}

export const EFFECT_DEFINITIONS: Record<string, EffectDefinition> = {
  ...BARDIC_INSPIRATION_DEFINITIONS,
  ...Object.fromEntries((['charmed', 'frightened'] as const).map(condition => {
    const id = `feature.fey-presence.${condition}`;
    return [id, { definitionId: id, label: 'Presença Feérica', requiresConcentration: false,
      maxTargets: 100, modifiers: () => [], conditions: () => [condition], turnTriggers: () => [] }];
  })),
  'feature.goading-attack': { definitionId: 'feature.goading-attack', label: 'Ataque Provocador',
    requiresConcentration: false, maxTargets: 1, modifiers: () => [], conditions: () => [], turnTriggers: () => [] },
  'feature.menacing-attack': { definitionId: 'feature.menacing-attack', label: 'Ataque Ameaçador',
    requiresConcentration: false, maxTargets: 1, modifiers: () => [], conditions: () => ['frightened'], turnTriggers: () => [] },
  'feature.disarming-attack': { definitionId: 'feature.disarming-attack', label: 'Ataque Desarmante',
    requiresConcentration: false, maxTargets: 1, modifiers: () => [], conditions: () => [], turnTriggers: () => [] },
  'feature.pushing-attack': { definitionId: 'feature.pushing-attack', label: 'Ataque de Empurrão',
    requiresConcentration: false, maxTargets: 1, modifiers: () => [], conditions: () => [], turnTriggers: () => [] },
  'feature.trip-attack': { definitionId: 'feature.trip-attack', label: 'Ataque de Derrubar',
    requiresConcentration: false, maxTargets: 1, modifiers: () => [], conditions: () => ['prone'], turnTriggers: () => [] },
  'feature.bard.countercharm':{definitionId:'feature.bard.countercharm',label:'Contra-encanto',requiresConcentration:false,maxTargets:1,modifiers:()=>[],conditions:()=>[],turnTriggers:()=>[]},
  'feature.barbarian.intimidating-presence':{definitionId:'feature.barbarian.intimidating-presence',label:'Presença Intimidante',requiresConcentration:false,maxTargets:1,modifiers:()=>[],conditions:()=>['frightened'],turnTriggers:()=>[]},
  'feature.barbarian.relentless-rage':{definitionId:'feature.barbarian.relentless-rage',label:'Fúria Implacável',requiresConcentration:false,maxTargets:1,modifiers:()=>[],conditions:()=>[],turnTriggers:()=>[]},
  [BLESS_DEFINITION_ID]: {
    definitionId: BLESS_DEFINITION_ID,
    label: BLESS_LABEL,
    requiresConcentration: true,
    maxTargets: BLESS_MAX_TARGETS,
    modifiers: blessModifiers,
    conditions: () => [],
    turnTriggers: blessTurnTriggers,
  },
  [HOLD_PERSON_DEFINITION_ID]: {
    definitionId: HOLD_PERSON_DEFINITION_ID,
    label: HOLD_PERSON_LABEL,
    requiresConcentration: true,
    maxTargets: 1,
    modifiers: () => [],
    conditions: () => [...HOLD_PERSON_CONDITIONS],
    turnTriggers: holdPersonTurnTriggers,
  },
};

/** Resolve uma definição de efeito pelo id canônico (`null` = não registrada). */
export function findEffectDefinition(definitionId: string): EffectDefinition | null {
  return EFFECT_DEFINITIONS[definitionId] ?? null;
}

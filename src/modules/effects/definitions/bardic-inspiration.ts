import type { EffectDefinition } from './registry.js';

export const VALOR_INSPIRATION_IDS=['feature.bardic-inspiration.valor.d6','feature.bardic-inspiration.valor.d8','feature.bardic-inspiration.valor.d10','feature.bardic-inspiration.valor.d12'] as const;
export const BARDIC_INSPIRATION_IDS=['feature.bardic-inspiration.d6','feature.bardic-inspiration.d8','feature.bardic-inspiration.d10','feature.bardic-inspiration.d12',...VALOR_INSPIRATION_IDS] as const;
/** O tier fica na identidade do efeito; ganhar níveis não altera o dado recebido. */
export function bardicInspirationDie(level: number): 6 | 8 | 10 | 12 {
  return level >= 15 ? 12 : level >= 10 ? 10 : level >= 5 ? 8 : 6;
}
export const BARDIC_INSPIRATION_DEFINITIONS: Record<string, EffectDefinition> = Object.fromEntries(
  BARDIC_INSPIRATION_IDS.map(definitionId => {
    const sides=Number(definitionId.split('.d')[1]);

    return [definitionId, {
      definitionId, label: `Inspiração de Bardo · d${sides}`, requiresConcentration: false,
      maxTargets: 1, modifiers: () => [], conditions: () => [], turnTriggers: () => [],
    }];
  }),
);

import { normalizeClassEntries, normalizeClassState, type ClassState } from './classes.js';

/** PHB 2014: só ao rolar iniciativa sem usos restantes, recuperar exatamente um. */
export function superiorBardicInspirationState(
  classes: unknown,
  rawState: unknown,
  resource: { max: number; remaining: number } | undefined,
): ClassState | null {
  const level = normalizeClassEntries(classes).find(entry => entry.classKey === 'bard')?.level ?? 0;
  if (level < 20 || !resource || resource.max < 1 || resource.remaining !== 0) return null;
  const state = normalizeClassState(rawState);
  state.used['bardic-inspiration'] = resource.max - 1;
  return state;
}

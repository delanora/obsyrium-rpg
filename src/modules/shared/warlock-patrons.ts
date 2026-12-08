import { normalizeClassEntries } from './classes.js';

export function nivelDoPatrono(classes: unknown, patrono: 'archfey' | 'fiend' | 'great-old-one'): number {
  return normalizeClassEntries(classes).find(classe => classe.classKey === 'warlock' && classe.subclass === patrono)?.level ?? 0;
}

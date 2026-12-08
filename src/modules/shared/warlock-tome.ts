import { normalizeClassEntries, normalizeClassState } from './classes.js';
import { getSpell } from './spells/index.js';

export const TOME_CHOICES = 'warlock-tome-cantrips';
export const TOME_INVENTORY_ID = 'warlock-tome-inventory-id';
export const TOME_DESTROYED_ID = 'warlock-tome-destroyed-id';

export function warlockTome(row: { classes: unknown; classState: unknown; inventory: unknown }) {
  const classe = normalizeClassEntries(row.classes).find(item => item.classKey === 'warlock');
  const { choices } = normalizeClassState(row.classState);
  if (!classe || classe.level < 3 || !choices['pact-boon']?.includes('tome')) return null;
  const id = choices[TOME_INVENTORY_ID]?.[0] ?? null;
  const inventory: unknown[] = Array.isArray(row.inventory) ? row.inventory : [];
  const presente = id !== null && !choices[TOME_DESTROYED_ID]?.includes(id) && inventory.some(item => {
    if (!item || typeof item !== 'object') return false;
    const entry = item as { id?: unknown; quantity?: unknown };
    return entry.id === id && typeof entry.quantity === 'number' && entry.quantity > 0;
  });
  const magias = [...new Set(choices[TOME_CHOICES] ?? [])].flatMap(key => {
    const spell = getSpell(key);
    return spell?.level === 0 && spell.classes.length > 0 ? [spell] : [];
  }).slice(0, 3);
  return { id, presente, magias };
}

import { normalizeClassEntries, normalizeClassState } from './classes.js';
import { mechanicalStateOf } from './conditions.js';
import { deathStateOf } from './death.js';
import { getWeapon } from './weapons/index.js';
import type { WeaponInventoryItem } from './weapon-attacks.js';

type FichaDaLamina = {
  classes: unknown;
  classState: unknown;
  mechanicalState: unknown;
  deathState: unknown;
};

export function temPactoDaLamina(ficha: Pick<FichaDaLamina, 'classes' | 'classState'>): boolean {
  return normalizeClassEntries(ficha.classes).some(classe => classe.classKey === 'warlock' && classe.level >= 3) &&
    normalizeClassState(ficha.classState).choices['pact-boon']?.includes('blade') === true;
}

export function armaDoPacto(ficha: FichaDaLamina) {
  if (deathStateOf(ficha.deathState).dead || !temPactoDaLamina(ficha)) return null;
  return mechanicalStateOf(ficha.mechanicalState).armaDoPacto ?? null;
}

export function equipamentoComArmaDoPacto<T extends { slot: string | null }>(
  ficha: FichaDaLamina, inventario: readonly T[],
): (T | (WeaponInventoryItem & { quantity: number }))[] {
  const arma = armaDoPacto(ficha);
  const forma = arma && getWeapon(arma.forma);
  if (!arma || forma?.type !== 'melee' || inventario.some(item => item.slot === arma.mao)) return [...inventario];
  return [...inventario, {
    id: `pacto:${arma.id}`,
    name: `${forma.namePt} do Pacto`,
    slot: arma.mao,
    category: 'Arma',
    quantity: 1,
    armaPactuada: true,
    details: {
      canonicalWeaponId: forma.id, weaponType: forma.type, weaponCategory: forma.category, properties: forma.properties,
      damageDie: forma.damageDie.sides, damageCount: forma.damageDie.count, damageType: forma.damageType,
      damageBonus: forma.damageBonus, versatileDie: forma.versatileDie,
      rangeNormal: forma.rangeNormal, rangeLong: forma.rangeLong,
    },
  }];
}

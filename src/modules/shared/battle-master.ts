import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from './classes.js';
import { abilityModifier, proficiencyBonus } from './dnd5e.js';
import { getTool } from './tools/index.js';

/** Preserva as chaves curtas já gravadas pelo catálogo antigo. */
export function ferramentaEstudanteDaGuerra(classes: unknown, estadoBruto: unknown): string | null {
  if (!getMulticlassFeatures(normalizeClassEntries(classes)).some(feature => feature.id === 'student-of-war')) return null;
  const escolhida = normalizeClassState(estadoBruto).choices['student-of-war']?.[0];
  if (!escolhida) return null;
  const ferramenta = getTool(escolhida) ?? getTool(escolhida === 'painter' ? 'painter-supplies' : `${escolhida}-tools`);
  return ferramenta?.category === 'artisan' ? ferramenta.id : null;
}

export function perfilSuperioridade(
  classes: unknown, atributos: { strength: number; dexterity: number }, nivelTotal: number,
  atributo?: 'strength' | 'dexterity',
) {
  const entradas = normalizeClassEntries(classes);
  const nivel = entradas.find(entrada => entrada.classKey === 'fighter')?.level ?? 0;
  if (!getMulticlassFeatures(entradas).some(feature => feature.id === 'combat-superiority')) return null;
  const chave = atributo ?? (atributos.strength >= atributos.dexterity ? 'strength' : 'dexterity');
  return {
    nivel,
    faces: nivel >= 18 ? 12 : nivel >= 10 ? 10 : 8,
    atributo: chave,
    cd: 8 + proficiencyBonus(nivelTotal) + abilityModifier(atributos[chave]),
  };
}

/** Implacável é resolvido dentro da transação da iniciativa, antes de publicar. */
export function implacavelNaIniciativa(
  classes: unknown, estadoBruto: unknown,
  recurso: { max: number; remaining: number } | undefined,
) {
  if (!recurso || recurso.max < 1 || recurso.remaining !== 0 ||
      !getMulticlassFeatures(normalizeClassEntries(classes)).some(feature => feature.id === 'relentless')) return null;
  const estado = normalizeClassState(estadoBruto);
  estado.used['superiority-dice'] = recurso.max - 1;
  return estado;
}

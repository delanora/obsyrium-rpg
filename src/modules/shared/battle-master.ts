import { HttpError } from '../../lib/http-error.js';
import { featuresWithSubclass, findSubclass, getClassDefinition, getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from './classes.js';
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

export interface TrocaManobra {
  anterior: string;
  nova: string;
}

export function manobrasConhecidas(classes: unknown, estadoBruto: unknown): string[] {
  const concessoes = getMulticlassFeatures(normalizeClassEntries(classes)).filter(feature =>
    feature.classKey === 'fighter' && (feature.id === 'maneuvers' || feature.id.startsWith('maneuvers-')));
  const escolhas = normalizeClassState(estadoBruto).choices;
  return [...new Set(concessoes.flatMap(concessao => escolhas[concessao.id] ?? []))];
}

export function trocarManobraNoLevelUp(
  classe: { classKey: string; level: number; subclass: string },
  escolhasAtuais: Record<string, string[]>,
  escolhasNovas: Record<string, string[]>,
  troca: TrocaManobra,
) {
  const guerreiro = getClassDefinition(classe.classKey);
  const subclasse = findSubclass(guerreiro, classe.subclass);
  if (!guerreiro || guerreiro.key !== 'fighter' || subclasse?.id !== 'battle-master' ||
      ![7, 10, 15].includes(classe.level)) {
    throw new HttpError('Você só pode trocar uma manobra ao aprender novas manobras do Mestre da Batalha.', 400);
  }
  const concessoes = featuresWithSubclass(guerreiro, classe.subclass)
    .filter(caracteristica => (caracteristica.id === 'maneuvers' || caracteristica.id.startsWith('maneuvers-')) &&
      caracteristica.choice && caracteristica.level <= classe.level);
  const anterior = concessoes.find(caracteristica => caracteristica.level < classe.level &&
    escolhasAtuais[caracteristica.id]?.includes(troca.anterior));
  if (!anterior || !anterior.choice?.options.some(opcao => opcao.key === troca.nova) ||
      concessoes.some(caracteristica => escolhasNovas[caracteristica.id]?.includes(troca.nova))) {
    throw new HttpError('A troca exige uma manobra conhecida e uma substituta diferente das já escolhidas.', 400);
  }
  return {
    escolhas: {
      ...escolhasNovas,
      [anterior.id]: escolhasNovas[anterior.id].map(id => id === troca.anterior ? troca.nova : id),
    },
    registro: { ...troca, concessao: anterior.id },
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

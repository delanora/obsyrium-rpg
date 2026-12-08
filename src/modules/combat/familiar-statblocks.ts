import { attackSchema, type CombatAttack } from '../shared/attacks.js';
import { mechanicalStateOf } from '../shared/conditions.js';
import type { FormaFamiliar } from '../shared/warlock-familiar.js';

interface Forma {
  ca: number;
  pv: number;
  destreza: number;
  caminhada: number;
  tamanho?: 'small';
  ataques: CombatAttack[];
}

function ataque(id: string, name: string, attackBonus: number, type: string, bonus = 1, sides = 0,
  notas = '', distancia?: { normalRangeFeet: number; longRangeFeet: number }): CombatAttack {
  return {
    ...attackSchema.parse({
      id, name, attackBonus, damage: { count: sides ? 1 : 0, sides, bonus, type },
      notes: notas, ...(distancia ? { ranged: true } : { reachFeet: 5 }),
    }),
    ...distancia,
  };
}

const mordida = (bonus: number, notas?: string) => ataque('bite', 'Mordida', bonus, 'Perfurante', 1, 0, notas);
const garras = (bonus: number) => ataque('claws', 'Garras', bonus, 'Cortante');

/** Valores de combate das formas de Encontrar Familiar (2014). Caminhada em pés. */
export const FORMAS_NO_COMBATE: Record<FormaFamiliar, Forma> = {
  bat: { ca: 12, pv: 1, destreza: 15, caminhada: 5, ataques: [mordida(0)] },
  cat: { ca: 12, pv: 2, destreza: 15, caminhada: 40, ataques: [garras(0)] },
  crab: { ca: 11, pv: 2, destreza: 11, caminhada: 20, ataques: [ataque('claw', 'Pinça', 0, 'Concussão')] },
  frog: { ca: 11, pv: 1, destreza: 13, caminhada: 20, ataques: [] },
  hawk: { ca: 13, pv: 1, destreza: 16, caminhada: 10, ataques: [garras(5)] },
  lizard: { ca: 10, pv: 2, destreza: 11, caminhada: 20, ataques: [mordida(0)] },
  octopus: { ca: 12, pv: 3, destreza: 15, caminhada: 5, tamanho: 'small',
    ataques: [ataque('tentacles', 'Tentáculos', 4, 'Concussão', 1, 0, 'Agarrão CD 10 para escapar; alvo impedido enquanto agarrado.')] },
  owl: { ca: 11, pv: 1, destreza: 13, caminhada: 5, ataques: [garras(3)] },
  'poisonous-snake': { ca: 13, pv: 2, destreza: 16, caminhada: 30,
    ataques: [mordida(5, 'Constituição CD 10; 2d4 de veneno, metade no sucesso.')] },
  fish: { ca: 13, pv: 1, destreza: 16, caminhada: 0, ataques: [mordida(5)] },
  rat: { ca: 10, pv: 1, destreza: 11, caminhada: 20, ataques: [mordida(0)] },
  raven: { ca: 12, pv: 1, destreza: 14, caminhada: 10, ataques: [ataque('beak', 'Bicada', 4, 'Perfurante')] },
  'sea-horse': { ca: 11, pv: 1, destreza: 12, caminhada: 0, ataques: [] },
  spider: { ca: 12, pv: 1, destreza: 14, caminhada: 20,
    ataques: [mordida(4, 'Constituição CD 9; 1d4 de veneno na falha.')] },
  weasel: { ca: 13, pv: 1, destreza: 16, caminhada: 30, ataques: [mordida(5)] },
  imp: { ca: 13, pv: 10, destreza: 17, caminhada: 20,
    ataques: [ataque('sting', 'Ferrão', 5, 'Perfurante', 3, 4, 'Constituição CD 11; 3d6 de veneno, metade no sucesso.')] },
  pseudodragon: { ca: 13, pv: 7, destreza: 15, caminhada: 15, ataques: [
    ataque('bite', 'Mordida', 4, 'Perfurante', 2, 4),
    ataque('sting', 'Ferrão', 4, 'Perfurante', 2, 4,
      'Constituição CD 11; envenenado por 1 hora. Se falhar por 5 ou mais, fica inconsciente até o efeito vencer, sofrer dano ou alguém usar uma ação para acordá-lo.'),
  ] },
  quasit: { ca: 13, pv: 7, destreza: 17, caminhada: 40, ataques: [
    ataque('claws', 'Garras', 4, 'Perfurante', 3, 4,
      'Constituição CD 10; 2d4 de veneno e envenenado por 1 minuto na falha. Repete a salvaguarda no fim dos turnos.'),
  ] },
  sprite: { ca: 15, pv: 2, destreza: 18, caminhada: 10, ataques: [
    ataque('longsword', 'Espada longa', 2, 'Cortante'),
    ataque('shortbow', 'Arco curto', 6, 'Perfurante', 1, 0,
      'Constituição CD 10; envenenado por 1 minuto. Com total de 5 ou menos, fica inconsciente até o efeito vencer, sofrer dano ou alguém usar uma ação para acordá-lo.',
      { normalRangeFeet: 40, longRangeFeet: 160 }),
  ] },
};

export function formaEmCombate(estado: unknown): Forma | undefined {
  const familiar = mechanicalStateOf(estado).familiarNoCombate;
  return familiar ? FORMAS_NO_COMBATE[familiar.forma] : undefined;
}

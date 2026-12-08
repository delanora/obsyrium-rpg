export const FORMAS_FAMILIAR = {
  bat: 'Morcego',
  cat: 'Gato',
  crab: 'Caranguejo',
  frog: 'Sapo',
  hawk: 'Falcão',
  lizard: 'Lagarto',
  octopus: 'Polvo',
  owl: 'Coruja',
  'poisonous-snake': 'Cobra venenosa',
  fish: 'Peixe',
  rat: 'Rato',
  raven: 'Corvo',
  'sea-horse': 'Cavalo-marinho',
  spider: 'Aranha',
  weasel: 'Doninha',
  imp: 'Diabrete',
  pseudodragon: 'Pseudodragão',
  quasit: 'Quasit',
  sprite: 'Sprite',
} as const;
export type FormaFamiliar = keyof typeof FORMAS_FAMILIAR;
export const formasFamiliar = Object.keys(FORMAS_FAMILIAR) as [FormaFamiliar, ...FormaFamiliar[]];
export const NATUREZAS_FAMILIAR = { celestial: 'Celestial', fey: 'Feérico', fiend: 'Ínfero' } as const;
export const naturezasFamiliar = ['celestial', 'fey', 'fiend'] as const;

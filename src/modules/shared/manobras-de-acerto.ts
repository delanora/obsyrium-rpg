import { z } from 'zod';

export const manobraDeAcertoSchema = z.enum([
  'distracting-strike', 'goading-attack', 'menacing-attack', 'trip-attack', 'sweeping-attack', 'pushing-attack', 'maneuvering-attack', 'disarming-attack',
]);

export type ManobraDeAcerto = z.infer<typeof manobraDeAcertoSchema>;

export const MANOBRAS_DE_ACERTO = {
  'distracting-strike': { nome: 'Ataque Distrativo', salvaguarda: null },
  'goading-attack': { nome: 'Ataque Provocador', salvaguarda: 'wisdom' },
  'menacing-attack': { nome: 'Ataque Ameaçador', salvaguarda: 'wisdom' },
  'disarming-attack': { nome: 'Ataque Desarmante', salvaguarda: 'strength' },
  'maneuvering-attack': { nome: 'Ataque Manobrado', salvaguarda: null },
  'pushing-attack': { nome: 'Ataque de Empurrão', salvaguarda: 'strength' },
  'sweeping-attack': { nome: 'Ataque Amplo', salvaguarda: null },
  'trip-attack': { nome: 'Ataque de Derrubar', salvaguarda: 'strength' },
} as const satisfies Record<ManobraDeAcerto, { nome: string; salvaguarda: string | null }>;

export const dadosDeFintaSchema = z.object({ faces: z.number().int(), dado: z.number().int() });

export const alcanceDoEmpurraoSchema = z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(15)]);

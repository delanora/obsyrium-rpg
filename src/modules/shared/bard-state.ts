import { z } from "zod";
import { ABILITY_KEYS } from "./dnd5e.js";
import { formasFamiliar, naturezasFamiliar } from './warlock-familiar.js';
export const bardStateSchema = z.object({
  explorationReactionUsed:z.boolean().default(false),
  ritual:z.object({id:z.string(),spellId:z.string(),status:z.enum(['casting','active']),steps:z.number().int().nonnegative(),combatId:z.string().nullable(),lastSequence:z.number().int(),
    fonte: z.enum(['warlock', 'tome']).optional(), formaFamiliar: z.enum(formasFamiliar).optional(),
    naturezaFamiliar: z.enum(naturezasFamiliar).optional(),
    espacoFamiliar: z.object({ kind: z.enum(['spell-slot', 'pact-slot']), level: z.number().int().min(1).max(9) }).optional(),
  }).nullable().default(null),
  pendingRoll: z
    .object({
      id: z.string(),
      context: z.enum(["initiative", "check", "save"]),
      combatId: z.string().nullable(),
      combatantId: z.string().nullable(),
      phase: z.enum(["inspiration", "peerless", "indomitable", "save-adjudication"]),
      freeSaveAbility: z.enum(ABILITY_KEYS).optional(),
      effectId: z.string().nullable(),
      signature: z.string(),
      roll: z.unknown(),
      resolution: z.discriminatedUnion('kind',[z.object({kind:z.literal('concentration'),pendingId:z.string()}),z.object({kind:z.literal('death')})]).optional(),
    })
    .nullable()
    .default(null),
  soundBlocked: z.boolean().default(false),
  songPerformance: z
    .object({ sessionId: z.string(), id: z.string() })
    .nullable()
    .default(null),
  songListener: z
    .object({
      sessionId: z.string(),
      performerId: z.string(),
      performerSessionId: z.string(),
      performanceId: z.string().nullable(),
      applies: z.boolean(),
    })
    .nullable()
    .default(null),
  countercharm: z
    .object({
      effectId: z.string(),
      combatId: z.string().nullable(),
      remainingEnds: z.number().int().min(0).max(2),
      lastSequence: z.number().int().default(-1),
    })
    .nullable()
    .default(null),
  counterListeners: z
    .array(
      z.object({
        kind: z.enum(["character", "creature", "combatant"]),
        id: z.string(),
        applies: z.boolean(),
        signature: z.string(),
      }),
    )
    .max(100)
    .default([]),
});
export const bardStateOf = (value: unknown) =>
  bardStateSchema.parse(value ?? {});
/** Evidências do Mestre não revelam alvos privados nos DTOs públicos. */
export function publicBardState<T extends object>(state: T): T {
  const bard = (state as { bard?: z.infer<typeof bardStateSchema> }).bard;
  return bard
    ? {
        ...state,
        bard: {
          ...bard,
          pendingRoll: null,
          counterListeners: [],
          songPerformance: null,
          songListener: null,
        },
      }
    : state;
}

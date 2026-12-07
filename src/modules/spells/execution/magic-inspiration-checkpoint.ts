import { dadosDeFintaSchema } from "../../shared/manobras-de-acerto.js";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "../../../config/prisma.js";
import type { Prisma } from "@prisma/client";
import { entitySchema } from "../../shared/conditions.js";
import {spellAttackOccurrenceSnapshotSchema} from "./spell-resolution-snapshot.js";
import { coverSnapshotSchema } from "./spell-resolution-snapshot.js";

const selectionSchema = z.object({
  naturalRoll: z.number().int().min(1).max(20),
  rolls: z.array(z.number().int().min(1).max(20)).min(1).max(2),
  mode: z.enum(["normal", "advantage", "disadvantage"]),
  advantage: z.boolean(),
  disadvantage: z.boolean(),
});
const checkpointSchema = z.object({
  kind: z.literal("magic-inspiration"),
  version: z.literal(1),
  combatId: z.string(),
  ownerUserId: z.string(),
  characterId: z.string(),
  sourceEntity:entitySchema.optional(),
  sourceStateHash:z.string().optional(),
  sourceVersion: z.number().int(),
  combatVersion: z.number().int(),
  turnSequence: z.number().int(),
  effectId: z.string().nullable(),
  sides: z
    .union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)])
    .nullable(),
  phase: z.enum(["cutting-words", "cutting-words-damage", "valor-armor", "parry"]).optional(),
  valorArmorHandled: z.boolean().optional(),
  valor: z.object({effectId:z.string(),characterId:z.string(),unitId:z.string(),sides:z.number().int()}).optional(),
  wordsSourceHash: z.string().optional(),
  wordsTargetHash: z.string().nullable().optional(),
  receipts: z.array(z.string()).optional(),
  finta: dadosDeFintaSchema.optional(),
  apararFonteOculta: z.boolean().optional(),
  rolledDamage: z
    .array(
      z.object({
        type: z.string().nullable(),
        count: z.number().int().nonnegative(),
        sides: z.number().int().nonnegative(),
        rolls: z.array(z.number().int()),
        diceTotal: z.number().int(),
        bonus: z.number().int(),
        aparar: z.object({ faces: z.number().int(), dado: z.number().int(), destreza: z.number().int(), abatido: z.number().int() }).optional(),
        finta: z.object({ faces: z.number().int(), dados: z.array(z.number().int()) }).optional(),
        rawAmount: z.number().int().nonnegative(),
        reductions: z
          .array(
            z.object({
              sides: z.number().int(),
              value: z.number().int(),
              applied: z.number().int().nonnegative(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
  definitionHash: z.string(),
  contextHash: z.string(),
  // Continuação por ocorrência; campos ausentes mantêm o contrato legado.
  assignments:z.array(entitySchema).optional(),
  completed:z.array(spellAttackOccurrenceSnapshotSchema).optional(),
  selectedByAttack:z.record(z.array(z.string())).optional(),
  index: z.number().int().nonnegative(),
  target: entitySchema,
  selection: selectionSchema,
  effectBonus: z.number(),
  effectDice: z.array(
    z.object({
      sides: z.number().int(),
      value: z.number().int(),
      sign: z.union([z.literal(1), z.literal(-1)]),
      label: z.string().nullable(),
    }),
  ),
  sources: z.array(z.string().nullable()),
  targetAc: z.number(),
  cover: coverSnapshotSchema,
  selected: z.array(z.string()),
  damageComponents: z.array(
    z.object({
      type: z.string(),
      dice: z
        .object({ count: z.number().int(), sides: z.number().int() })
        .optional(),
      bonus: z.number().optional(),
    }),
  ),
});
export type MagicInspirationCheckpoint = z.infer<typeof checkpointSchema>;
export function magicCheckpoint(
  value: unknown,
): MagicInspirationCheckpoint | null {
  const parsed = checkpointSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const protectionSchema = checkpointSchema.pick({
  combatId: true, turnSequence: true, definitionHash: true, receipts: true,
  assignments: true, completed: true, selectedByAttack: true, index: true,
  damageComponents: true,
}).extend({
  kind: z.literal('magic-protection'),
  version: z.literal(1),
  assignments: z.array(entitySchema),
  completed: z.array(spellAttackOccurrenceSnapshotSchema),
  selectedByAttack: z.record(z.array(z.string())),
  coverConfirmations: z.array(z.object({
    targetKey: z.string(),
    level: z.enum(['none', 'half', 'three-quarters', 'total']),
  })).optional(),
});
export type MagicProtectionCheckpoint = z.infer<typeof protectionSchema>;
export function magicProtectionCheckpoint(value: unknown): MagicProtectionCheckpoint | null {
  const parsed = protectionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
export function magicContextHash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export async function pendingMagicAttack(
  db: Prisma.TransactionClient | typeof prisma = prisma,
  combatId?: string,
) {
  return db.spellCast.findFirst({
    where: {
      status: "resolving",
      ...(combatId ? { combatId } : {}),
      resolutionSnapshot: { path: ["kind"], equals: "magic-inspiration" },
    },
    orderBy: { createdAt: "asc" },
  });
}

/** Rótulo de apresentação derivado da sequência persistida, sem revelar resultados. */
export function magicOccurrenceLabel(checkpoint:MagicInspirationCheckpoint,label:string){
 return (checkpoint.assignments?.length??1)>1?`${label} · raio ${checkpoint.index+1}/${checkpoint.assignments!.length}`:label;
}

/** Identidade canônica da fonte; compatível com checkpoints antigos de personagem. */
export function magicSourceEntity(cp:MagicInspirationCheckpoint){return cp.sourceEntity??{kind:'character' as const,id:cp.characterId};}
export function magicSourceUnit(combat:import('../../combat/combat.dto.js').CombatSourced,cp:MagicInspirationCheckpoint){
 const source=magicSourceEntity(cp);return combat.combatants.find(u=>source.kind==='character'?u.characterId===source.id:u.id===source.id);
}
export async function loadMagicSource(db:Prisma.TransactionClient,cp:MagicInspirationCheckpoint){
 return (await import('../../mechanical/mechanical.service.js')).loadEntity(magicSourceEntity(cp),db);
}

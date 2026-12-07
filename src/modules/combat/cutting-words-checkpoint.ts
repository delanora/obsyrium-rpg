import { z } from "zod";
import {
  weaponCheckpoint,
  type WeaponInspirationCheckpoint,
} from "./weapon-inspiration.js";
import type { CombatActor } from "./combat.service.js";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
export interface WeaponDamageCheckpoint {
  components: import("./damage-resolution.js").DamageResolutionComponent[];
  breakdowns: import("../../realtime/events.js").DamageBreakdownPayload[];
  rolls: import("../../realtime/events.js").DiceRolledPayload[];
  sneak: { expression: string; total: number; reason: string } | null;
}
export interface CuttingWordsCheckpoint {
  damage?: WeaponDamageCheckpoint;
  valor?:{kind:'armor'|'damage'|'parry';effectId:string;unitId:string;opportunityId:string;sides:number};
  status: "pending";
  base: WeaponInspirationCheckpoint;
  actor: CombatActor;
  sourceHash: string;
  receipts: string[];
}
export function wordsCheckpoint(
  snapshot: unknown,
): CuttingWordsCheckpoint | null {
  const parsed = z
    .object({
      status: z.literal("pending"),
      base: z.unknown(),
      actor: z.object({
        userId: z.string().min(1),
        username: z.string(),
        role: z.enum(["PLAYER", "MASTER"]),
      }),
      sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
      receipts: z.array(z.string().min(1)).min(1).max(64),
      valor:z.object({kind:z.enum(['armor','damage','parry']),effectId:z.string(),unitId:z.string(),opportunityId:z.string(),sides:z.number().int()}).optional(),
      damage: z
        .object({
          components: z
            .array(
              z.object({
                type: z.string().nullable(),
                rawAmount: z.number().finite(),
                expression: z.string().optional(),
              }),
            )
            .min(1),
          breakdowns: z.array(z.unknown()),
          rolls: z.array(z.unknown()),
          sneak: z
            .object({
              expression: z.string(),
              total: z.number(),
              reason: z.string(),
            })
            .nullable(),
        })
        .optional(),
    })
    .safeParse((snapshot as { pendingWords?: unknown } | null)?.pendingWords);
  if (!parsed.success) return null;
  const base = weaponCheckpoint({ pendingWeapon: parsed.data.base });
  return base ? ({ ...parsed.data, base } as CuttingWordsCheckpoint) : null;
}
export const pendingWordsOperation = (
  db: Prisma.TransactionClient | typeof prisma = prisma,
  combatId?: string,
) =>
  db.combatOperation.findFirst({
    where: {
      ...(combatId ? { combatId } : {}),
      combat: { status: "ACTIVE" },
      snapshot: { path: ["pendingWords", "status"], equals: "pending" },
    },
  });

/** Testes persistem o d20 na solicitação existente, sem criar um segundo recibo. */
export const pendingWordsTest = (
  db: Prisma.TransactionClient | typeof prisma = prisma,
  combatId?: string,
) =>
  db.combatTestRequest.findFirst({
    where: {
      ...(combatId ? { combatId } : {}),
      status: "pending",
      combat: { status: "ACTIVE" },
      OR: [
        {result:{path:["peerlessPending"],equals:true}},
        {result:{path:["peerlessQueued"],equals:true}},
        { result: { path: ["cuttingWordsPending"], equals: true } },
        { result: { path: ["cuttingWordsQueued"], equals: true } },
      ],
    },
  });

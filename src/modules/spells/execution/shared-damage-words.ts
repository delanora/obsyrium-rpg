import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../../config/prisma.js";
import { HttpError } from "../../../lib/http-error.js";
import {
  loadSaveDamageSource,
  type SaveDamageSourceKind,
} from "../../combat/save-damage-source.js";
import {
  loadCombatById,
  runCombatOperation,
  publishCharacter,
  type CombatActor,
} from "../../combat/combat.service.js";
import {
  toCombatDto,
  hideMasterPrivateState,
  type CombatSourced,
} from "../../combat/combat.dto.js";
import { weaponTargetHash } from "../../combat/weapon-inspiration.js";
import {
  cuttingWordsFacts,
  commitCuttingWords,
  hasCuttingWordsCandidate,
  openCuttingWords,
  type CuttingWordsCardDto,
  type wordsDecisionSchema,
} from "../../combat/cutting-words.service.js";
import { bardicInspirationDie } from "../../effects/definitions/bardic-inspiration.js";
import { appendCombatJournal } from "../../combat/combat-journal.js";
import {
  finalizeSaveDamageCast,
  type SaveDamageFinalization,
} from "./save-damage-finalizer.js";
import { magicContextHash } from "./magic-inspiration-checkpoint.js";
import { loadEntity } from "../../mechanical/mechanical.service.js";
import { publishDeathUpdated } from "../../death/death.service.js";
import { publishEffects } from "../../effects/effects.service.js";
import { publishPendingEffectSaves } from "../../effects/pending-effect-saves.js";
const damageSchema = z.object({
  id: z.string(),
  index: z.number(),
  rawDamage: z.number(),
  components: z.array(
    z.object({
      type: z.string().nullable(),
      count: z.number(),
      sides: z.number(),
      rolls: z.array(z.number()),
      bonus: z.number().optional(),
      raw: z.number().nonnegative(),
    }),
  ),
});
const checkpointSchema = z.object({
  kind: z.literal("shared-damage-words"),
  sourceKind: z.enum(["spell", "creature-ability"]),
  combatId: z.string(),
  turnSequence: z.number(),
  rollerId: z.string(),
  hashes: z.record(z.string()),
  definitionHash: z.string(),
  targetHashes: z.array(
    z.object({
      kind: z.enum(["character", "creature", "combatant"]),
      id: z.string(),
      hash: z.string(),
    }),
  ),
  damage: damageSchema,
});
export type SharedDamageWords = z.infer<typeof checkpointSchema>;
export const sharedWordsCheckpoint = (value: unknown) => {
  const p = checkpointSchema.safeParse(value);
  return p.success ? p.data : null;
};
export async function pendingSharedWords(
  db: Prisma.TransactionClient | typeof prisma = prisma,
  combatId?: string,
) {
  const where = {
    status: "resolving",
    ...(combatId ? { combatId } : {}),
    resolutionSnapshot: { path: ["kind"], equals: "shared-damage-words" },
  };
  return (
    (await db.spellCast.findFirst({ where })) ??
    (await db.creatureAreaUse.findFirst({ where }))
  );
}
async function save(
  db: Prisma.TransactionClient,
  id: string,
  kind: SaveDamageSourceKind,
  value: SharedDamageWords,
) {
  const data = {
    resolutionSnapshot: value as unknown as Prisma.InputJsonValue,
  };
  if (kind === "spell") await db.spellCast.update({ where: { id }, data });
  else await db.creatureAreaUse.update({ where: { id }, data });
}
async function targetRecord(
  db: Prisma.TransactionClient,
  ref: { kind: "character" | "creature" | "combatant"; id: string },
) {
  return ref.kind === "character"
    ? db.character.findUnique({ where: { id: ref.id } })
    : ref.kind === "creature"
      ? db.creature.findUnique({ where: { id: ref.id } })
      : db.combatant.findUnique({ where: { id: ref.id } });
}
/** Guarda a única rolagem compartilhada antes de saves parciais, resistências e PV. */
export async function stageSharedWords(
  db: Prisma.TransactionClient,
  cast: NonNullable<Awaited<ReturnType<typeof loadSaveDamageSource>>>,
  damage: z.infer<typeof damageSchema>,
) {
  if (
    !cast.combatId ||
    cast.visibility === "private" ||
    !damage.components.some((c) => c.rolls.length && c.raw > 0)
  )
    return false;
  const combat = await loadCombatById(cast.combatId, db),
    roller = combat.combatants.find((u) =>
      cast.casterEntityKind === "character"
        ? u.characterId === cast.casterEntityId
        : cast.casterEntityKind === "creature"
          ? u.creatureId === cast.casterEntityId
          : u.id === cast.casterEntityId,
    );
  if (
    !roller ||
    roller.spatialVisibility === "master-only" ||
    !hasCuttingWordsCandidate(combat, roller.id)
  )
    return false;
  const refs = z
    .array(
      z.object({
        kind: z.enum(["character", "creature", "combatant"]),
        id: z.string(),
      }),
    )
    .parse(cast.targets);
  const targetHashes: SharedDamageWords["targetHashes"] = [];
  for (const ref of refs) {
    const unit = combat.combatants.find((u) =>
      ref.kind === "character"
        ? u.characterId === ref.id
        : ref.kind === "creature"
          ? u.creatureId === ref.id
          : u.id === ref.id,
    );
    if (unit?.spatialVisibility === "master-only") return false;
    targetHashes.push({
      ...ref,
      hash: magicContextHash(await targetRecord(db, ref)),
    });
  }
  if (
    !(await openCuttingWords(
      db,
      combat,
      roller.id,
      cast.id,
      { actor: { userId: "system", username: "Sistema", role: "MASTER" } },
      { sharedDamageId: cast.id, sourceKind: cast.kind },
    ))
  )
    return false;
  const cp: SharedDamageWords = {
    kind: "shared-damage-words",
    sourceKind: cast.kind,
    combatId: combat.id,
    turnSequence: combat.turnSequence ?? 0,
    rollerId: roller.id,
    hashes: Object.fromEntries(
      combat.combatants.map((u) => [u.id, weaponTargetHash(u)]),
    ),
    definitionHash: magicContextHash(cast.execution),
    targetHashes,
    damage,
  };
  await save(db, cast.id, cast.kind, cp);
  return true;
}
async function pendingRows(
  db: Prisma.TransactionClient | typeof prisma,
  combatId: string,
  id: string,
) {
  return db.reactionOpportunity.findMany({
    where: {
      combatId,
      kind: "cutting-words",
      status: "pending",
      resolution: { path: ["sharedDamageId"], equals: id },
    },
    orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
  });
}
export async function sharedWordsCard(
  actor: CombatActor,
  combat: CombatSourced,
): Promise<CuttingWordsCardDto | null> {
  const cast = await pendingSharedWords(prisma, combat.id),
    cp = sharedWordsCheckpoint(cast?.resolutionSnapshot);
  if (!cast || !cp) return null;
  const head = (await pendingRows(prisma, combat.id, cast.id))[0];
  if (!head || (actor.role !== "MASTER" && head.reactorUserId !== actor.userId))
    return null;
  const bard = combat.combatants.find((u) => u.id === head.reactorCombatantId),
    roller = combat.combatants.find((u) => u.id === cp.rollerId);
  if (!bard?.character || !roller) return null;
  const f = cuttingWordsFacts(combat, bard, roller);
  return {
    id: head.id,
    operationId: cast.id,
    combatId: combat.id,
    combatVersion: combat.version,
    characterId: bard.character.id,
    characterVersion: bard.character.version,
    name: bard.name,
    ownerUserId: head.reactorUserId,
    rollerName: roller.name,
    attackName: "Dano compartilhado",
    total: cp.damage.rawDamage,
    natural: 0,
    sides: bardicInspirationDie(f.level),
    context: "damage",
    damageComponents: cp.damage.components.map((c, index) => ({
      index,
      type: c.type,
      total: c.raw,
    })),
    canUse:
      head.reactorUserId === actor.userId &&
      head.visibilityStatus === "known-visible" &&
      !f.blocked &&
      cp.damage.rawDamage > 0,
    canDecline: actor.role === "MASTER" || head.reactorUserId === actor.userId,
    canConfirm:
      actor.role === "MASTER" && head.visibilityStatus !== "known-visible",
    canCancel: actor.role === "MASTER",
    needsConfirmation: head.visibilityStatus !== "known-visible",
  };
}
export async function decideSharedWords(
  actor: CombatActor,
  combatId: string,
  rowId: string,
  input: z.infer<typeof wordsDecisionSchema>,
) {
  const seed = await prisma.reactionOpportunity.findUniqueOrThrow({
      where: { id: rowId },
    }),
    meta = seed.resolution as {
      sharedDamageId: string;
      sourceKind: SaveDamageSourceKind;
    };
  if (
    seed.combatId !== combatId ||
    seed.kind !== "cutting-words" ||
    !meta.sharedDamageId
  )
    throw new HttpError("Janela não encontrada.", 404);
  if (
    (input.action === "use" && seed.reactorUserId !== actor.userId) ||
    (input.action === "decline" &&
      actor.role !== "MASTER" &&
      seed.reactorUserId !== actor.userId) ||
    (["confirm", "cancel"].includes(input.action) && actor.role !== "MASTER")
  )
    throw new HttpError("A decisão pertence ao Bardo.", 403, "FORBIDDEN");
  let finalized: SaveDamageFinalization | null = null,
    changedId: string | null = null;
  const operationInput = {
    combatId,
    expectedVersion: input.expectedCombatVersion,
    operationId: input.operationId,
    rowId,
    action: input.action,
    applies: input.applies,
    index: input.damageComponentIndex,
    characterVersion: input.expectedVersion,
    answeringUserId: actor.userId,
  };
  const result = await runCombatOperation(
    actor,
    operationInput,
    "cutting-words-decision",
    async (db, combat) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${meta.sharedDamageId}))`;
      const cast = await loadSaveDamageSource(
          meta.sharedDamageId,
          db,
          meta.sourceKind,
        ),
        cp = sharedWordsCheckpoint(cast?.resolutionSnapshot),
        rows = await pendingRows(db, combatId, meta.sharedDamageId),
        head = rows[0];
      if (
        !cast ||
        cast.status !== "resolving" ||
        !cp ||
        !head ||
        head.id !== rowId
      )
        throw new HttpError("A janela mudou.", 409, "CONFLICT");
      if (input.action === "cancel") {
        const data = {
          status: "cancelled",
          outcome: "cancelled",
          resolvedAt: new Date(),
        };
        if (meta.sourceKind === "spell")
          await db.spellCast.update({ where: { id: cast.id }, data });
        else await db.creatureAreaUse.update({ where: { id: cast.id }, data });
        await db.reactionOpportunity.updateMany({
          where: { id: { in: rows.map((r) => r.id) } },
          data: { status: "cancelled", resolvedAt: new Date() },
        });
        await appendCombatJournal(
          {
            combatId,
            actorName: actor.username,
            action: "cutting-words",
            message:
              "Dano compartilhado cancelado; custos comprometidos preservados, nenhum dano aplicado.",
          },
          db,
        );
        return { combat: toCombatDto(combat, "MASTER") };
      }
      const bard = combat.combatants.find(
          (u) => u.id === head.reactorCombatantId,
        ),
        roller = combat.combatants.find((u) => u.id === cp.rollerId);
      if (
        !bard?.character ||
        !roller ||
        cp.turnSequence !== (combat.turnSequence ?? 0) ||
        magicContextHash(cast.execution) !== cp.definitionHash ||
        combat.combatants.some((u) => cp.hashes[u.id] !== weaponTargetHash(u))
      )
        throw new HttpError(
          "O contexto mudou; o Mestre pode cancelar.",
          409,
          "ATTACK_CONTEXT_CHANGED",
        );
      for (const ref of cp.targetHashes)
        if (magicContextHash(await targetRecord(db, ref)) !== ref.hash)
          throw new HttpError(
            "Um alvo mudou; o Mestre pode cancelar.",
            409,
            "ATTACK_CONTEXT_CHANGED",
          );
      const f = cuttingWordsFacts(combat, bard, roller);
      if (input.action === "confirm") {
        if (input.applies === undefined || (input.applies && f.blocked))
          throw new HttpError(
            "Fatos comprovados impedem esta confirmação.",
            409,
            "CUTTING_WORDS_UNAVAILABLE",
          );
        await db.reactionOpportunity.update({
          where: { id: head.id },
          data: {
            visibilityStatus: input.applies ? "known-visible" : "unknown",
            visibilityConfirmedBy: actor.userId,
          },
        });
        return { combat: toCombatDto(combat, "MASTER") };
      }
      if (input.action === "use") {
        const index =
            input.damageComponentIndex ??
            (cp.damage.components.length === 1 ? 0 : -1),
          part = cp.damage.components[index];
        if (!part || part.raw <= 0)
          throw new HttpError(
            "Escolha uma parcela de dano disponível.",
            400,
            "DAMAGE_COMPONENT_REQUIRED",
          );
        if (head.visibilityStatus !== "known-visible" || f.blocked)
          throw new HttpError(
            "O Mestre precisa confirmar a elegibilidade.",
            409,
            "CUTTING_WORDS_UNAVAILABLE",
          );
        const die = await commitCuttingWords(
            db,
            bard,
            f,
            input.expectedVersion,
          ),
          applied = Math.min(part.raw, die.value);
        part.raw -= applied;
        cp.damage.rawDamage -= applied;
        changedId = die.characterId;
        await appendCombatJournal(
          {
            combatId,
            actorName: bard.name,
            action: "cutting-words",
            message: `Palavras de Interrupção: d${die.sides} = ${die.value}; reduz ${applied} de ${part.type ?? "dano"} na rolagem compartilhada, antes dos saves parciais e resistências.`,
          },
          db,
        );
      } else if (bard.character.version !== input.expectedVersion)
        throw new HttpError("A ficha mudou.", 409, "CONFLICT");
      await db.reactionOpportunity.update({
        where: { id: head.id },
        data: {
          status: input.action === "use" ? "resolved" : "declined",
          resolvedAt: new Date(),
        },
      });
      const fresh = await loadCombatById(combatId, db);
      cp.hashes = Object.fromEntries(
        fresh.combatants.map((u) => [u.id, weaponTargetHash(u)]),
      );
      for (const ref of cp.targetHashes)
        ref.hash = magicContextHash(await targetRecord(db, ref));
      await save(db, cast.id, meta.sourceKind, cp);
      if (rows.length === 1)
        finalized = await finalizeSaveDamageCast(cast.id, db, {
          sourceKind: meta.sourceKind,
          wordsApproved: true,
        });
      return {
        combat: toCombatDto(await loadCombatById(combatId, db), "MASTER"),
      };
    },
  );
  if (changedId) await publishCharacter(changedId);
  if (finalized) {
    const done = finalized as SaveDamageFinalization;
    for (const id of done.publications) await publishCharacter(id);
    for (const entity of done.deathTargets) await publishDeathUpdated(entity);
    const targets = done.targets.map((t) => ({
      kind: t.target.kind as "character" | "creature" | "combatant",
      id: t.target.id,
    }));
    if (targets.length)
      await publishEffects([...targets, ...done.affectedEffects]);
    await publishPendingEffectSaves(targets);
  }
  return actor.role === "MASTER"
    ? result
    : { ...result, combat: hideMasterPrivateState(result.combat) };
}

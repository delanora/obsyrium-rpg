import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import {
  entitySchema,
  mechanicalStateOf,
  type MechanicalEntity,
} from "../shared/conditions.js";
import { bardStateOf } from "../shared/bard-state.js";
import {
  abilityModifier,
  SKILL_ABILITY,
  halfProficiencyForAbility,
  ABILITY_KEYS,
} from "../shared/dnd5e.js";
import {
  toCharacterDto,
  characterClassAdjustments,
} from "../characters/characters.dto.js";
import { stageBardRoll } from "../characters/bard-rolls.js";
import {
  loadEntity,
  type LoadedEntity,
} from "../mechanical/mechanical.service.js";
import { savingThrowBonus } from "../shared/saving-throws.js";
import { BARDIC_INSPIRATION_IDS } from "../effects/definitions/bardic-inspiration.js";
import { consumeEntityInspirationForRoll } from "../effects/inspiration-consumption.js";
import { publishEffects } from "../effects/effects.service.js";
import type { DiceActor } from "./dice.service.js";
import type { DiceRollDto } from "./dice.dto.js";
import type { TableRollInput } from "./dice.schema.js";
const START = "bard-free-start",
  DECISION = "bard-free-decision";
export const entityBardDecisionSchema = z
  .object({
    entity: entitySchema,
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    use: z.boolean(),
  })
  .strict();
export async function lockBardEntity(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
) {
  if (entity.kind === "character")
    await db.$queryRaw`SELECT id FROM characters WHERE id=${entity.id} FOR UPDATE`;
  else if (entity.kind === "creature")
    await db.$queryRaw`SELECT id FROM creatures WHERE id=${entity.id} FOR UPDATE`;
  else
    await db.$queryRaw`SELECT id FROM combatants WHERE id=${entity.id} FOR UPDATE`;
}
export async function writeBardState(
  db: Prisma.TransactionClient,
  loaded: LoadedEntity,
  state: unknown,
) {
  const data = { mechanicalState: state as Prisma.InputJsonValue };
  const changed =
    loaded.entity.kind === "character"
      ? await db.character.updateMany({
          where: { id: loaded.entity.id, version: loaded.version },
          data: { ...data, version: { increment: 1 } },
        })
      : loaded.entity.kind === "creature"
        ? await db.creature.updateMany({
            where: { id: loaded.entity.id, version: loaded.version },
            data: { ...data, version: { increment: 1 } },
          })
        : await db.combatant.updateMany({
            where: { id: loaded.entity.id, mechanicalVersion: loaded.version },
            data: { ...data, mechanicalVersion: { increment: 1 } },
          });
  if (changed.count !== 1)
    throw new HttpError("Estado mudou; atualize a decisão.", 409, "CONFLICT");
}
function stableJson(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stableJson(item)]),
    );
  return value;
}
export async function bardEntitySignature(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
) {
  const loaded = await loadEntity(entity, db),
    state = mechanicalStateOf(loaded.state);
  state.bard = { ...bardStateOf(state.bard), pendingRoll: null };
  const record =
    entity.kind === "character"
      ? await db.character.findUniqueOrThrow({ where: { id: entity.id } })
      : entity.kind === "creature"
        ? await db.creature.findUniqueOrThrow({ where: { id: entity.id } })
        : await db.combatant.findUniqueOrThrow({
            where: { id: entity.id },
            include: { creature: true },
          });
  const effects = await db.effectInstance.findMany({
    where: {
      targetEntityKind: entity.kind,
      targetEntityId: entity.id,
      status: "active",
    },
    orderBy: { id: "asc" },
  });
  const stable: Record<string, unknown> = { ...record };
  for (const key of [
    "version",
    "mechanicalVersion",
    "updatedAt",
    "mechanicalState",
  ])
    delete stable[key];
  return createHash("sha256")
    .update(JSON.stringify(stableJson({ stable, state, effects })))
    .digest("hex");
}
/** NPC usa o mesmo dado pós-d20; sem inferir proficiência inexistente no cadastro. */
export async function maybeEntityBardRoll(
  actor: DiceActor,
  input: TableRollInput,
  roll: (input: TableRollInput) => Promise<DiceRollDto>,
) {
  if (
    !["skill", "save"].includes(input.kind ?? "") ||
    !input.clientId ||
    !input.entity ||
    input.pendingCombatTestId ||
    input.pendingEffectSaveId ||
    input.pendingConcentrationSaveId
  )
    return null;
  const seed = await loadEntity(input.entity),
    entity = seed.entity;
  if (actor.role !== "MASTER" && seed.ownerUserId !== actor.userId)
    throw new HttpError("Rolagem não pertence a você.", 403, "FORBIDDEN");
  if (
    entity.kind === "creature" &&
    (await prisma.combatant.count({
      where: {
        creatureId: entity.id,
        combat: { status: { in: ["ACTIVE", "PENDING_INITIATIVE"] } },
      },
    }))
  )
    throw new HttpError("Escolha a instância em combate.", 409, "CONFLICT");
  const key = {
    entityKind_entityId_operationId: {
      entityKind: entity.kind,
      entityId: entity.id,
      operationId: "bard-free:" + input.clientId,
    },
  };
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ kind: START, actor: actor.userId, input }))
    .digest("hex");
  const result = await prisma.$transaction(async (db) => {
    if (seed.combat)
      await db.$queryRaw`SELECT id FROM combats WHERE id=${seed.combat.id} FOR UPDATE`;
    await lockBardEntity(db, entity);
    const old = await db.mechanicalOperation.findUnique({ where: key });
    if (old) {
      if ((old.snapshot as { cancelled?: boolean }).cancelled)
        throw new HttpError("Rolagem encerrada.", 409, "CONFLICT");
      if (old.fingerprint !== fingerprint)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        ...(old.snapshot as unknown as { roll: DiceRollDto; specialPublication?: import("./bard-special-saves.js").SpecialSavePublication }),
        replayed: true,
      };
    }
    const loaded = await loadEntity(entity, db),
      state = mechanicalStateOf(loaded.state),
      bard = bardStateOf(state.bard);
    if (bard.pendingRoll)
      throw new HttpError(
        "Conclua a decisão anterior da criatura.",
        409,
        "BARD_ROLL_PENDING",
      );
    const ability = input.skillKey
      ? SKILL_ABILITY[input.skillKey]
      : input.ability;
    if (
      !ability ||
      !ABILITY_KEYS.includes(ability) ||
      (input.skillKey && !Object.hasOwn(SKILL_ABILITY, input.skillKey))
    )
      throw new HttpError(
        "Informe o atributo do teste.",
        400,
        "VALIDATION_ERROR",
      );
    const character =
      entity.kind === "character"
        ? await db.character.findUniqueOrThrow({ where: { id: entity.id } })
        : null;
    const creature =
      entity.kind === "character"
        ? null
        : entity.kind === "creature"
          ? await db.creature.findUniqueOrThrow({ where: { id: entity.id } })
          : (
              await db.combatant.findUniqueOrThrow({
                where: { id: entity.id },
                include: { creature: true },
              })
            ).creature;
    if (!creature && !character) throw new HttpError("Cadastro ausente.", 404);
    const derived = character ? toCharacterDto(character).derived : null;
    const bonus =
      input.kind === "save"
        ? await savingThrowBonus(entity, ability, db)
        : character && derived
          ? input.skillKey
            ? derived.skills[input.skillKey]?.total
            : derived.modifiers[ability] +
              halfProficiencyForAbility(
                characterClassAdjustments(character).halfProficiency,
                derived.proficiencyBonus,
                ability,
              )
          : abilityModifier(creature![ability]);
    if (bonus === undefined)
      throw new HttpError("Perícia inválida.", 400, "VALIDATION_ERROR");
    const original = await roll({
      ...input,
      entity,
      ability,
      dice: [{ sides: 20 }],
      bonus,
      private: input.private || input.visibility === "private",
    });
    const held =
      !character && !original.autoFail
        ? await db.effectInstance.findFirst({
            where: {
              targetEntityKind: entity.kind,
              targetEntityId: entity.id,
              status: "active",
              definitionId: { in: [...BARDIC_INSPIRATION_IDS] },
            },
            orderBy: { createdAt: "asc" },
          })
        : null;
    const result = character
      ? ((await stageBardRoll(
          db,
          character,
          original,
          input.kind === "save" ? "save" : "check",
          loaded.combat?.id ?? null,
          loaded.combat?.combatantId ?? null,
        )) ?? original)
      : held
        ? { ...original, bardRollPending: true, inspirationPending: true }
        : original;
    if (held) {
      bard.pendingRoll = {
        id: randomUUID(),
        context: input.kind === "save" ? "save" : "check",
        combatId: loaded.combat?.id ?? null,
        combatantId: loaded.combat?.combatantId ?? null,
        phase: "inspiration",
        effectId: held.id,
        signature: await bardEntitySignature(db, entity),
        roll: result,
      };
      state.bard = bard;
      await writeBardState(db, loaded, state);
    }
    await db.mechanicalOperation.create({
      data: {
        entityKind: entity.kind,
        entityId: entity.id,
        operationId: key.entityKind_entityId_operationId.operationId,
        fingerprint,
        snapshot: {
          kind: START,
          roll: result,
          signature: await bardEntitySignature(db, entity),
        } as unknown as Prisma.InputJsonValue,
      },
    });
    return { roll: result, replayed: false };
  });
  if (!result.replayed) {
    await publishEffects([entity]);
    if (!result.roll.bardRollPending)
      (await import("./dice.service.js")).publishFinalRequestedRoll(
        result.roll,
      );
  }
  return result;
}
export async function entityBardPending(actor: DiceActor) {
  if (actor.role !== "MASTER") return { pending: [] };
  const where = {
    mechanicalState: {
      path: ["bard", "pendingRoll", "phase"],
      equals: "inspiration",
    },
  };
  const candidates = [
    ...(await prisma.creature.findMany({ where })).map((row) => ({
      kind: "creature" as const,
      id: row.id,
    })),
    ...(
      await prisma.combatant.findMany({
        where: {
          ...where,
          combat: { status: { in: ["ACTIVE", "PENDING_INITIATIVE"] } },
        },
      })
    ).map((row) => ({ kind: "combatant" as const, id: row.id })),
  ];
  const pending = [];
  for (const entity of candidates) {
    const loaded = await loadEntity(entity),
      p = bardStateOf(loaded.state.bard).pendingRoll;
    if (!p) continue;
    const effect = p.effectId
      ? await prisma.effectInstance.findUnique({ where: { id: p.effectId } })
      : null;
    const roll = p.roll as DiceRollDto;
    pending.push({
      entity,
      version: loaded.version,
      id: p.id,
      name: loaded.name,
      label: roll.label,
      total: roll.total,
      natural: roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value ?? 0,
      sides: Number(effect?.definitionId?.split(".d")[1] ?? 6),
    });
  }
  return { pending };
}
export async function decideEntityBardRoll(
  actor: DiceActor,
  input: z.infer<typeof entityBardDecisionSchema>,
) {
  if (actor.role !== "MASTER")
    throw new HttpError(
      "A decisão pertence ao Mestre da criatura.",
      403,
      "FORBIDDEN",
    );
  const seed = await loadEntity(input.entity),
    entity = seed.entity;
  if (entity.kind === "character")
    throw new HttpError("Use a decisão do dono do personagem.", 403);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ kind: DECISION, actor: actor.userId, input }))
    .digest("hex");
  const result = await prisma.$transaction(async (db) => {
    if (seed.combat)
      await db.$queryRaw`SELECT id FROM combats WHERE id=${seed.combat.id} FOR UPDATE`;
    await lockBardEntity(db, entity);
    const key = {
        entityKind_entityId_operationId: {
          entityKind: entity.kind,
          entityId: entity.id,
          operationId: input.operationId,
        },
      },
      old = await db.mechanicalOperation.findUnique({ where: key });
    if (old) {
      if ((old.snapshot as { cancelled?: boolean }).cancelled)
        throw new HttpError("Rolagem encerrada.", 409, "CONFLICT");
      if (old.fingerprint !== fingerprint)
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        ...(old.snapshot as unknown as { roll: DiceRollDto; specialPublication?: import("./bard-special-saves.js").SpecialSavePublication }),
        replayed: true,
      };
    }
    const loaded = await loadEntity(entity, db),
      state = mechanicalStateOf(loaded.state),
      bard = bardStateOf(state.bard),
      pending = bard.pendingRoll;
    if (!pending || loaded.version !== input.expectedVersion)
      throw new HttpError("Rolagem ou criatura mudou.", 409, "CONFLICT");
    if (
      input.use &&
      pending.signature !== (await bardEntitySignature(db, entity))
    )
      throw new HttpError(
        "O contexto mudou; continue sem usar.",
        409,
        "CONFLICT",
      );
    let roll: DiceRollDto = {
      ...(pending.roll as DiceRollDto),
      bardRollPending: false,
      inspirationPending: false,
    };
    if (input.use) {
      if (!pending.effectId) throw new HttpError("Dado ausente.", 409);
      roll = await consumeEntityInspirationForRoll(
        db,
        entity,
        loaded.version,
        pending.effectId,
        roll,
      );
    }
    const fresh = await loadEntity(entity, db),
      next = mechanicalStateOf(fresh.state);
    next.bard = { ...bardStateOf(next.bard), pendingRoll: null };
    await writeBardState(db, fresh, next);
    let specialPublication: import('./bard-special-saves.js').SpecialSavePublication | undefined;
    if(pending.resolution){const final=await(await import('./bard-special-saves.js')).finishSpecialBardSave(db,entity,pending.resolution,roll,actor);roll=final.roll;specialPublication=final.publication;}
    const receipts = await db.mechanicalOperation.findMany({
      where: {
        entityKind: entity.kind,
        entityId: entity.id,
        snapshot: { path: ["roll", "id"], equals: roll.id },
      },
    });
    for (const receipt of receipts)
      await db.mechanicalOperation.update({
        where: { id: receipt.id },
        data: {
          snapshot: {
            ...(receipt.snapshot as object),
            roll,
            signature: await bardEntitySignature(db, entity),
          } as unknown as Prisma.InputJsonValue,
        },
      });
    await db.mechanicalOperation.create({
      data: {
        entityKind: entity.kind,
        entityId: entity.id,
        operationId: input.operationId,
        fingerprint,
        snapshot: { kind: DECISION, roll, ...(specialPublication?{specialPublication}:{}) } as unknown as Prisma.InputJsonValue,
      },
    });
    return { roll, specialPublication, replayed: false };
  });
  if (!result.replayed) {
    if(result.specialPublication)await(await import("./bard-special-saves.js")).publishSpecialBardSave(actor,result.specialPublication);
    await publishEffects([entity]);
    if(!result.specialPublication?.cancelled)(await import("./dice.service.js")).publishFinalRequestedRoll(result.roll);
  }
  return result;
}

/** Encerrar combate cancela a decisão sem gastar o dado nem deixar a instância presa. */
export async function cancelEntityFreeRoll(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
  combatId: string,
) {
  const loaded = await loadEntity(entity, db),
    state = mechanicalStateOf(loaded.state),
    bard = bardStateOf(state.bard),
    pending = bard.pendingRoll;
  if (pending?.combatId !== combatId) return;
  const roll = pending.roll as DiceRollDto;
  bard.pendingRoll = null;
  state.bard = bard;
  await writeBardState(db, loaded, state);
  const receipts = await db.mechanicalOperation.findMany({
    where: {
      entityKind: loaded.entity.kind,
      entityId: loaded.entity.id,
      snapshot: { path: ["roll", "id"], equals: roll.id },
    },
  });
  for (const receipt of receipts)
    await db.mechanicalOperation.update({
      where: { id: receipt.id },
      data: {
        snapshot: {
          ...(receipt.snapshot as object),
          cancelled: true,
        } as Prisma.InputJsonValue,
      },
    });
  if (loaded.entity.kind === "character") {
    const receipts = await db.characterOperation.findMany({
      where: {
        characterId: loaded.entity.id,
        type: { in: ["bard-roll-start", "bard-roll-decision"] },
        result: { path: ["roll", "id"], equals: roll.id },
      },
    });
    for (const receipt of receipts)
      await db.characterOperation.update({
        where: { id: receipt.id },
        data: {
          result: {
            ...(receipt.result as object),
            cancelled: true,
          } as Prisma.InputJsonValue,
        },
      });
  }
}

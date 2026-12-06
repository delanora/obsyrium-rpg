import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, Character } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { bardStateOf } from "../shared/bard-state.js";
import { mechanicalStateOf } from "../shared/conditions.js";
import { SKILL_ABILITY, halfProficiencyForAbility, type AbilityKey } from "../shared/dnd5e.js";
import { savingThrowBonus } from "../shared/saving-throws.js";
import { ferramentaEstudanteDaGuerra } from "../shared/battle-master.js";
import { toCharacterDto, characterClassAdjustments } from "./characters.dto.js";
import { hasPeerless } from "../combat/peerless-skill.js";
import { spendBardDie } from "./bard-resource.js";
import { indomitableResource, rerollIndomitable } from "./indomitable.service.js";
import {
  consumeInspirationForRoll,
  withPostRollDie,
} from "../effects/inspiration-consumption.js";
import {
  BARDIC_INSPIRATION_IDS,
  bardicInspirationDie,
} from "../effects/definitions/bardic-inspiration.js";
import { bardLevel, normalizeClassEntries } from "../shared/classes.js";
import type { DiceRollDto } from "../dice/dice.dto.js";
import type { TableRollInput } from "../dice/dice.schema.js";
type Actor = { userId: string; username: string; role: "PLAYER" | "MASTER" };
export const bardRollDecisionSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    use: z.boolean(),
    adjudication: z.enum(["failure", "success"]).optional(),
    pendingId: z.string().uuid().optional(),
  })
  .strict();
function ordenado(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordenado);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, ordenado(item)]),
    );
  return value;
}
export function bardRollSignature(row: Character) {
  const mechanical = mechanicalStateOf(row.mechanicalState);
  const bard = { ...bardStateOf(mechanical.bard), pendingRoll: null };
  return createHash("sha256")
    .update(
      JSON.stringify(
        ordenado({
          mechanicalState: { ...mechanical, bard },
          inventory: row.inventory,
          classes: row.classes,
          classState: row.classState,
          strength: row.strength,
          dexterity: row.dexterity,
          constitution: row.constitution,
          intelligence: row.intelligence,
          wisdom: row.wisdom,
          charisma: row.charisma,
          skills: row.skills,
          initiativeBonus: row.initiativeBonus,
          toolProficiencies: row.toolProficiencies,
          hpCurrent: row.hpCurrent,
          deathState: row.deathState,
        }),
      ),
    )
    .digest("hex");
}
export async function stageBardRoll(
  db: Prisma.TransactionClient,
  row: Character,
  roll: DiceRollDto,
  context: "initiative" | "check" | "save",
  combatId: string | null = null,
  combatantId: string | null = null,
  freeSaveAbility?: AbilityKey,
) {
  if (roll.autoFail || roll.isPrivate) return null;
  const held = await db.effectInstance.findFirst({
    where: {
      targetEntityKind: "character",
      targetEntityId: row.id,
      status: "active",
      definitionId: { in: [...BARDIC_INSPIRATION_IDS] },
    },
    orderBy: { createdAt: "asc" },
  });
  if (!held && !freeSaveAbility && (context==='save'||!hasPeerless(row))) return null;
  const state = mechanicalStateOf(row.mechanicalState),
    b = bardStateOf(state.bard);
  if (b.pendingRoll)
    throw new HttpError(
      "Conclua sua rolagem anterior na Arte do Bardo.",
      409,
      "BARD_ROLL_PENDING",
    );
  const phase = held ? "inspiration" : freeSaveAbility ? "save-adjudication" : "peerless";
  const pending = {
    ...roll,
    inspirationPending: !!held,
    peerlessPending: phase === "peerless",
    bardRollPending: true,
  };
  b.pendingRoll = {
    id: randomUUID(),
    context,
    combatId,
    combatantId,
    phase,
    ...(freeSaveAbility ? { freeSaveAbility } : {}),
    effectId: held?.id ?? null,
    signature: bardRollSignature(row),
    roll: pending,
  };
  state.bard = b;
  const changed = await db.character.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      mechanicalState: state as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new HttpError("A ficha mudou.", 409, "CONFLICT");
  return pending;
}
export async function maybeBardFreeRoll(
  actor: Actor,
  input: TableRollInput,
  roll: (input: TableRollInput) => Promise<DiceRollDto>,
) {
  if (
    !["skill","save"].includes(input.kind??'') ||
    (input.entity && input.entity.kind !== "character") ||
    input.pendingCombatTestId ||
    input.pendingEffectSaveId ||
    input.pendingConcentrationSaveId
  )
    return null;
  const seed = await prisma.character.findFirst({
    where:
      input.entity?.kind === "character"
        ? { id: input.entity.id }
        : { userId: actor.userId },
  });
  if (!seed || seed.userId !== actor.userId) return null;
  const podeAdjudicar = input.kind === "save" && !!input.ability && !input.skillKey && !!indomitableResource(seed);
  if (!input.clientId) {
    if (podeAdjudicar) throw new HttpError("Informe a chave da salvaguarda.", 400, "VALIDATION_ERROR");
    return null;
  }
  if (
    !podeAdjudicar &&
    !(input.kind === "skill" && input.toolKey && ferramentaEstudanteDaGuerra(seed.classes, seed.classState) === input.toolKey) &&
    !(await prisma.characterOperation.findUnique({
      where: {
        characterId_operationId: {
          characterId: seed.id,
          operationId: `bard-roll:${input.clientId}`,
        },
      },
    })) &&
    (input.kind==='save'||!hasPeerless(seed)) &&
    !(await prisma.effectInstance.findFirst({
      where: {
        targetEntityKind: "character",
        targetEntityId: seed.id,
        status: "active",
        definitionId: { in: [...BARDIC_INSPIRATION_IDS] },
      },
    }))
  )
    return null;
  const fingerprint = createHash("sha256")
      .update(JSON.stringify({ actor: actor.userId, input }))
      .digest("hex"),
    operationId = `bard-roll:${input.clientId}`;
  const outcome = await prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM characters WHERE id=${seed.id} FOR UPDATE`;
    const row = await db.character.findUniqueOrThrow({
        where: { id: seed.id },
      }),
      old = await db.characterOperation.findUnique({
        where: {
          characterId_operationId: { characterId: row.id, operationId },
        },
      });
    if (old) {
      if ((old.result as { cancelled?: boolean } | null)?.cancelled)
        throw new HttpError("Rolagem encerrada pelo Mestre.", 409, "CONFLICT");
      if (
        old.type !== "bard-roll-start" ||
        old.requestFingerprint !== fingerprint
      )
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        roll: (old.result as unknown as { roll: DiceRollDto }).roll,
        replayed: true,
      };
    }
    if (bardStateOf(mechanicalStateOf(row.mechanicalState).bard).pendingRoll)
      throw new HttpError(
        "Conclua a rolagem anterior.",
        409,
        "BARD_ROLL_PENDING",
      );
    const derived = toCharacterDto(row).derived,
      ability = input.skillKey ? SKILL_ABILITY[input.skillKey] : input.ability;
    if (!ability || (input.skillKey && !Object.hasOwn(derived.skills,input.skillKey)))
      throw new HttpError(
        "Informe uma perícia ou atributo válido.",
        400,
        "VALIDATION_ERROR",
      );
    const bonus = input.kind==='save'?await (await import('../shared/saving-throws.js')).savingThrowBonus({kind:'character',id:row.id},ability,db):input.skillKey
      ? derived.skills[input.skillKey].total
      : derived.modifiers[ability] +
        (input.toolKey && (row.toolProficiencies.includes(input.toolKey) || ferramentaEstudanteDaGuerra(row.classes,row.classState) === input.toolKey)
          ? derived.proficiencyBonus
          : halfProficiencyForAbility(
              characterClassAdjustments(row).halfProficiency,
              derived.proficiencyBonus,
              ability,
            ));
    const original = await roll({
      ...input,
      dice: [{ sides: 20 }],
      bonus,
      ability,
      entity: { kind: "character", id: row.id },
    });
    const unit = await db.combatant.findFirst({
      where: { characterId: row.id, combat: { status: "ACTIVE" } },
    });
    const result =
      (await stageBardRoll(
        db,
        row,
        original,
        input.kind==='save'?'save':'check',
        unit?.combatId ?? null,
        unit?.id ?? null,
        podeAdjudicar && indomitableResource(row) ? ability : undefined,
      )) ?? original;
    await db.characterOperation.create({
      data: {
        characterId: row.id,
        operationId,
        type: "bard-roll-start",
        requestFingerprint: fingerprint,
        result: { roll: result,signature:bardRollSignature(row) } as unknown as Prisma.InputJsonValue,
      },
    });
    return { roll: result, replayed: false };
  });
  if (!outcome.replayed) {
    const { publishCharacter } = await import("../combat/combat.service.js");
    await publishCharacter(seed.id);
    if (!outcome.roll.bardRollPending) {
      const { publishFinalRequestedRoll } = await import(
        "../dice/dice.service.js"
      );
      publishFinalRequestedRoll(outcome.roll);
    }
  }
  return outcome;
}
export async function bardPendingOptions(row: Character) {
  const pending = bardStateOf(
    mechanicalStateOf(row.mechanicalState).bard,
  ).pendingRoll;
  if (!pending) return null;
  const roll = pending.roll as DiceRollDto;
  const held = pending.effectId
    ? await prisma.effectInstance.findUnique({
        where: { id: pending.effectId },
      })
    : null;
  return {
    id: pending.id,
    context: pending.context,
    phase: pending.phase,
    total: roll.total,
    natural: roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value ?? 0,
    label: roll.label,
    sides:
      pending.phase === "indomitable" ? 20 : pending.phase === "peerless"
        ? bardicInspirationDie(bardLevel(normalizeClassEntries(row.classes)))
        : Number(held?.definitionId?.split(".d")[1] ?? 6),
  };
}
export async function decideBardRoll(
  actor: Actor,
  input: z.infer<typeof bardRollDecisionSchema>,
  targetId?: string,
) {
  const seed = await prisma.character.findFirst({
    where: targetId ? { id: targetId } : { userId: actor.userId },
  });
  if (!seed) throw new HttpError("Ficha não encontrada.", 404);
  if (seed.userId !== actor.userId && (actor.role !== "MASTER" || input.use))
    throw new HttpError(
      "Somente o dono decide gastar; o Mestre pode continuar sem usar.",
      403,
      "FORBIDDEN",
    );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ actor: actor.userId, use: input.use, target: seed.id,
      ...(input.adjudication ? { adjudication: input.adjudication, pendingId: input.pendingId } : {}),
    }))
    .digest("hex");
  const result = await prisma.$transaction(async (db) => {
    const seedPending = bardStateOf(
      mechanicalStateOf(seed.mechanicalState).bard,
    ).pendingRoll;
    if (seedPending?.combatId)
      await db.$queryRaw`SELECT id FROM combats WHERE id=${seedPending.combatId} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM characters WHERE id=${seed.id} FOR UPDATE`;
    const row = await db.character.findUniqueOrThrow({
        where: { id: seed.id },
      }),
      key = {
        characterId_operationId: {
          characterId: row.id,
          operationId: input.operationId,
        },
      },
      old = await db.characterOperation.findUnique({ where: key });
    if (old) {
      if ((old.result as { cancelled?: boolean } | null)?.cancelled)
        throw new HttpError("Rolagem encerrada pelo Mestre.", 409, "CONFLICT");
      if (
        old.type !== "bard-roll-decision" ||
        old.requestFingerprint !== fingerprint
      )
        throw new HttpError(
          "Chave reutilizada.",
          409,
          "IDEMPOTENCY_KEY_REUSED",
        );
      return {
        ...(old.result as unknown as {
          roll: DiceRollDto;
          finished: boolean;
          combatId: string | null;
          specialPublication?: import("../dice/bard-special-saves.js").SpecialSavePublication;
        }),
        replayed: true,
      };
    }
    const state = mechanicalStateOf(row.mechanicalState),
      b = bardStateOf(state.bard),
      pending = b.pendingRoll;
    if (!pending || row.version !== input.expectedVersion)
      throw new HttpError("A rolagem ou ficha mudou.", 409, "CONFLICT");
    if (pending.phase === "save-adjudication") {
      if (actor.role !== "MASTER") throw new HttpError("Apenas o Mestre adjudica a salvaguarda.", 403);
      if (!input.adjudication || input.use || input.pendingId !== pending.id || !pending.freeSaveAbility)
        throw new HttpError("Informe o resultado desta salvaguarda.", 409, "CONFLICT");
    } else if (input.adjudication) {
      throw new HttpError("A salvaguarda não aguarda adjudicação.", 409, "CONFLICT");
    }
    const sameContext = pending.signature === bardRollSignature(row);
    if (input.use && !sameContext)
      throw new HttpError(
        "O contexto mudou. Continue sem usar ou peça ao Mestre para encerrar.",
        409,
        "CONFLICT",
      );
    let roll = { ...(pending.roll as DiceRollDto) };
    if (input.use) {
      if (pending.phase === "inspiration") {
        if (!pending.effectId) throw new HttpError("Dado indisponível.", 409);
        roll = await consumeInspirationForRoll(
          db,
          row.id,
          row.version,
          pending.effectId,
          roll,
        );
      } else if (pending.phase === "indomitable") {
        if (!pending.resolution && !pending.freeSaveAbility)
          throw new HttpError("Indomável indisponível.", 409, "INDOMITABLE_UNAVAILABLE");
        const resolution = pending.resolution;
        const entity = { kind: "character" as const, id: row.id };
        const novo = await rerollIndomitable(db, row,
          { userId: actor.userId, username: actor.username, displayName: actor.username, role: actor.role },
          resolution ? {
            kind: resolution.kind === "death" ? "death-save" : "concentration", entity,
            dice: [{ sides: 20 }],
            ...(resolution.kind === "concentration" ? { pendingConcentrationSaveId: resolution.pendingId } : {}),
          } : {
            kind: "save", entity, ability: pending.freeSaveAbility!, dice: [{ sides: 20 }],
            bonus: await savingThrowBonus(entity, pending.freeSaveAbility!, db),
            advantage: roll.advantage, disadvantage: roll.disadvantage,
            label: roll.label,
          },
        );
        roll = { ...novo, id: roll.id, clientId: roll.clientId, label: `${roll.label} · Indomável` };
      } else {
        if (!hasPeerless(row))
          throw new HttpError("Perícia Inigualável indisponível.", 409);
        const die = await spendBardDie(db, row.id, row.version);
        roll = withPostRollDie(roll, {
          ...die,
          sign: 1,
          label: "Perícia Inigualável",
        });
      }
    }
    const fresh = await db.character.findUniqueOrThrow({
      where: { id: row.id },
    });
    const pericia =
      sameContext && pending.context!=='save' && pending.phase === "inspiration" && hasPeerless(fresh);
    const especial = await import("../dice/bard-special-saves.js");
    const indomavel = sameContext && pending.phase === "inspiration" && pending.resolution &&
      indomitableResource(fresh) &&
      await especial.failedSpecialSave(db, { kind: "character", id: row.id }, pending.resolution, roll);
    const adjudicar = pending.phase === "inspiration" && !!pending.freeSaveAbility;
    const falhaAdjudicada = sameContext && input.adjudication === "failure" && !!indomitableResource(fresh);
    const next = Boolean(pericia || indomavel || adjudicar || falhaAdjudicada);
    if (next) {
      pending.phase = indomavel || falhaAdjudicada ? "indomitable" : adjudicar ? "save-adjudication" : "peerless";
      pending.effectId = null;
      pending.roll = indomavel ? especial.markIndomitablePending(roll) : {
        ...roll,
        inspirationPending: false,
        peerlessPending: pending.phase === "peerless",
      };
      pending.signature = bardRollSignature(fresh);
      b.pendingRoll = pending;
    } else {
      b.pendingRoll = null;
      roll = {
        ...roll,
        inspirationPending: false,
        peerlessPending: false,
        peerlessQueued: false,
        bardRollPending: false,
      };
      if (
        pending.context === "initiative" &&
        pending.combatId &&
        pending.combatantId
      ) {
        const { finishBardInitiative } = await import(
          "../combat/combat.service.js"
        );
        await finishBardInitiative(
          db,
          pending.combatId,
          pending.combatantId,
          roll.total,
          roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value ?? 0,
        );
      }
    }
    const finalState = mechanicalStateOf(fresh.mechanicalState);
    finalState.bard = b;
    const changed = await db.character.updateMany({
      where: { id: row.id, version: fresh.version },
      data: {
        mechanicalState: finalState as unknown as Prisma.InputJsonValue,
        version: { increment: 1 },
      },
    });
    if (!changed.count) throw new HttpError("A ficha mudou.", 409, "CONFLICT");
    let specialPublication: import('../dice/bard-special-saves.js').SpecialSavePublication | undefined;
    if(!next && pending.resolution){const final=await(await import('../dice/bard-special-saves.js')).finishSpecialBardSave(db,{kind:'character',id:row.id},pending.resolution,roll,{userId:actor.userId,username:actor.username,displayName:actor.username,role:actor.role});roll=final.roll;specialPublication=final.publication;}
    const snapshot = {
      ...(specialPublication?{specialPublication}:{}),
      roll: next ? (pending.roll as DiceRollDto) : roll,
      finished: !next,
      combatId: pending.combatId,
      signature:bardRollSignature(fresh),
    };
    await db.characterOperation.create({
      data: {
        characterId: row.id,
        operationId: input.operationId,
        type: "bard-roll-decision",
        requestFingerprint: fingerprint,
        result: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    if(!next || indomavel){const receipts=await db.mechanicalOperation.findMany({where:{entityKind:'character',entityId:row.id,snapshot:{path:['roll','id'],equals:roll.id}}});for(const receipt of receipts)await db.mechanicalOperation.update({where:{id:receipt.id},data:{snapshot:{...(receipt.snapshot as object),roll:snapshot.roll,signature:await (await import('../dice/bard-free-rolls.js')).bardEntitySignature(db,{kind:'character',id:row.id})} as unknown as Prisma.InputJsonValue}});}
    if (!next || pending.freeSaveAbility) {
      const prior = await db.characterOperation.findMany({
        where: {
          characterId: row.id,
          type: { in: ["bard-roll-start", "bard-roll-decision"] },
          result: { path: ["roll", "id"], equals: roll.id },
        },
      });
      for (const receipt of prior)
        await db.characterOperation.update({
          where: { id: receipt.id },
          data: {
            result: {
              ...(receipt.result as object),
              ...snapshot,
            } as unknown as Prisma.InputJsonValue,
          },
        });
    }
    return { ...snapshot, replayed: false };
  });
  if (!result.replayed) {
    const { publishCharacter, finalizeInitiative } = await import(
      "../combat/combat.service.js"
    );
    await publishCharacter(seed.id);
    if (result.finished) {
      if(result.specialPublication)await(await import('../dice/bard-special-saves.js')).publishSpecialBardSave({userId:actor.userId,username:actor.username,displayName:actor.username,role:actor.role},result.specialPublication);
      if (result.combatId)
        await finalizeInitiative(result.combatId, actor.role);
      const { publishFinalRequestedRoll } = await import(
        "../dice/dice.service.js"
      );
      if(!result.specialPublication?.cancelled)publishFinalRequestedRoll(result.roll);
    }
  }
  return result;
}

/** Inspiração pós-d20 nos finalizadores canônicos de Concentração e morte. */
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import {
  mechanicalStateOf,
  type MechanicalEntity,
} from "../shared/conditions.js";
import { bardStateOf } from "../shared/bard-state.js";
import { BARDIC_INSPIRATION_IDS } from "../effects/definitions/bardic-inspiration.js";
import { loadEntity } from "../mechanical/mechanical.service.js";
import {
  loadConcentrationTarget,
  resolveConcentrationSave,
} from "../concentration/concentration.service.js";
import {
  applyDeathSave,
  publishDeathSaveState,
  deathSaveAvailability,
} from "../death/death.service.js";
import { appendCombatJournal } from "../combat/combat-journal.js";
import { restoreTurnEconomyAfterRevival } from "../combat/combat.service.js";
import { publishEffects } from "../effects/effects.service.js";
import { bardRollSignature, stageBardRoll } from "../characters/bard-rolls.js";
import { indomitableResource } from "../characters/indomitable.service.js";
import {
  bardEntitySignature,
  lockBardEntity,
  writeBardState,
} from "./bard-free-rolls.js";
import { deathSavePresentationOf } from "./death-save-presentation.js";
import type { DiceActor } from "./dice.service.js";
import type { TableRollInput } from "./dice.schema.js";
import type { DiceRollDto } from "./dice.dto.js";
type Pending = NonNullable<ReturnType<typeof bardStateOf>["pendingRoll"]>;
type Resolution = NonNullable<Pending["resolution"]>;

export async function failedSpecialSave(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
  resolution: Resolution,
  roll: DiceRollDto,
): Promise<boolean> {
  if (roll.autoFail || roll.isPrivate) return false;
  const natural = roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value;
  if (natural === undefined) return false;
  if (resolution.kind === 'death') return natural !== 20 && (natural === 1 || roll.total < 10);
  const target = await loadConcentrationTarget(entity, db);
  const pending = target.state.pendingConcentrationSaves.find((item) => item.id === resolution.pendingId);
  return !!pending && roll.total < pending.dc;
}

export function markIndomitablePending(roll: DiceRollDto): DiceRollDto {
  return {
    ...roll, label: roll.kind === 'death-save' ? 'Teste contra a Morte' : 'Salvaguarda de Concentração',
    bardRollPending: true, inspirationPending: false,
  };
}
export type SpecialSavePublication = {
  entity: MechanicalEntity;
  combatId: string | null;
  kind: "concentration" | "death";
  endedTargets: MechanicalEntity[];
  revived: boolean;
  cancelled?: boolean;
};
export async function finishSpecialBardSave(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
  resolution: Resolution,
  roll: DiceRollDto,
  actor: DiceActor,
) {
  const loaded = await loadEntity(entity, db),
    combatId = loaded.combat?.id ?? null;
  let publication: SpecialSavePublication = {
    entity,
    combatId,
    kind: resolution.kind,
    endedTargets: [],
    revived: false,
  };
  if (resolution.kind === "concentration") {
    const target = await loadConcentrationTarget(entity, db),
      pending = target.state.pendingConcentrationSaves.find(
        (p) => p.id === resolution.pendingId,
      );
    if (!pending)
      return { roll, publication: { ...publication, cancelled: true } };
    const outcome = await resolveConcentrationSave(
      entity,
      pending.id,
      roll.total,
      db,
      actor.displayName,
    );
    publication.endedTargets = outcome.endedEffectTargets;
    if (combatId)
      await appendCombatJournal(
        {
          combatId,
          actorName: outcome.name,
          message: `CONCENTRAÇÃO ${outcome.label}: ${roll.autoFail ? "falha automática" : `${roll.total} vs CD ${pending.dc}`} — ${outcome.success ? "SUCESSO" : "FALHA; concentração encerrada"}.`,
          action: "concentration",
          private: roll.isPrivate,
        },
        db,
      );
  } else {
    if (
      !(
        await deathSaveAvailability(
          {
            userId: actor.userId,
            username: actor.displayName,
            role: actor.role,
          },
          entity,
          db,
        )
      ).available
    )
      return { roll, publication: { ...publication, cancelled: true } };
    const natural = roll.dice.find((d) => d.sides === 20 && !d.dropped)?.value;
    if (!natural)
      throw new HttpError("D20 original indisponível.", 409, "CONFLICT");
    const outcome = await applyDeathSave(
      { userId: actor.userId, username: actor.displayName, role: actor.role },
      entity,
      natural,
      { db, total: roll.total },
    );
    publication.revived = outcome.revived;
    roll = {
      ...roll,
      deathSaveState: {
        before: roll.deathSaveState!.before,
        after: deathSavePresentationOf(outcome),
      },
    };
  }
  return { roll, publication };
}
export async function publishSpecialBardSave(
  actor: DiceActor,
  publication: SpecialSavePublication,
) {
  if (publication.kind === "death") {
    if (publication.revived)
      await restoreTurnEconomyAfterRevival(publication.entity);
    await publishDeathSaveState(
      { userId: actor.userId, username: actor.displayName, role: actor.role },
      publication.entity,
    );
  } else {
    if (publication.endedTargets.length)
      await publishEffects(publication.endedTargets);
    await (
      await import("./dice.service.js")
    ).publishConcentrationChange(
      actor,
      publication.entity,
      publication.combatId,
    );
  }
}
/** Guarda também o resultado sem Inspiração: retry nunca gera outro d20 ou veredito. */
export async function maybeSpecialBardSave(
  actor: DiceActor,
  input: TableRollInput,
  prepare: (canonical: TableRollInput) => Promise<DiceRollDto>,
) {
  if (
    !["concentration", "death-save"].includes(input.kind ?? "")
  )
    return null;
  const own = input.entity
    ? null
    : await prisma.character.findUnique({
        where: { userId: actor.userId },
        select: { id: true },
      });
  const seed = await loadEntity(
      input.entity ?? { kind: "character", id: own?.id ?? "" },
    ),
    entity = seed.entity;
  if (!input.clientId) {
    const row = entity.kind === 'character'
      ? await prisma.character.findUnique({ where: { id: entity.id } }) : null;
    if (row && (indomitableResource(row) || bardStateOf(mechanicalStateOf(row.mechanicalState).bard).pendingRoll))
      throw new HttpError('Informe a chave da rolagem.', 400, 'VALIDATION_ERROR');
    return null;
  }
  if (actor.role !== "MASTER" && seed.ownerUserId !== actor.userId)
    throw new HttpError(
      "Esta salvaguarda não pertence a você.",
      403,
      "FORBIDDEN",
    );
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
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        kind: "bard-special-start",
        actor: actor.userId,
        input,
      }),
    )
    .digest("hex");
  const result = await prisma.$transaction(
    async (db) => {
      if (seed.combat)
        await db.$queryRaw`SELECT id FROM combats WHERE id=${seed.combat.id} FOR UPDATE`;
      await lockBardEntity(db, entity);
      const key = {
          entityKind_entityId_operationId: {
            entityKind: entity.kind,
            entityId: entity.id,
            operationId: "bard-special:" + input.clientId,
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
          ...(old.snapshot as unknown as {
            roll: DiceRollDto;
            publication?: SpecialSavePublication;
          }),
          replayed: true,
        };
      }
      const loaded = await loadEntity(entity, db);
      if (bardStateOf(loaded.state.bard).pendingRoll)
        throw new HttpError(
          "Conclua a decisão anterior.",
          409,
          "BARD_ROLL_PENDING",
        );
      const original = await prepare({ ...input, entity });
      const resolution: Resolution =
        input.kind === "concentration"
          ? {
              kind: "concentration",
              pendingId: input.pendingConcentrationSaveId!,
            }
          : { kind: "death" };
      const natural = original.dice.find(
        (d) => d.sides === 20 && !d.dropped,
      )?.value;
      // 1 e 20 naturais têm desfechos fixos na morte; gastar Inspiração não os altera.
      const held =
        !original.autoFail &&
        !(resolution.kind === "death" && (natural === 1 || natural === 20))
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
      let roll = original,
        publication: SpecialSavePublication | undefined;
      if (held) {
        if (entity.kind === "character") {
          const row = await db.character.findUniqueOrThrow({
            where: { id: entity.id },
          });
          roll = (await stageBardRoll(
            db,
            row,
            original,
            "save",
            loaded.combat?.id ?? null,
            loaded.combat?.combatantId ?? null,
          ))!;
          if (!roll)
            throw new HttpError(
              "A decisão não pôde ser aberta.",
              409,
              "CONFLICT",
            );
          const fresh = await loadEntity(entity, db),
            state = mechanicalStateOf(fresh.state),
            bard = bardStateOf(state.bard);
          bard.pendingRoll!.resolution = resolution;
          state.bard = bard;
          await writeBardState(db, fresh, state);
        } else {
          roll = {
            ...original,
            bardRollPending: true,
            inspirationPending: true,
          };
          const state = mechanicalStateOf(loaded.state);
          state.bard = {
            ...bardStateOf(state.bard),
            pendingRoll: {
              id: randomUUID(),
              context: "save",
              phase: "inspiration",
              effectId: held.id,
              signature: await bardEntitySignature(db, entity),
              roll,
              resolution,
              combatId: loaded.combat?.id ?? null,
              combatantId: loaded.combat?.combatantId ?? null,
            },
          };
          await writeBardState(db, loaded, state);
        }
      } else if (entity.kind === 'character' && await failedSpecialSave(db, entity, resolution, roll)) {
        const row = await db.character.findUniqueOrThrow({ where: { id: entity.id } });
        if (indomitableResource(row)) {
          roll = markIndomitablePending(roll);
          const state = mechanicalStateOf(loaded.state);
          state.bard = {
            ...bardStateOf(state.bard),
            pendingRoll: {
              id: randomUUID(), context: 'save', phase: 'indomitable', effectId: null,
              signature: bardRollSignature(row), roll, resolution,
              combatId: loaded.combat?.id ?? null, combatantId: loaded.combat?.combatantId ?? null,
            },
          };
          await writeBardState(db, loaded, state);
        }
      }
      if (!held && !roll.bardRollPending) {
        const final = await finishSpecialBardSave(
          db,
          entity,
          resolution,
          roll,
          actor,
        );
        roll = final.roll;
        publication = final.publication;
      }
      const snapshot = {
        kind: "bard-special-start",
        roll,
        ...(publication ? { publication } : {}),
      };
      await db.mechanicalOperation.create({
        data: {
          entityKind: entity.kind,
          entityId: entity.id,
          operationId: key.entityKind_entityId_operationId.operationId,
          fingerprint,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return { roll, publication, replayed: false };
    },
    { timeout: 15000 },
  );
  if (!result.replayed) {
    await publishEffects([entity]);
    if (result.publication) {
      await publishSpecialBardSave(actor, result.publication);
      if (!result.publication.cancelled)
        (await import("./dice.service.js")).publishFinalRequestedRoll(
          result.roll,
        );
    }
  }
  return result;
}

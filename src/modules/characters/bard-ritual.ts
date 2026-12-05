import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import type { Character, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { bardStateOf } from "../shared/bard-state.js";
import {
  mechanicalStateOf,
  deriveConditionEffects,
} from "../shared/conditions.js";
import { getSpell } from "../shared/spells/index.js";
import { loadRepertoire } from "../spells/execution/spell-repertoire.service.js";
import {
  resolveSpellComponents,
  assertSpellComponents,
  consumeSpellComponents,
} from "../spells/execution/spell-components.service.js";
import { loadEntity } from "../mechanical/mechanical.service.js";
import {
  castingTurnContext,
  commitCastingEconomy,
} from "../spells/execution/spell-casting-economy.js";
import {
  endEffectsForConcentration,
  publishEffects,
} from "../effects/effects.service.js";
import {
  publishCharacter,
  refreshCombatForEffects,
} from "../combat/combat.service.js";
import { appendCombatJournal } from "../combat/combat-journal.js";
import { assertNoPendingWeapon } from "../combat/weapon-inspiration.js";
import { toSheetDto } from "./characters.service.js";
type Actor = { userId: string; username: string; role: "MASTER" | "PLAYER" };
export const bardRitualSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    expectedCombatVersion: z.number().int().nonnegative().nullable(),
    operationId: z.string().uuid(),
    action: z.enum(["start", "continue", "complete", "end"]),
    spellId: z.string().optional(),
    elapsedConfirmed: z.boolean().optional(),
  })
  .strict();
/** PHB: dez minutos adicionais, com Ação em cada turno durante a conjuração. */
export function ritualRequiredTurns(
  spell: NonNullable<ReturnType<typeof getSpell>>,
) {
  const amount = Number.parseInt(spell.castingTime, 10) || 1;
  return (
    100 +
    (spell.castingTimeKind === "minute"
      ? amount * 10
      : spell.castingTimeKind === "hour"
        ? amount * 600
        : 1)
  );
}
async function knownRitual(
  db: Prisma.TransactionClient,
  id: string,
  spellId: string,
) {
  const book = await loadRepertoire({ kind: "character", id }, db),
    view = book.views.find(
      (v) => v.source.kind === "class" && v.source.id === "bard",
    ),
    spell = getSpell(spellId),
    known = view?.rows.find(
      (r) => r.spellId === spellId && r.known && r.onSourceList,
    );
  if (!view || !known || !spell?.ritual || spell.level > view.maxSpellLevel)
    throw new HttpError(
      "Escolha um ritual conhecido pela fonte Bardo.",
      409,
      "BARD_RITUAL_UNAVAILABLE",
    );
  return { spell, source: view.source };
}
export async function bardRitualOptions(row: Character) {
  const book = await loadRepertoire({ kind: "character", id: row.id }),
    view = book.views.find(
      (v) => v.source.kind === "class" && v.source.id === "bard",
    ),
    state = mechanicalStateOf(row.mechanicalState),
    ritual = bardStateOf(state.bard).ritual;
  return {
    known: (view?.rows ?? [])
      .filter(
        (r) =>
          r.known &&
          r.onSourceList &&
          r.level <= view!.maxSpellLevel &&
          getSpell(r.spellId)?.ritual,
      )
      .map((r) => ({
        id: r.spellId,
        name: r.name,
        castingTime: getSpell(r.spellId)!.castingTime,
        description: getSpell(r.spellId)!.description,
      })),
    current: ritual
      ? {
          ...ritual,
          name: getSpell(ritual.spellId)?.namePt ?? ritual.spellId,
          interrupted:
            ritual.status === "casting" &&
            state.concentration?.sourceId !== `bard:ritual:${ritual.id}`,
          requiredTurns: ritualRequiredTurns(getSpell(ritual.spellId)!),
        }
      : null,
  };
}
/** Anúncio/conclusão assistida, com componentes e Concentração canônicos. Não simula o efeito narrativo. */
export async function useBardRitual(
  actor: Actor,
  input: z.infer<typeof bardRitualSchema>,
  targetId?: string,
) {
  if (targetId && actor.role !== "MASTER")
    throw new HttpError(
      "Somente o Mestre administra outra ficha.",
      403,
      "FORBIDDEN",
    );
  const seed = await prisma.character.findFirst({
    where: targetId ? { id: targetId } : { userId: actor.userId },
  });
  if (!seed) throw new HttpError("Ficha não encontrada.", 404);
  const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          ...input,
          expectedVersion: undefined,
          expectedCombatVersion: undefined,
          actor: actor.userId,
          characterId: seed.id,
        }),
      )
      .digest("hex"),
    key = {
      characterId_operationId: {
        characterId: seed.id,
        operationId: input.operationId,
      },
    };
  const replay = (old: {
    type: string;
    requestFingerprint: string;
    result: unknown;
  }) => {
    if (old.type !== "bard-ritual" || old.requestFingerprint !== fingerprint)
      throw new HttpError("Chave reutilizada.", 409, "IDEMPOTENCY_KEY_REUSED");
    return { ...(old.result as object), replayed: true };
  };
  const previous = await prisma.characterOperation.findUnique({ where: key });
  if (previous) return replay(previous);
  const outer = await loadEntity({ kind: "character", id: seed.id });
  const result = await prisma.$transaction(async (db) => {
    if (outer.combat)
      await db.$queryRaw`SELECT id FROM combats WHERE id=${outer.combat.id} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM characters WHERE id=${seed.id} FOR UPDATE`;
    const old = await db.characterOperation.findUnique({ where: key });
    if (old) return replay(old);
    let row = await db.character.findUniqueOrThrow({ where: { id: seed.id } });
    if (row.version !== input.expectedVersion || !row.creationFinalized)
      throw new HttpError(
        "A ficha mudou ou ainda está em criação.",
        409,
        "CONFLICT",
      );
    const loaded = await loadEntity({ kind: "character", id: row.id }, db),
      state = mechanicalStateOf(row.mechanicalState),
      b = bardStateOf(state.bard);
    if (loaded.combat) {
      if (
        outer.combat?.id !== loaded.combat.id ||
        input.expectedCombatVersion !== loaded.combat.version
      )
        throw new HttpError("O combate mudou.", 409, "CONFLICT");
      await assertNoPendingWeapon(db, loaded.combat.id);
    } else if (input.expectedCombatVersion !== null)
      throw new HttpError("O contexto de combate mudou.", 409, "CONFLICT");
    if (input.action === "complete" && actor.role !== "MASTER")
      throw new HttpError(
        "O Mestre confirma tempo e conclusão do ritual.",
        403,
        "FORBIDDEN",
      );
    if (
      input.action === "start" ||
      input.action === "continue" ||
      input.action === "complete"
    ) {
      if (
        row.hpCurrent <= 0 ||
        deriveConditionEffects(state).incapacitated ||
        b.soundBlocked
      )
        throw new HttpError(
          "O Bardo não pode conjurar neste estado.",
          409,
          "FEATURE_INCAPACITATED",
        );
    }
    if (input.action === "start") {
      if (!input.spellId)
        throw new HttpError("Escolha um ritual.", 400, "VALIDATION_ERROR");
      if (
        b.ritual?.status === "casting" &&
        state.concentration?.sourceId === `bard:ritual:${b.ritual.id}`
      )
        throw new HttpError(
          "Encerre o ritual atual.",
          409,
          "FEATURE_ALREADY_ACTIVE",
        );
      const { spell, source } = await knownRitual(db, row.id, input.spellId);
      assertSpellComponents(
        await resolveSpellComponents({
          db,
          entity: loaded.entity,
          spell,
          source,
        }),
      );
      const turn = await castingTurnContext(db, loaded);
      if (loaded.combat) {
        if (loaded.combat.status !== "ACTIVE" || !turn?.isCasterTurn)
          throw new HttpError("Aguarde seu turno.", 409, "FEATURE_OUT_OF_TURN");
        await commitCastingEconomy(db, turn, "action");
      }
      if (state.concentration)
        await endEffectsForConcentration(state.concentration, db, {
          entity: loaded.entity,
          state,
        });
      b.ritual = {
        id: randomUUID(),
        spellId: spell.id,
        status: "casting",
        steps: turn ? 1 : 0,
        combatId: loaded.combat?.id ?? null,
        lastSequence: turn?.turnSequence ?? -1,
      };
      state.concentration = {
        id: randomUUID(),
        label: `Ritual: ${spell.namePt}`.slice(0, 80),
        sourceType: "feature",
        sourceId: `bard:ritual:${b.ritual.id}`,
        visibility: "public",
        startedAt: new Date().toISOString(),
        startedBy: actor.userId,
      };
      state.pendingConcentrationSaves = [];
    } else if (input.action === "continue") {
      const r = b.ritual;
      if (
        !r ||
        r.status !== "casting" ||
        state.concentration?.sourceId !== `bard:ritual:${r.id}`
      )
        throw new HttpError(
          "O ritual foi interrompido.",
          409,
          "CONCENTRATION_CHANGED",
        );
      const { spell, source } = await knownRitual(db, row.id, r.spellId);
      assertSpellComponents(
        await resolveSpellComponents({
          db,
          entity: loaded.entity,
          spell,
          source,
        }),
      );
      const turn = await castingTurnContext(db, loaded);
      if (
        !loaded.combat ||
        !turn?.isCasterTurn ||
        loaded.combat.status !== "ACTIVE"
      )
        throw new HttpError(
          "Continuar com Ação exige seu turno em combate.",
          409,
          "FEATURE_OUT_OF_TURN",
        );
      if (
        r.combatId === loaded.combat.id &&
        r.lastSequence === turn.turnSequence
      )
        throw new HttpError(
          "A Ação deste turno já foi registrada.",
          409,
          "RITUAL_ACTION_ALREADY_SPENT",
        );
      await commitCastingEconomy(db, turn, "action");
      if (r.combatId !== loaded.combat.id) r.steps = 0;
      r.combatId = loaded.combat.id;
      r.lastSequence = turn.turnSequence;
      r.steps++;
    } else if (input.action === "complete") {
      const r = b.ritual;
      if (
        !r ||
        r.status !== "casting" ||
        state.concentration?.sourceId !== `bard:ritual:${r.id}`
      )
        throw new HttpError(
          "Não existe ritual concentrado aguardando conclusão.",
          409,
          "CONCENTRATION_CHANGED",
        );
      const { spell, source } = await knownRitual(db, row.id, r.spellId);
      if (
        !input.elapsedConfirmed ||
        (loaded.combat &&
          (r.combatId !== loaded.combat.id ||
            r.steps < ritualRequiredTurns(spell)))
      )
        throw new HttpError(
          "Confirme o tempo total; em combate é necessária uma Ação em cada turno da conjuração.",
          409,
          "RITUAL_TIME_REQUIRED",
        );
      if (state.pendingConcentrationSaves?.length)
        throw new HttpError(
          "Resolva a salvaguarda de Concentração antes de concluir.",
          409,
          "CONCENTRATION_SAVE_PENDING",
        );
      const plan = await resolveSpellComponents({
        db,
        entity: loaded.entity,
        spell,
        source,
      });
      assertSpellComponents(plan);
      await consumeSpellComponents(plan, loaded.entity, db);
      r.status = "active";
      if (spell.concentration)
        state.concentration = {
          ...state.concentration,
          label: spell.namePt.slice(0, 80),
          sourceType: "spell",
          sourceId: `bard:ritual-effect:${r.id}`,
        };
      else {
        state.concentration = null;
        state.pendingConcentrationSaves = [];
      }
    } else {
      const r = b.ritual;
      if (
        r &&
        state.concentration?.sourceId?.startsWith("bard:ritual") &&
        state.concentration.sourceId.endsWith(r.id)
      ) {
        await endEffectsForConcentration(state.concentration, db, {
          entity: loaded.entity,
          state,
        });
        state.concentration = null;
        state.pendingConcentrationSaves = [];
      }
      b.ritual = null;
    }
    state.bard = b;
    row = await db.character.findUniqueOrThrow({ where: { id: row.id } });
    const changed = await db.character.updateMany({
      where: { id: row.id, version: row.version },
      data: {
        mechanicalState: state as unknown as Prisma.InputJsonValue,
        version: { increment: 1 },
      },
    });
    if (!changed.count) throw new HttpError("A ficha mudou.", 409, "CONFLICT");
    if (loaded.combat) {
      await db.combat.update({
        where: { id: loaded.combat.id },
        data: { version: { increment: 1 } },
      });
      await appendCombatJournal(
        {
          combatId: loaded.combat.id,
          actorName: row.name,
          action: "bard-ritual",
          message:
            input.action === "complete"
              ? "Ritual concluído pelo Mestre, sem espaço de magia; efeitos sob resolução assistida."
              : input.action === "end"
                ? "Ritual encerrado ou interrompido."
                : "Conjuração ritual: concentração e Ação do turno registradas.",
        },
        db,
      );
    }
    const fresh = await db.character.findUniqueOrThrow({
        where: { id: row.id },
      }),
      owner = await db.user.findUniqueOrThrow({ where: { id: row.userId } }),
      snapshot = {
        character: await toSheetDto(fresh, owner.username),
        assisted: true,
        replayed: false,
      };
    await db.characterOperation.create({
      data: {
        characterId: row.id,
        operationId: input.operationId,
        type: "bard-ritual",
        requestFingerprint: fingerprint,
        result: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    return snapshot;
  });
  if (!result.replayed) {
    await publishCharacter(seed.id);
    await publishEffects([{ kind: "character", id: seed.id }]);
    await refreshCombatForEffects();
  }
  return result;
}
/** Perder um turno de conjuração encerra a Concentração do rito, sem gastar espaço. */
export async function bardRitualTurnEnd(
  db: Prisma.TransactionClient,
  characterId: string,
  combatId: string,
) {
  const row = await db.character.findUniqueOrThrow({
      where: { id: characterId },
    }),
    state = mechanicalStateOf(row.mechanicalState),
    b = bardStateOf(state.bard),
    r = b.ritual;
  if (
    r?.status !== "casting" ||
    state.concentration?.sourceId !== `bard:ritual:${r.id}`
  )
    return false;
  const combat = await db.combat.findUniqueOrThrow({ where: { id: combatId } });
  if (r.combatId === combatId && r.lastSequence === combat.turnSequence)
    return false;
  await endEffectsForConcentration(state.concentration, db, {
    entity: { kind: "character", id: row.id },
    state,
  });
  state.concentration = null;
  state.pendingConcentrationSaves = [];
  b.ritual = null;
  state.bard = b;
  const changed = await db.character.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      mechanicalState: state as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new HttpError("O ritual mudou.", 409, "CONFLICT");
  await appendCombatJournal(
    {
      combatId,
      actorName: row.name,
      action: "bard-ritual",
      message:
        "Ritual interrompido: o turno terminou sem uma Ação dedicada à conjuração.",
    },
    db,
  );
  return true;
}

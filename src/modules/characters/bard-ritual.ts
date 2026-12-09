import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import type { Character, Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { bardStateOf } from "../shared/bard-state.js";
import { barbarianProfile } from "../shared/barbarian.js";
import {
  mechanicalStateOf,
  deriveConditionEffects,
} from "../shared/conditions.js";
import { segredosAntigos } from "../shared/warlock-tome.js";
import { getSpell } from "../shared/spells/index.js";
import { loadRepertoire } from "../spells/execution/spell-repertoire.service.js";
import {
  resolveSpellComponents,
  assertSpellComponents,
  consumeSpellComponents,
} from "../spells/execution/spell-components.service.js";
import { loadEntity } from "../mechanical/mechanical.service.js";
import { castingResourceRefSchema, eligibleCastingResources } from "../spells/execution/casting-resource.js";
import {
  castingResourcesForEntity, resolveCastingResource, spendCastingResource,
} from "../spells/execution/casting-resource.service.js";
import { normalizeClassEntries, normalizeClassState } from "../shared/classes.js";
import { FORMAS_FAMILIAR, NATUREZAS_FAMILIAR, formasFamiliar, naturezasFamiliar } from "../shared/warlock-familiar.js";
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
type FonteRitual = "bard" | "warlock" | "tome";
export const bardRitualSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    expectedCombatVersion: z.number().int().nonnegative().nullable(),
    operationId: z.string().uuid(),
    action: z.enum(["start", "continue", "complete", "end"]),
    spellId: z.string().optional(),
    elapsedConfirmed: z.boolean().optional(),
    formaFamiliar: z.enum(formasFamiliar).optional(),
    naturezaFamiliar: z.enum(naturezasFamiliar).optional(),
    localFamiliarConfirmado: z.literal(true).optional(),
    espacoFamiliar: castingResourceRefSchema.strict().optional(),
  })
  .strict();
/** PHB: dez minutos adicionais, com Ação em cada turno durante a conjuração. */
export function ritualRequiredTurns(
  spell: NonNullable<ReturnType<typeof getSpell>>,
  comEspaco = false,
) {
  const amount = Number.parseInt(spell.castingTime, 10) || 1;
  return (
    (comEspaco ? 0 : 100) +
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
  fonte: FonteRitual,
) {
  if (fonte === "warlock") {
    const bruxo = await db.character.findUniqueOrThrow({where:{id},select:{classes:true,classState:true}});
    if (spellId !== "find-familiar" || !temPactoDaCorrente(bruxo)) {
      throw new HttpError("Escolha Encontrar Familiar pelo Pacto da Corrente.", 409, "WARLOCK_RITUAL_UNAVAILABLE");
    }
    return { spell: getSpell(spellId)!, source: { kind: "class" as const, id: "warlock", label: "Bruxo", ability: "charisma" as const } };
  }
  if (fonte === "tome") {
    const bruxo = await db.character.findUniqueOrThrow({where:{id},select:{classes:true,classState:true,inventory:true}});
    const segredos = segredosAntigos(bruxo);
    const spell = segredos?.conhecidos.find(magia => magia.id === spellId);
    if (!segredos?.presente || !spell) {
      throw new HttpError("Escolha um ritual inscrito no seu Livro das Sombras.", 409, "TOME_RITUAL_UNAVAILABLE");
    }
    return { spell, source: { kind: "class" as const, id: "warlock", label: "Bruxo", ability: "charisma" as const } };
  }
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
    current: ritual && !ritual.fonte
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

function temPactoDaCorrente(row: { classes: unknown; classState: unknown }): boolean {
  const bruxo = normalizeClassEntries(row.classes).find(classe => classe.classKey === "warlock");
  return !!bruxo && bruxo.level >= 3 &&
    normalizeClassState(row.classState).choices["pact-boon"]?.includes("chain") === true;
}

export async function rituaisDoGrimorioOptions(actor: Actor, targetId?: string) {
  if (targetId && actor.role !== "MASTER") throw new HttpError("Somente o Mestre administra outra ficha.", 403, "FORBIDDEN");
  const ficha = await prisma.character.findUnique({ where: targetId ? { id: targetId } : { userId: actor.userId } });
  const segredos = ficha && segredosAntigos(ficha);
  if (!ficha || !segredos) throw new HttpError("Livro dos Segredos Antigos indisponível.", 404, "FEATURE_NOT_AVAILABLE");
  const estado = mechanicalStateOf(ficha.mechanicalState);
  const ritual = bardStateOf(estado.bard).ritual;
  const magia = ritual?.fonte === "tome" ? getSpell(ritual.spellId) : null;
  const entidade = await loadEntity({ kind: "character", id: ficha.id });
  return {
    version: ficha.version,
    combatVersion: entidade.combat?.version ?? null,
    known: (segredos.presente ? segredos.conhecidos : []).map(magia => ({
      id: magia.id, name: magia.namePt, castingTime: magia.castingTime, description: magia.description,
    })),
    current: ritual && magia ? {
      ...ritual, name: magia.namePt, requiredTurns: ritualRequiredTurns(magia),
      interrupted: ritual.status === "casting" &&
        (!segredos.presente || estado.concentration?.sourceId !== `tome:ritual:${ritual.id}`),
    } : null,
  };
}

export async function pactoDaCorrenteOptions(actor: Actor, targetId?: string) {
  if (targetId && actor.role !== "MASTER") throw new HttpError("Somente o Mestre administra outra ficha.", 403, "FORBIDDEN");
  const ficha = await prisma.character.findUnique({ where: targetId ? { id: targetId } : { userId: actor.userId } });
  if (!ficha || !temPactoDaCorrente(ficha)) throw new HttpError("Pacto da Corrente indisponível.", 404, "FEATURE_NOT_AVAILABLE");
  const estado = mechanicalStateOf(ficha.mechanicalState);
  const ritual = bardStateOf(estado.bard).ritual;
  const magia = getSpell("find-familiar")!;
  const entidade = await loadEntity({ kind: "character", id: ficha.id });
  const espacos = eligibleCastingResources(await castingResourcesForEntity(entidade.entity), magia.level);
  return {
    version: ficha.version,
    combatVersion: entidade.combat?.version ?? null,
    familiar: estado.familiarDoBruxo ? {
      ...estado.familiarDoBruxo, nome: FORMAS_FAMILIAR[estado.familiarDoBruxo.forma],
      naturezaNome: NATUREZAS_FAMILIAR[estado.familiarDoBruxo.natureza],
    } : null,
    formas: formasFamiliar.map(key => ({ key, nome: FORMAS_FAMILIAR[key] })),
    naturezas: naturezasFamiliar.map(key => ({ key, nome: NATUREZAS_FAMILIAR[key] })),
    ritual: {
      espacos,
      known: [{ id: magia.id, name: magia.namePt, castingTime: magia.castingTime, description: magia.description }],
      current: ritual?.fonte === "warlock" ? {
        ...ritual, name: magia.namePt, requiredTurns: ritualRequiredTurns(magia, Boolean(ritual.espacoFamiliar)),
        interrupted: ritual.status === "casting" && estado.concentration?.sourceId !== `warlock:ritual:${ritual.id}`,
      } : null,
    },
  };
}
/** Anúncio/conclusão assistida, com componentes e Concentração canônicos. Não simula o efeito narrativo. */
export async function useBardRitual(
  actor: Actor,
  input: z.infer<typeof bardRitualSchema>,
  targetId?: string,
  fonte: FonteRitual = "bard",
) {
  if (targetId && actor.role !== "MASTER")
    throw new HttpError(
      "Somente o Mestre administra outra ficha.",
      403,
      "FORBIDDEN",
    );
  if ((input.formaFamiliar || input.naturezaFamiliar || input.espacoFamiliar) && (fonte !== "warlock" || input.action !== "start")) {
    throw new HttpError("Informe forma, natureza e eventual espaço ao iniciar Encontrar Familiar.", 400, "VALIDATION_ERROR");
  }
  if (input.localFamiliarConfirmado && (fonte !== "warlock" || input.action !== "complete")) {
    throw new HttpError("Confirme o local ao concluir Encontrar Familiar.", 400, "VALIDATION_ERROR");
  }
  const tipo = `${fonte}-ritual`;
  const prefixo = `${fonte}:ritual`;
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
    if (old.type !== tipo || old.requestFingerprint !== fingerprint)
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
    if (input.action !== "start" && b.ritual && (b.ritual.fonte ?? "bard") !== fonte) {
      throw new HttpError("Este ritual pertence a outra fonte de conjuração.", 409, "CONFLICT");
    }
    if (fonte === "warlock" && !temPactoDaCorrente(row) && input.action !== "end") {
      throw new HttpError("Pacto da Corrente indisponível.", 409, "WARLOCK_RITUAL_UNAVAILABLE");
    }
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
          "O personagem não pode conjurar neste estado.",
          409,
          "FEATURE_INCAPACITATED",
        );
      if (fonte !== "bard" && barbarianProfile(row).rage)
        throw new HttpError("Não é possível conjurar durante a Fúria.", 409, "SPELL_RAGING");
    }
    if (input.action === "start") {
      if (!input.spellId)
        throw new HttpError("Escolha um ritual.", 400, "VALIDATION_ERROR");
      if (
        b.ritual?.status === "casting" &&
        state.concentration?.sourceId === `${b.ritual.fonte ?? "bard"}:ritual:${b.ritual.id}`
      )
        throw new HttpError(
          "Encerre o ritual atual.",
          409,
          "FEATURE_ALREADY_ACTIVE",
        );
      if (fonte === "warlock" && (!input.formaFamiliar || !input.naturezaFamiliar)) {
        throw new HttpError("Escolha a forma e a natureza do familiar.", 400, "VALIDATION_ERROR");
      }
      const { spell, source } = await knownRitual(db, row.id, input.spellId, fonte);
      if (input.espacoFamiliar) await resolveCastingResource(loaded.entity, spell.level, input.espacoFamiliar, db);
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
        ...(fonte !== "bard" ? { fonte } : {}),
        ...(fonte === "warlock" ? { formaFamiliar: input.formaFamiliar, naturezaFamiliar: input.naturezaFamiliar } : {}),
        ...(input.espacoFamiliar ? { espacoFamiliar: input.espacoFamiliar } : {}),
      };
      state.concentration = {
        id: randomUUID(),
        label: `${input.espacoFamiliar ? "Conjuração" : "Ritual"}: ${spell.namePt}`.slice(0, 80),
        sourceType: "feature",
        sourceId: `${prefixo}:${b.ritual.id}`,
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
        state.concentration?.sourceId !== `${prefixo}:${r.id}`
      )
        throw new HttpError(
          "O ritual foi interrompido.",
          409,
          "CONCENTRATION_CHANGED",
        );
      const { spell, source } = await knownRitual(db, row.id, r.spellId, fonte);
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
        state.concentration?.sourceId !== `${prefixo}:${r.id}`
      )
        throw new HttpError(
          "Não existe ritual concentrado aguardando conclusão.",
          409,
          "CONCENTRATION_CHANGED",
        );
      const { spell, source } = await knownRitual(db, row.id, r.spellId, fonte);
      if (
        !input.elapsedConfirmed ||
        (loaded.combat &&
          (r.combatId !== loaded.combat.id ||
            r.steps < ritualRequiredTurns(spell, Boolean(r.espacoFamiliar))))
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
      if (fonte === "warlock" && !input.localFamiliarConfirmado) {
        throw new HttpError("Confirme um local desocupado a até 3 m do Bruxo.", 409, "FAMILIAR_LOCATION_REQUIRED");
      }
      if (fonte === "warlock" && loaded.combat && state.familiarDoBruxo && !state.familiarDoBruxo.perdido) {
        const unidades = await db.combatant.findMany({ where: { combatId: loaded.combat.id, ownerUserId: row.userId },
          select: { mechanicalState: true, hpCurrent: true } });
        if (unidades.some(unidade => (unidade.hpCurrent ?? 0) > 0 &&
            mechanicalStateOf(unidade.mechanicalState).familiarNoCombate?.id === state.familiarDoBruxo?.id)) {
          throw new HttpError("Retire o familiar do encontro antes de alterar a manifestação.", 409, "CHAIN_FAMILIAR_IN_COMBAT");
        }
      }
      const plan = await resolveSpellComponents({
        db,
        entity: loaded.entity,
        spell,
        source,
      });
      assertSpellComponents(plan);
      if (r.espacoFamiliar) {
        const espaco = await resolveCastingResource(loaded.entity, spell.level, r.espacoFamiliar, db);
        if (espaco) await spendCastingResource(loaded.entity, espaco, db);
      }
      await consumeSpellComponents(plan, loaded.entity, db);
      r.status = "active";
      if (fonte === "warlock" && r.formaFamiliar && r.naturezaFamiliar) {
        state.familiarDoBruxo = { id: state.familiarDoBruxo?.id ?? randomUUID(), manifestacao: r.id,
          forma: r.formaFamiliar, natureza: r.naturezaFamiliar };
      }
      if (spell.concentration)
        state.concentration = {
          ...state.concentration,
          label: spell.namePt.slice(0, 80),
          sourceType: "spell",
          sourceId: `${prefixo}-effect:${r.id}`,
        };
      else {
        state.concentration = null;
        state.pendingConcentrationSaves = [];
      }
    } else {
      const r = b.ritual;
      if (
        r &&
        state.concentration?.sourceId?.startsWith(prefixo) &&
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
          action: tipo,
          message:
            input.action === "complete"
              ? b.ritual?.espacoFamiliar
                ? "Encontrar Familiar concluído pelo Mestre com espaço de magia."
                : "Ritual concluído pelo Mestre, sem espaço de magia; efeitos sob resolução assistida."
              : input.action === "end"
                ? "Ritual encerrado ou interrompido."
                : "Concentração e Ação do turno registradas para a conjuração.",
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
        type: tipo,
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
    state.concentration?.sourceId !== `${r.fonte ?? "bard"}:ritual:${r.id}`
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
      action: `${r.fonte ?? "bard"}-ritual`,
      message:
        "Ritual interrompido: o turno terminou sem uma Ação dedicada à conjuração.",
    },
    db,
  );
  return true;
}

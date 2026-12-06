import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, Character } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../lib/http-error.js";
import { bardStateOf } from "../shared/bard-state.js";
import {
  deriveConditionEffects,
  mechanicalStateOf,
  entitySchema,
  type MechanicalEntity,
  type MechanicalState,
} from "../shared/conditions.js";
import {
  normalizeClassEntries,
  bardLevel,
  songOfRestDie,
} from "../shared/classes.js";
import { loadEntity } from "../mechanical/mechanical.service.js";
import {
  castingTurnContext,
  commitCastingEconomy,
} from "../spells/execution/spell-casting-economy.js";
import { endEffectInstances } from "../effects/effect-lifecycle.js";
import { publishEffects } from "../effects/effects.service.js";
import { findEffectDefinition } from "../effects/definitions/registry.js";
import { parseEffectConditions } from "../effects/effect-modifiers.js";
import {
  loadCombatById,
  publishCharacter,
  refreshCombatForEffects,
} from "../combat/combat.service.js";
import { assertNoPendingWeapon } from "../combat/weapon-inspiration.js";
import {
  combatSpatialIndex,
  evaluateEntityDistance,
} from "../combat/spatial/spatial-distance.service.js";
import { combatantsAreHostile } from "../combat/hostility.js";
import { toSheetDto } from "./characters.service.js";
export const COUNTERCHARM = "feature.bard.countercharm";
type Actor = { userId: string; username: string; role?: "MASTER" | "PLAYER" };
export const bardPerformanceSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    action: z.enum([
      "song-declare",
      "song-cancel",
      "song-listener",
      "counter-start",
      "counter-end",
      "counter-listener",
      "sound-block",
    ]),
    sessionId: z.string().optional(),
    listenerCharacterId: z.string().optional(),
    listenerVersion: z.number().int().nonnegative().optional(),
    target: entitySchema.optional(),
    applies: z.boolean().optional(),
  })
  .strict();
function level(row: Character) {
  return bardLevel(normalizeClassEntries(row.classes));
}
function ready(row: Character) {
  const s = mechanicalStateOf(row.mechanicalState);
  return (
    row.hpCurrent > 0 &&
    !deriveConditionEffects(s).incapacitated &&
    !bardStateOf(s.bard).soundBlocked
  );
}
/** O mesmo lifecycle de Effects encerra a apresentação; ela não usa Concentração. */
export async function interruptBardPerformance(
  db: Prisma.TransactionClient,
  entity: MechanicalEntity,
  state: MechanicalState,
) {
  if (
    entity.kind !== "character" ||
    !state.bard?.countercharm ||
    !deriveConditionEffects(state).incapacitated
  )
    return;
  await endEffectInstances(
    { id: state.bard.countercharm.effectId },
    "manual",
    db,
  );
  state.bard.countercharm = null;
  state.bard.counterListeners = [];
}
/** Duração especial até o fim do próximo turno do Bardo; replays da fronteira não contam duas vezes. */
export async function bardTurnEnd(
  db: Prisma.TransactionClient,
  characterId: string,
  combatId: string,
) {
  const ritualChanged=await (await import('./bard-ritual.js')).bardRitualTurnEnd(db,characterId,combatId);
  const row = await db.character.findUniqueOrThrow({
      where: { id: characterId },
    }),
    state = mechanicalStateOf(row.mechanicalState),
    b = bardStateOf(state.bard),
    c = b.countercharm;
  if (!c) return ritualChanged;
  if (c.combatId !== combatId) {
    c.combatId = combatId;
    c.remainingEnds = 1;
  }
  const combat = await db.combat.findUniqueOrThrow({
    where: { id: combatId },
    select: { turnSequence: true },
  });
  if (c.lastSequence === combat.turnSequence) return ritualChanged;
  c.lastSequence = combat.turnSequence;
  c.remainingEnds--;
  if (c.remainingEnds <= 0 || !ready(row)) {
    await endEffectInstances({ id: c.effectId }, "duration-expired", db);
    b.countercharm = null;
    b.counterListeners = [];
  }
  state.bard = b;
  const written = await db.character.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      mechanicalState: state as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!written.count)
    throw new HttpError("A apresentação mudou.", 409, "CONFLICT");
  return true;
}
async function listenerFacts(
  db: Prisma.TransactionClient,
  source: Character,
  target: MechanicalEntity,
) {
  const a = await loadEntity({ kind: "character", id: source.id }, db),
    t = await loadEntity(target, db),
    senses = deriveConditionEffects(t.state);
  let distance: number | null = null,
    hostile = false,
    positions: unknown = null;
  if (a.combat && t.combat && a.combat.id === t.combat.id) {
    const combat = await loadCombatById(a.combat.id, db),
      src = combat.combatants.find((u) => u.id === a.combat!.combatantId)!,
      dst = combat.combatants.find((u) => u.id === t.combat!.combatantId)!;
    const d = evaluateEntityDistance(
      combatSpatialIndex(combat),
      { kind: "combatant", id: src.id },
      { kind: "combatant", id: dst.id },
    );
    distance = d.status === "known" ? d.distanceFeet : null;
    hostile = combatantsAreHostile(src, dst);
    positions = [
      src.spatialPosition,
      dst.spatialPosition,
      src.baseSize,
      dst.baseSize,
      src.elevationFeet,
      dst.elevationFeet,
      src.sideKey,
      dst.sideKey,
      src.hostileToIds,
      dst.hostileToIds,
      combat.turnSequence,
    ];
  }
  const signature = JSON.stringify([
    a.combat?.id ?? null,
    t.entity,
    positions,
    senses.active,
    bardStateOf(a.state.bard).soundBlocked,
  ]);
  return {
    target: t.entity,
    signature,
    blocked:
      hostile ||
      senses.hearingChecksAutoFail ||
      senses.active.includes("unconscious") ||
      (distance !== null && distance > 30),
  };
}
/** Vantagem condicional entra no resolvedor existente; não transforma todo save de Sabedoria em vantagem. */
export async function countercharmSaveAdvantage(
  db: Prisma.TransactionClient,
  target: MechanicalEntity,
  definitionId: string,
  creatureAreaUseId?: string | null,
) {
  const area = creatureAreaUseId
    ? await db.creatureAreaUse.findUnique({
        where: { id: creatureAreaUseId },
        select: { definition: true },
      })
    : null;
  const conditions = area
    ? parseEffectConditions((area.definition as { conditions?: unknown } | null)?.conditions)
    : findEffectDefinition(definitionId)?.conditions() ?? [];
  if (!conditions.some((c) => c === "charmed" || c === "frightened"))
    return false;
  const markers = await db.effectInstance.findMany({
    where: {
      definitionId: COUNTERCHARM,
      status: "active",
      sourceEntityKind: "character",
    },
  });
  let unknown = false;
  for (const effect of markers) {
    const source = effect.sourceEntityId
      ? await db.character.findUnique({ where: { id: effect.sourceEntityId } })
      : null;
    if (!source || level(source) < 6 || !ready(source)) continue;
    const b = bardStateOf(mechanicalStateOf(source.mechanicalState).bard);
    if (b.countercharm?.effectId !== effect.id) continue;
    const facts = await listenerFacts(db, source, target);
    if (facts.blocked) continue;
    if (facts.target.kind === "character" && facts.target.id === source.id)
      return true;
    const confirmed = b.counterListeners.find(
      (x) =>
        x.kind === facts.target.kind &&
        x.id === facts.target.id &&
        x.signature === facts.signature,
    );
    if (confirmed?.applies) return true;
    if (!confirmed) unknown = true;
  }
  if (unknown)
    throw new HttpError(
      "Contra-encanto: o Mestre precisa confirmar aliado, alcance e audição no painel do Bardo.",
      409,
      "COUNTERCHARM_UNKNOWN",
    );
  return false;
}
/** Canção é concedida uma vez no MESMO commit da conclusão do descanso, nunca a cada Dado de Vida. */
export async function songDieForListener(
  db: Prisma.TransactionClient,
  target: Character,
  sessionId: string,
) {
  const listener = bardStateOf(
    mechanicalStateOf(target.mechanicalState).bard,
  ).songListener;
  if (!listener || listener.sessionId !== sessionId || !listener.applies)
    return null;
  const source = await db.character.findUnique({
      where: { id: listener.performerId },
    }),
    performance = await db.shortRestSession.findUnique({
      where: { id: listener.performerSessionId },
    });
  if (
    !source ||
    !performance ||
    performance.characterId !== source.id ||
    performance.status === "CANCELLED" ||
    bardStateOf(mechanicalStateOf(source.mechanicalState).bard).songPerformance
      ?.sessionId !== performance.id ||
    bardStateOf(mechanicalStateOf(source.mechanicalState).bard).songPerformance
      ?.id !== listener.performanceId
  )
    return null;
  return songOfRestDie(level(source));
}
export async function useBardPerformance(
  actor: Actor,
  input: z.infer<typeof bardPerformanceSchema>,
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
  const key = {
      characterId_operationId: {
        characterId: seed.id,
        operationId: input.operationId,
      },
    },
    fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          ...input,
          expectedVersion: undefined,
          listenerVersion: undefined,
          actor: actor.userId,
          source: seed.id,
        }),
      )
      .digest("hex");
  const replay = (old: {
    type: string;
    requestFingerprint: string;
    result: unknown;
  }) => {
    if (
      old.type !== "bard-performance" ||
      old.requestFingerprint !== fingerprint
    )
      throw new HttpError(
        "Chave já usada com outra operação.",
        409,
        "IDEMPOTENCY_KEY_REUSED",
      );
    return { ...(old.result as object), replayed: true };
  };
  const previous = await prisma.characterOperation.findUnique({ where: key });
  if (previous) return replay(previous);
  const changed = new Set<string>([seed.id]);
  const result = await prisma
    .$transaction(async (db) => {
      const old = await db.characterOperation.findUnique({ where: key });
      if (old) return replay(old);
      let row = await db.character.findUniqueOrThrow({
        where: { id: seed.id },
      });
      if (row.version !== input.expectedVersion)
        throw new HttpError(
          "A ficha mudou; confira os controles.",
          409,
          "CONFLICT",
        );
      if (level(row) < 1 || !row.creationFinalized)
        throw new HttpError(
          "Recurso indisponível.",
          403,
          "FEATURE_NOT_AVAILABLE",
        );
      const loaded = await loadEntity({ kind: "character", id: row.id }, db);
      if (loaded.combat) {
        await db.combat.update({
          where: { id: loaded.combat.id },
          data: { version: { increment: 1 } },
        });
        await assertNoPendingWeapon(db, loaded.combat.id);
      }
      const state = mechanicalStateOf(row.mechanicalState),
        b = bardStateOf(state.bard);
      const master = [
        "song-listener",
        "counter-listener",
        "sound-block",
      ].includes(input.action);
      if (master && actor.role !== "MASTER")
        throw new HttpError(
          "Esta confirmação pertence ao Mestre.",
          403,
          "FORBIDDEN",
        );
      if (input.action === "song-declare") {
        if (level(row) < 2 || !ready(row))
          throw new HttpError(
            "O Bardo não pode fazer a apresentação neste estado.",
            409,
            "FEATURE_NOT_AVAILABLE",
          );
        const session = await db.shortRestSession.findFirst({
          where: { id: input.sessionId, characterId: row.id, status: "ACTIVE" },
        });
        if (!session)
          throw new HttpError(
            "Escolha sua sessão ativa de Descanso Curto.",
            409,
            "REST_REQUIRED",
          );
        b.songPerformance = { sessionId: session.id, id: randomUUID() };
      } else if (input.action === "song-cancel") {
        b.songPerformance = null;
      } else if (input.action === "song-listener") {
        if (
          !input.listenerCharacterId ||
          input.listenerVersion === undefined ||
          input.applies === undefined
        )
          throw new HttpError("Escolha o ouvinte e a confirmação.", 400);
        const listener = await db.character.findUniqueOrThrow({
            where: { id: input.listenerCharacterId },
          }),
          ls = await db.shortRestSession.findFirst({
            where: {
              id: input.sessionId,
              characterId: listener.id,
              status: "ACTIVE",
            },
          });
        if (!ls)
          throw new HttpError(
            "O ouvinte precisa de uma sessão ativa.",
            409,
            "REST_REQUIRED",
          );
        if (listener.version !== input.listenerVersion)
          throw new HttpError("A ficha do ouvinte mudou.", 409, "CONFLICT");
        const performance = b.songPerformance
          ? await db.shortRestSession.findUnique({
              where: { id: b.songPerformance.sessionId },
            })
          : null;
        if (
          input.applies &&
          (!performance ||
            performance.characterId !== row.id ||
            performance.status === "CANCELLED" ||
            level(row) < 2 ||
            !ready(row))
        )
          throw new HttpError(
            "O Bardo precisa indicar a apresentação antes da confirmação.",
            409,
            "SONG_NOT_DECLARED",
          );
        if (
          input.applies &&
          deriveConditionEffects(listener.mechanicalState).hearingChecksAutoFail
        )
          throw new HttpError(
            "O ouvinte está surdo.",
            409,
            "TARGET_CANNOT_HEAR",
          );
        if (
          input.applies &&
          performance!.completedAt &&
          ls.startedAt > performance!.completedAt
        )
          throw new HttpError(
            "As sessões não coincidem; confirme uma apresentação desta pausa.",
            409,
            "REST_MISMATCH",
          );
        const next = mechanicalStateOf(listener.mechanicalState);
        next.bard = bardStateOf(next.bard);
        next.bard.songListener = {
          sessionId: ls.id,
          performerId: row.id,
          performerSessionId: performance?.id ?? "",
          performanceId: input.applies ? b.songPerformance!.id : null,
          applies: input.applies,
        };
        if (listener.id === row.id) {
          b.songListener = next.bard.songListener;
        } else {
          const w = await db.character.updateMany({
            where: { id: listener.id, version: input.listenerVersion },
            data: {
              mechanicalState: next as unknown as Prisma.InputJsonValue,
              version: { increment: 1 },
            },
          });
          if (!w.count)
            throw new HttpError("A ficha do ouvinte mudou.", 409, "CONFLICT");
          changed.add(listener.id);
        }
      } else if (input.action === "counter-start") {
        if (level(row) < 6 || !ready(row))
          throw new HttpError(
            "Contra-encanto exige Bardo 6 capaz de apresentar.",
            409,
            "FEATURE_NOT_AVAILABLE",
          );
        const turn = await castingTurnContext(db, loaded);
        if (loaded.combat && !turn?.isCasterTurn)
          throw new HttpError("Aguarde seu turno.", 409, "FEATURE_OUT_OF_TURN");
        if (turn) await commitCastingEconomy(db, turn, "action");
        if (b.countercharm)
          await endEffectInstances(
            { id: b.countercharm.effectId },
            "manual",
            db,
          );
        const effect = await db.effectInstance.create({
          data: {
            definitionId: COUNTERCHARM,
            label: "Contra-encanto",
            sourceType: "feature",
            sourceId: input.operationId,
            sourceEntityKind: "character",
            sourceEntityId: row.id,
            sourceLabel: row.name,
            targetEntityKind: "character",
            targetEntityId: row.id,
            status: "active",
            visibility: "public",
            createdBy: actor.userId,
            modifiers: [],
            conditions: [],
            turnTriggers: [],
          },
        });
        b.countercharm = {
          effectId: effect.id,
          combatId: loaded.combat?.id ?? null,
          remainingEnds: 2,
          lastSequence: -1,
        };
        b.counterListeners = [];
      } else if (input.action === "counter-end") {
        if (b.countercharm)
          await endEffectInstances(
            { id: b.countercharm.effectId },
            "manual",
            db,
          );
        b.countercharm = null;
        b.counterListeners = [];
      } else if (input.action === "counter-listener") {
        if (!b.countercharm || !input.target || input.applies === undefined)
          throw new HttpError("Escolha a apresentação e o ouvinte.", 400);
        const facts = await listenerFacts(db, row, input.target);
        if (input.applies && facts.blocked)
          throw new HttpError(
            "Surdez ou distância comprovada impede o benefício.",
            409,
            "TARGET_CANNOT_HEAR",
          );
        b.counterListeners = [
          ...b.counterListeners.filter(
            (x) => x.kind !== facts.target.kind || x.id !== facts.target.id,
          ),
          {
            kind: facts.target.kind,
            id: facts.target.id,
            applies: input.applies,
            signature: facts.signature,
          },
        ];
      } else if (input.action === "sound-block") {
        if (input.applies === undefined)
          throw new HttpError("Informe a condição de som.", 400);
        b.soundBlocked = input.applies;
        if (input.applies && b.countercharm) {
          await endEffectInstances(
            { id: b.countercharm.effectId },
            "manual",
            db,
          );
          b.countercharm = null;
          b.counterListeners = [];
        }
      }
      state.bard = b;
      const written = await db.character.updateMany({
        where: { id: row.id, version: input.expectedVersion },
        data: {
          mechanicalState: state as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      if (!written.count)
        throw new HttpError("A ficha mudou.", 409, "CONFLICT");
      row = await db.character.findUniqueOrThrow({ where: { id: row.id } });
      const owner = await db.user.findUniqueOrThrow({
        where: { id: row.userId },
      });
      const snapshot = {
        character: await toSheetDto(row, owner.username),
        replayed: false,
      };
      await db.characterOperation.create({
        data: {
          characterId: row.id,
          operationId: input.operationId,
          type: "bard-performance",
          requestFingerprint: fingerprint,
          result: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return snapshot;
    })
    .catch(async (error) => {
      const previous = await prisma.characterOperation.findUnique({
        where: key,
      });
      if (previous) return replay(previous);
      if (["P2002", "P2034"].includes((error as { code?: string }).code ?? ""))
        throw new HttpError(
          "Operação concorrente; confira as fichas.",
          409,
          "CONFLICT",
        );
      throw error;
    });
  if (!("replayed" in result && result.replayed)) {
    for (const id of changed) await publishCharacter(id);
    await publishEffects([{ kind: "character", id: seed.id }]);
    await refreshCombatForEffects();
  }
  return result;
}
export async function bardPerformanceOptions(actor: Actor, targetId?: string) {
  if (targetId && actor.role !== "MASTER")
    throw new HttpError("Somente o Mestre administra outra ficha.", 403);
  const row = await prisma.character.findFirst({
    where: targetId ? { id: targetId } : { userId: actor.userId },
  });
  if (!row) throw new HttpError("Ficha não encontrada.", 404);
  const loaded = await loadEntity({ kind: "character", id: row.id }),
    b = bardStateOf(loaded.state.bard),
    ownRest = await prisma.shortRestSession.findFirst({
      where: { characterId: row.id, status: "ACTIVE" },
    });
  if (
    b.countercharm &&
    !(await prisma.effectInstance.findFirst({
      where: { id: b.countercharm.effectId, status: "active" },
      select: { id: true },
    }))
  )
    b.countercharm = null;
  const sessions =
    actor.role === "MASTER"
      ? await prisma.shortRestSession.findMany({
          where: { status: "ACTIVE" },
          include: { character: true },
        })
      : [];
  const combat = loaded.combat ? await loadCombatById(loaded.combat.id) : null;
  const atorNoCombate = combat?.combatants.find(u => u.characterId === row.id);
  const {battleMagicAvailable, tipoAtaqueAposConjuracao} = await import('../combat/bard-battle-magic.js');
  const tipoAtaque = tipoAtaqueAposConjuracao(row.classes);
  const targets =
    actor.role === "MASTER"
      ? combat
        ? combat.combatants.map((u) => ({
            kind: u.characterId ? "character" : "combatant",
            id: u.characterId ?? u.id,
            name: u.name,
          }))
        : await prisma.character
            .findMany({ select: { id: true, name: true } })
            .then((rows) => rows.map((r) => ({ ...r, kind: "character" })))
      : [];
  return {
    ritual:await (await import('./bard-ritual.js')).bardRitualOptions(row),
    combatVersion:combat?.version??null,
    battleMagic: combat && atorNoCombate && tipoAtaque ? {
      feature: tipoAtaque,
      combatId: combat.id,
      version: combat.version,
      attackerId: atorNoCombate.id,
      available: await prisma.$transaction(db => battleMagicAvailable(db, combat, atorNoCombate)),
      attacks: (await import('../combat/combat.dto.js')).combatantAttacks(atorNoCombate)
        .filter(a => !a.id.startsWith('offhand:') && !a.blocked)
        .map(a => ({id: a.id, name: a.name})),
      targets: combat.combatants
        .filter(u => u.id !== atorNoCombate.id && (actor.role === 'MASTER' || u.spatialVisibility !== 'master-only'))
        .map(u => ({id: u.id, name: u.name})),
    } : null,
    pendingRoll:await (await import('./bard-rolls.js')).bardPendingOptions(row),
    version: row.version,
    level: level(row),
    countercharm: b.countercharm,
    soundBlocked: b.soundBlocked,
    ownRest: ownRest
      ? {
          id: ownRest.id,
          declared: b.songPerformance?.sessionId === ownRest.id,
        }
      : null,
    canPresent: ready(row),
    songListeners: sessions.map((s) => ({
      sessionId: s.id,
      characterId: s.characterId,
      version: s.character.version,
      name: s.character.name,
      confirmed:
        bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
          .songListener?.sessionId === s.id &&
        bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
          .songListener?.performerId === row.id &&
        bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
          .songListener?.applies === true,
      decision:
        bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
          .songListener?.sessionId === s.id
          ? bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
              .songListener?.applies
            ? "heard"
            : "declined"
          : "pending",
    })),
    targets,
  };
}

/** Encerra apresentações curtas durante um descanso sem sobrescrever o patch do Bárbaro. */
export async function bardRestPatch(
  db: Prisma.TransactionClient,
  row: Character,
  patch: { mechanicalState?: Prisma.InputJsonValue },
) {
  const state = mechanicalStateOf(patch.mechanicalState ?? row.mechanicalState);
  if (!state.bard?.countercharm) return patch;
  await endEffectInstances(
    { id: state.bard.countercharm.effectId },
    "duration",
    db,
  );
  state.bard.countercharm = null;
  state.bard.counterListeners = [];
  return {
    ...patch,
    mechanicalState: state as unknown as Prisma.InputJsonValue,
  };
}

/** Não concluir silenciosamente sem benefício enquanto existe apresentação declarada nesta pausa. */
export async function assertSongDecision(
  db: Prisma.TransactionClient,
  target: Character,
  sessionId: string,
) {
  const session = await db.shortRestSession.findUniqueOrThrow({
    where: { id: sessionId },
  });
  const candidates = await db.shortRestSession.findMany({
    where: {
      status: { in: ["ACTIVE", "COMPLETED"] },
      OR: [{ completedAt: null }, { completedAt: { gte: session.startedAt } }],
    },
    include: { character: true },
  });
  const declared = candidates.filter(
    (s) =>
      level(s.character) >= 2 &&
      bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
        .songPerformance?.sessionId === s.id,
  );
  if (!declared.length) return;
  const decision = bardStateOf(
    mechanicalStateOf(target.mechanicalState).bard,
  ).songListener;
  if (
    decision?.sessionId === sessionId &&
    (!decision.applies ||
      declared.some(
        (s) =>
          s.id === decision.performerSessionId &&
          s.characterId === decision.performerId &&
          bardStateOf(mechanicalStateOf(s.character.mechanicalState).bard)
            .songPerformance?.id === decision.performanceId,
      ))
  )
    return;
  throw new HttpError(
    "Canção de Descanso: o Mestre precisa confirmar os ouvintes ou indicar que não recebem a Canção antes de finalizar.",
    409,
    "SONG_LISTENERS_PENDING",
  );
}

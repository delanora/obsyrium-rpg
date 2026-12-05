/** Continuação de raios: cluster próprio, nenhuma fixture da campanha. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { loadCombatById } from "../modules/combat/combat.service.js";
import { prisma } from "../config/prisma.js";
import { loadEntity } from "../modules/mechanical/mechanical.service.js";
import { resolveAttackDamageSpell } from "../modules/spells/execution/attack-damage-resolution.js";
import { FIRE_BOLT_DEFINITION } from "../modules/spells/execution/damage-cantrips.js";
import { SPELL_EXECUTION_DEFINITIONS } from "../modules/spells/execution/spell-execution-registry.js";
import { magicCheckpoint } from "../modules/spells/execution/magic-inspiration-checkpoint.js";
import {
  cancelMagicInspiration,
  decideMagicInspiration,
} from "../modules/spells/execution/magic-inspiration.service.js";
import { decideValorMagic } from "../modules/spells/execution/valor-magic.js";
import {
  cuttingWordsMagicCard,
  decideCuttingWordsMagic,
} from "../modules/spells/execution/cutting-words-magic.js";
import { setBroadcaster } from "../realtime/hub.js";
import { economyOf } from "../modules/shared/action-economy.js";
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, "55439");
assert.equal(url.searchParams.get("schema"), "smoke_cure_wounds");
const sentinel: any[] = await prisma.$queryRawUnsafe(
  "SELECT current_setting('data_directory') AS d",
);
assert.equal(sentinel[0].d, "/tmp/obsyrium-cura-pg");
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
setBroadcaster({
  toUser() {},
  toPlayers() {},
  toMasters() {},
  toTable() {},
  presence() {},
  disconnectUser() {},
});
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  casts: string[] = [];
let count = 0;
const check = (label: string, ok: unknown) => {
  assert.ok(ok, label);
  count++;
};
const id = "fixture.bard-multiple-attacks";
const definition = {
  ...FIRE_BOLT_DEFINITION,
  spellId: id,
  resolution: {
    ...FIRE_BOLT_DEFINITION.resolution,
    attacks: { count: { kind: "fixed", count: 2 } },
  },
} as typeof FIRE_BOLT_DEFINITION;
// Registro exclusivamente em memória deste processo de teste.
SPELL_EXECUTION_DEFINITIONS[id] = definition;
try {
  const make = async (name: string, classes: any[]) => {
    const u = await prisma.user.create({
      data: {
        username: name + randomUUID(),
        passwordHash: "fixture",
        displayName: name,
        role: "PLAYER",
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name,
        creationFinalized: true,
        hpCurrent: 100,
        hpMax: 100,
        armorClass: 16,
        classes,
        charisma: 18,
      },
    });
    chars.push(c.id);
    return {
      u,
      c,
      actor: { userId: u.id, username: name, role: "PLAYER" as const },
    };
  };
  const caster = await make("Conjurador", [{ classKey: "wizard", level: 1 }]),
    target = await make("Alvo", [{ classKey: "fighter", level: 1 }]),
    bard = await make("Bardo", [
      { classKey: "bard", level: 14, subclass: "lore" },
    ]);
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      round: 1,
      currentIndex: 0,
      turnSequence: 1,
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: caster.c.id,
            ownerUserId: caster.u.id,
            name: caster.c.name,
            initiative: 30,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          {
            kind: "CHARACTER",
            characterId: target.c.id,
            ownerUserId: target.u.id,
            name: target.c.name,
            initiative: 20,
            dexterityMod: 0,
            spatialPosition: { xFeet: 10, yFeet: 0 },
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          {
            kind: "CHARACTER",
            characterId: bard.c.id,
            ownerUserId: bard.u.id,
            name: bard.c.name,
            initiative: 10,
            dexterityMod: 0,
            spatialPosition: { xFeet: 15, yFeet: 0 },
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const src = combat.combatants.find((x) => x.characterId === caster.c.id)!,
    dst = combat.combatants.find((x) => x.characterId === target.c.id)!,
    singer = combat.combatants.find((x) => x.characterId === bard.c.id)!;
  // Sem reação do Bardo até o cenário explícito de Palavras.
  await prisma.combatant.update({
    where: { id: singer.id },
    data: { turnEconomy: { reactionAvailable: false } },
  });
  const cv = async () =>
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .version;
  const gift = async (who: string, valor = false) =>
    prisma.effectInstance.create({
      data: {
        definitionId:
          "feature.bardic-inspiration." + (valor ? "valor." : "") + "d8",
        label: "Inspiração fixture",
        sourceType: "feature",
        sourceId: randomUUID(),
        sourceEntityKind: "character",
        sourceEntityId: bard.c.id,
        sourceLabel: bard.c.name,
        targetEntityKind: "character",
        targetEntityId: who,
        createdBy: bard.u.id,
        visibility: "public",
        status: "active",
        modifiers: [],
        conditions: [],
        turnTriggers: [],
      },
    });
  const reset = async () => {
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: chars } },
    });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    for (const char of chars)
      await prisma.character.update({
        where: { id: char },
        data: {
          hpCurrent: 100,
          mechanicalState: {},
          classState: { active: [], used: {}, choices: {} },
          version: { increment: 1 },
        },
      });
    await prisma.combatant.updateMany({
      where: { combatId: combat.id },
      data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
    });
    await prisma.combatant.update({
      where: { id: singer.id },
      data: { turnEconomy: { reactionAvailable: false } },
    });
  };
  const start = async (first = 20) =>
    prisma.$transaction(async (db) => {
      const cast = await db.spellCast.create({
        data: {
          spellId: id,
          casterEntityKind: "character",
          casterEntityId: caster.c.id,
          casterLabel: caster.c.name,
          targets: [
            { kind: "character", id: target.c.id },
            { kind: "character", id: target.c.id },
          ],
          combatId: combat.id,
          turnSequence: 1,
          castingTimeKind: "action",
          spellAttackBonus: 6,
          spellLevel: 0,
          castAtLevel: 0,
          operationId: randomUUID(),
          fingerprint: randomUUID(),
          committedAt: new Date(),
        },
      });
      casts.push(cast.id);
      let rolls = 0;
      return resolveAttackDamageSpell(
        db,
        cast,
        {
          caster: await loadEntity({ kind: "character", id: caster.c.id }, db),
          assignments: [
            await loadEntity({ kind: "character", id: target.c.id }, db),
            await loadEntity({ kind: "character", id: target.c.id }, db),
          ],
        },
        definition,
        { roll: (sides) => (sides === 20 ? (rolls++ === 0 ? first : 12) : 1) },
      );
    });
  await gift(caster.c.id);
  let started = await start(),
    cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "pausa no segundo raio",
    cp.index === 1 &&
      cp.completed?.length === 1 &&
      cp.assignments?.length === 2,
  );
  check(
    "primeiro crítico já aplicado uma vez",
    cp.completed![0].attack.naturalRoll === 20 &&
      cp.completed![0].attack.critical &&
      (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
        .hpCurrent === 98,
  );
  check(
    "ordem e repetição de alvos preservadas",
    cp.assignments![0].id === target.c.id &&
      cp.assignments![1].id === target.c.id,
  );
  check("segundo raio conserva d20 próprio", cp.selection.naturalRoll === 12);
  let payload = {
    useInspiration: true,
    expectedTestVersion: 1 as const,
    expectedVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: caster.c.id } })
    ).version,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  };
  await assert.rejects(
    decideMagicInspiration(target.actor, combat.id, started.cast.id, payload),
    (e) => (e as any).status === 403,
  );
  check("outro jogador não decide", true);
  const done = await decideMagicInspiration(
      caster.actor,
      combat.id,
      started.cast.id,
      payload,
    ),
    final = await prisma.spellCast.findUniqueOrThrow({
      where: { id: started.cast.id },
    }),
    snapshot = final.resolutionSnapshot as any;
  check(
    "duas ocorrências finalizadas",
    final.status === "resolved" && snapshot.attacks.length === 2,
  );
  assert.deepEqual(snapshot.attacks[0], cp.completed![0]);
  check("primeiro raio não rerrola", true);
  check(
    "segundo raio recebe dado sem mudar d20",
    snapshot.attacks[1].attack.naturalRoll === 12 &&
      snapshot.attacks[1].attack.total > 18,
  );
  check(
    "iniciativas de ataque não repetidas",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
        .turnEconomy,
    ).attacksAttempted === 2,
  );
  check(
    "retry não reaplica dano",
    (
      await decideMagicInspiration(
        caster.actor,
        combat.id,
        started.cast.id,
        payload,
      )
    ).replayed,
  );
  await reset();
  await gift(target.c.id, true);
  started = await start(1);
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "defesa abre só no raio não automático",
    cp.phase === "valor-armor" &&
      cp.index === 1 &&
      cp.completed![0].attack.autoMiss,
  );
  const armorPayload = {
    action: "use" as const,
    expectedCombatVersion: await cv(),
    expectedVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } })
    ).version,
    operationId: randomUUID(),
  };
  await decideValorMagic(
    target.actor,
    combat.id,
    started.cast.id,
    armorPayload,
  );
  const armorFinal = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: started.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "defesa preserva primeiro erro automático",
    armorFinal.attacks.length === 2 &&
      armorFinal.attacks[0].attack.autoMiss &&
      armorFinal.attacks[1].attack.naturalRoll === 12,
  );
  check(
    "defesa usa uma Reação",
    !economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
        .turnEconomy,
    ).reactionAvailable,
  );
  await reset();
  await prisma.combatant.update({
    where: { id: singer.id },
    data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
  });
  started = await start(1);
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  const live = await loadCombatById(combat.id);
  const playerCard = await cuttingWordsMagicCard(bard.actor, live);
  check(
    "card identifica raio da decisão",
    playerCard?.attackName.includes("raio 2/2"),
  );
  if (process.env.MULTI_WORDS_CARD_OUTPUT)
    writeFileSync(
      process.env.MULTI_WORDS_CARD_OUTPUT,
      JSON.stringify({
        player: playerCard,
        master: await cuttingWordsMagicCard(
          { ...bard.actor, role: "MASTER" },
          live,
        ),
      }),
    );
  check(
    "Palavras no segundo raio mantém o primeiro",
    cp.index === 1 &&
      cp.phase === "cutting-words" &&
      cp.completed!.length === 1,
  );
  let opportunity = await prisma.reactionOpportunity.findFirstOrThrow({
    where: { combatId: combat.id, status: "pending", kind: "cutting-words" },
  });
  // Recusa do ataque deixa disponível a decisão de dano daquele raio.
  let wordsPayload = {
    action: "decline" as const,
    expectedVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
    ).version,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  };
  await decideCuttingWordsMagic(
    bard.actor,
    combat.id,
    opportunity.id,
    wordsPayload,
  );
  cp = magicCheckpoint(
    (
      await prisma.spellCast.findUniqueOrThrow({
        where: { id: started.cast.id },
      })
    ).resolutionSnapshot,
  )!;
  check(
    "recusa do ataque passa ao dano sem repetir raio",
    cp?.index === 1 &&
      cp.phase === "cutting-words-damage" &&
      cp.completed?.length === 1,
  );
  opportunity = await prisma.reactionOpportunity.findFirstOrThrow({
    where: { combatId: combat.id, status: "pending", kind: "cutting-words" },
  });
  wordsPayload = {
    ...wordsPayload,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  };
  await decideCuttingWordsMagic(
    bard.actor,
    combat.id,
    opportunity.id,
    wordsPayload,
  );
  const wordsFinal = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: started.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "Palavras conclui sequência sem duplicar índices",
    wordsFinal.attacks.map((x: any) => x.index).join(",") === "0,1",
  );

  await reset();
  await gift(caster.c.id);
  if (definition.resolution.kind !== "attack-damage")
    throw Error("Fixture inválida");
  definition.resolution.attacks = { count: { kind: "fixed", count: 3 } };
  const triple = await prisma.spellCast.create({
    data: {
      spellId: id,
      casterEntityKind: "character",
      casterEntityId: caster.c.id,
      casterLabel: caster.c.name,
      combatId: combat.id,
      turnSequence: 1,
      castingTimeKind: "action",
      spellAttackBonus: 6,
      spellLevel: 0,
      castAtLevel: 0,
      operationId: randomUUID(),
      fingerprint: randomUUID(),
      committedAt: new Date(),
    },
  });
  casts.push(triple.id);
  const triples = () =>
    prisma.$transaction(async (db) => ({
      caster: await loadEntity({ kind: "character", id: caster.c.id }, db),
      assignments: await Promise.all(
        [target.c.id, target.c.id, target.c.id].map((id) =>
          loadEntity({ kind: "character", id }, db),
        ),
      ),
    }));
  let n = 0;
  let paused = await prisma.$transaction(async (db) =>
    resolveAttackDamageSpell(db, triple, await triples(), definition, {
      roll: (sides) => (sides === 20 ? (n++ === 0 ? 1 : 12) : 1),
    }),
  );
  let saved = magicCheckpoint(paused.cast.resolutionSnapshot)!;
  check(
    "três raios pausam após primeiro erro",
    saved.index === 1 && saved.completed!.length === 1,
  );
  paused = await prisma.$transaction(async (db) =>
    resolveAttackDamageSpell(db, paused.cast, await triples(), definition, {
      inspirationContinuation: { checkpoint: saved },
      roll: (sides) => (sides === 20 ? 12 : 1),
    }),
  );
  saved = magicCheckpoint(paused.cast.resolutionSnapshot)!;
  check(
    "segunda pausa acumula duas ocorrências sem perder a ordem",
    saved.index === 2 &&
      saved.completed!.map((x) => x.index).join(",") === "0,1",
  );
  check(
    "terceiro raio não recebe dano prematuro",
    (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
      .hpCurrent === 99,
  );
  const previous = saved.completed!;
  const completed = await prisma.$transaction(async (db) =>
    resolveAttackDamageSpell(db, paused.cast, await triples(), definition, {
      inspirationContinuation: { checkpoint: saved },
      roll: (sides) => {
        assert.notEqual(sides, 20, "Não pode repetir d20 congelado");
        return 1;
      },
    }),
  );
  check(
    "três raios terminam com índices únicos",
    completed.snapshot.attacks.map((x) => x.index).join(",") === "0,1,2",
  );
  assert.deepEqual(completed.snapshot.attacks.slice(0, 2), previous);
  check("pausas sucessivas preservam todo o prefixo", true);
  check(
    "dano de cada raio aplicado uma vez",
    (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
      .hpCurrent === 98,
  );
  const hp = (
    await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } })
  ).hpCurrent;
  const replay = await prisma.$transaction(async (db) =>
    resolveAttackDamageSpell(db, completed.cast, await triples(), definition, {
      roll: () => {
        throw Error("Replay não rola");
      },
    }),
  );
  check(
    "replay final preserva toda a sequência",
    replay.replayed &&
      replay.snapshot.attacks.length === 3 &&
      (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
        .hpCurrent === hp,
  );

  await reset();
  definition.resolution.attacks = { count: { kind: "fixed", count: 2 } };
  await gift(caster.c.id);
  started = await start();
  const appliedHp = (
    await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } })
  ).hpCurrent;
  await cancelMagicInspiration(
    { ...bard.actor, role: "MASTER" },
    combat.id,
    started.cast.id,
    { expectedCombatVersion: await cv(), operationId: randomUUID() },
  );
  check(
    "cancelar não reverte raio já aplicado",
    (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
      .hpCurrent === appliedHp,
  );
  check(
    "cancelar encerra apenas a continuação",
    (
      await prisma.spellCast.findUniqueOrThrow({
        where: { id: started.cast.id },
      })
    ).status === "cancelled",
  );
  check(
    "cancelar preserva dado ainda não gasto",
    !!(await prisma.effectInstance.findFirst({
      where: {
        targetEntityId: caster.c.id,
        status: "active",
        definitionId: "feature.bardic-inspiration.d8",
      },
    })),
  );
  console.log(
    count +
      " verificações de continuação de múltiplos ataques mágicos aprovadas.",
  );
} finally {
  delete SPELL_EXECUTION_DEFINITIONS[id];
  await prisma.pendingEffectSave.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.spellCast.deleteMany({ where: { id: { in: casts } } });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

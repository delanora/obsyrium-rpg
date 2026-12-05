/** Palavras no dano mágico: cluster próprio, fixtures descartáveis e HTTP real. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { seedSpellRepertoire } from "./spell-slot-fixtures.js";
import { loadEntity } from "../modules/mechanical/mechanical.service.js";
import { resolveAttackDamageSpell } from "../modules/spells/execution/attack-damage-resolution.js";
import { FIRE_BOLT_DEFINITION } from "../modules/spells/execution/damage-cantrips.js";
import { resolveSaveDamagePending } from "../modules/spells/execution/save-damage-resolution.js";
import { loadCombatById } from "../modules/combat/combat.service.js";
import { rangedCloseQuartersDisadvantage } from "../modules/combat/ranged-close-quarters.js";
import { economyOf } from "../modules/shared/action-economy.js";
import { normalizeClassState } from "../modules/shared/classes.js";
import { setBroadcaster } from "../realtime/hub.js";
import { magicCheckpoint } from "../modules/spells/execution/magic-inspiration-checkpoint.js";

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, "55439");
assert.equal(url.searchParams.get("schema"), "smoke_cure_wounds");
const sentinel: any[] = await prisma.$queryRawUnsafe(
  "SELECT current_setting('data_directory') AS directory,current_schema() AS schema",
);
assert.equal(sentinel[0].directory, "/tmp/obsyrium-cura-pg");
assert.equal(sentinel[0].schema, "smoke_cure_wounds");
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  casts: string[] = [],
  creatures: string[] = [];
let checks = 0;
const check = (label: string, value: unknown) => {
  assert.ok(value, label);
  checks++;
};
try {
  const make = async (role: "PLAYER" | "MASTER") => {
    const user = await prisma.user.create({
      data: {
        username: "cantrip_" + randomUUID(),
        passwordHash: "fixture",
        displayName: "Truque Fixture",
        role,
      },
    });
    users.push(user.id);
    const c = await prisma.character.create({
      data: {
        userId: user.id,
        name: "Truque Fixture",
        intelligence: 16,
        hpCurrent: 100,
        hpMax: 100,
        armorClass: 18,
        classes: [{ classKey: "wizard", level: 5 }],
      },
    });
    chars.push(c.id);
    return {
      user,
      c,
      token: signToken({
        sub: user.id,
        username: user.username,
        displayName: user.displayName,
        role,
      }),
    };
  };
  const owner = await make("PLAYER"),
    target = await make("PLAYER"),
    other = await make("PLAYER"),
    master = await make("MASTER");
  await seedSpellRepertoire({
    characterId: owner.c.id,
    classKey: "wizard",
    spellIds: ["fire-bolt", "acid-splash", "poison-spray"],
  });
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
            characterId: owner.c.id,
            ownerUserId: owner.user.id,
            name: "Conjurador Fixture",
            initiative: 30,
            dexterityMod: 0,
            turnEconomy: {
              actionsGranted: 1,
              actionsUsed: 0,
              movementBudget: 9,
            },
          },
          {
            kind: "CHARACTER",
            characterId: target.c.id,
            ownerUserId: target.user.id,
            name: "Alvo Fixture",
            initiative: 20,
            dexterityMod: 0,
          },
          {
            kind: "CHARACTER",
            characterId: other.c.id,
            ownerUserId: other.user.id,
            name: "Outro Fixture",
            initiative: 10,
            dexterityMod: 0,
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const unit = combat.combatants.find((c) => c.characterId === owner.c.id)!;
  const http = async (path: string, body?: unknown, token = master.token) => {
    const r = await fetch("http://127.0.0.1:3309/api" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: (await r.json()) as any };
  };
  const hp = async (id = target.c.id) =>
    (await prisma.character.findUniqueOrThrow({ where: { id } })).hpCurrent;
  const economy = async () =>
    (await prisma.combatant.findUniqueOrThrow({ where: { id: unit.id } }))
      .turnEconomy as any;
  const events: any[] = [];
  setBroadcaster({
    toUser: (_u, e, p) => events.push({ e, p }),
    toMasters: (e, p) => events.push({ e, p }),
    toPlayers: (e, p) => events.push({ e, p }),
    toTable: (e, p) => events.push({ e, p }),
    presence() {},
    disconnectUser() {},
  });
  const reset = async () => {
    assert.equal(
      await prisma.spellCast.count({
        where: {
          combatId: combat.id,
          status: "resolving",
          resolutionSnapshot: { path: ["kind"], equals: "magic-inspiration" },
        },
      }),
      0,
    );
    await prisma.effectInstance.updateMany({
      where: { targetEntityId: { in: chars }, status: "active" },
      data: { status: "ended", endReason: "manual" },
    });
    for (const id of chars)
      await prisma.character.update({
        where: { id },
        data: {
          hpCurrent: 100,
          hpMax: 100,
          hpTemp: 0,
          armorClass: 18,
          mechanicalState: {},
          deathState: {},
          raceResistances: [],
          version: { increment: 1 },
        },
      });
    await prisma.combatant.updateMany({
      where: { combatId: combat.id },
      data: {
        turnEconomy: { actionsGranted: 1, actionsUsed: 0, movementBudget: 9 },
        mechanicalState: {},
        spatialVisibility: "public",
      },
    });
    await prisma.character.update({
      where: { id: target.c.id },
      data: {
        classes: [{ classKey: "bard", level: 5, subclass: "lore" }],
        charisma: 16,
        classState: {},
      },
    });
    await prisma.combat.update({
      where: { id: combat.id },
      data: { economyLog: [] },
    });
    await prisma.character.update({
      where: { id: other.c.id },
      data: { classes: [{ classKey: "wizard", level: 5 }], classState: {} },
    });
    events.length = 0;
  };
  const castBody = (spellId: string, ids = [target.c.id]) => ({
    spellId,
    operationId: randomUUID(),
    caster: { kind: "character", id: owner.c.id },
    targets: ids.map((id) => ({ kind: "character", id })),
    spatialConfirmation: {
      withinRange: true,
      clearPath: true,
      sight: true,
      groupDistance: true,
    },
  });
  const start = async (
    n = 12,
    ref: { kind: "character" | "combatant"; id: string } = {
      kind: "character",
      id: target.c.id,
    },
    damageFace = 10,
  ) =>
    prisma.$transaction(async (db) => {
      await db.combatant.update({
        where: { id: unit.id },
        data: {
          turnEconomy: { actionsGranted: 1, actionsUsed: 1, movementBudget: 9 },
        },
      });
      const cast = await db.spellCast.create({
        data: {
          spellId: "fire-bolt",
          casterEntityKind: "character",
          casterEntityId: owner.c.id,
          casterLabel: owner.c.name,
          targets: [ref],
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
      return resolveAttackDamageSpell(
        db,
        cast,
        {
          caster: await loadEntity({ kind: "character", id: owner.c.id }, db),
          assignments: [await loadEntity(ref, db)],
        },
        FIRE_BOLT_DEFINITION,
        { roll: (sides) => (sides === 20 ? n : Math.min(damageFace, sides)) },
      );
    });
  const inspire = async () =>
    prisma.effectInstance.create({
      data: {
        definitionId: "feature.bardic-inspiration.d8",
        label: "Inspiração Fixture",
        sourceType: "feature",
        sourceId: randomUUID(),
        sourceEntityKind: "character",
        sourceEntityId: master.c.id,
        targetEntityKind: "character",
        targetEntityId: owner.c.id,
        createdBy: master.user.id,
        visibility: "public",
        modifiers: [],
        conditions: [],
        turnTriggers: [],
      },
    });
  const choice = async (use = true) => ({
    useInspiration: use,
    expectedTestVersion: 1,
    expectedVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: owner.c.id } })
    ).version,
    expectedCombatVersion: (
      await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } })
    ).version,
    operationId: randomUUID(),
  });
  const decide = (id: string, body: unknown, token = owner.token) =>
    http(`/combat/magic-inspiration/${combat.id}/${id}/decide`, body, token);
  const cancel = async (id: string) =>
    http(`/combat/magic-inspiration/${combat.id}/${id}/cancel`, {
      expectedCombatVersion: (
        await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } })
      ).version,
      operationId: randomUUID(),
    });

  const bardUnit = combat.combatants.find(
    (c) => c.characterId === target.c.id,
  )!;
  const cv = async () =>
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .version;
  const card = async (token = target.token) => {
    const r = await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      token,
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.requests.find((x: any) => x.cuttingWords)?.cuttingWords;
  };
  const act = async (
    c: any,
    action: string,
    token = target.token,
    extra = {},
  ) =>
    http(
      `/combat/cutting-words/${combat.id}/${c.id}`,
      {
        action,
        expectedCombatVersion: await cv(),
        expectedVersion: (
          await prisma.character.findUniqueOrThrow({
            where: { id: target.c.id },
          })
        ).version,
        operationId: randomUUID(),
        ...(action === "confirm" ? { applies: true } : {}),
        ...extra,
      },
      token,
    );
  const confirm = async () => {
    const c = await card(master.token);
    assert.ok(c);
    const r = await act(c, "confirm", master.token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return card();
  };
  const used = async () =>
    normalizeClassState(
      (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
        .classState,
    ).used?.["bardic-inspiration"] ?? 0;
  const verdicts = async () =>
    (
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .economyLog as any[]
    ).filter((x) => x.action === "cutting-words-magic-result").length;

  const checkpoint = async (id: string) =>
    magicCheckpoint(
      (await prisma.spellCast.findUniqueOrThrow({ where: { id } }))
        .resolutionSnapshot,
    )!;
  await reset();
  let first = await start(20),
    cp = await checkpoint(first.cast.id),
    c = await card();
  check(
    "crítico abre redução de dano sem alterar acerto automático",
    cp.phase === "cutting-words-damage" &&
      c.context === "damage" &&
      cp.selection.naturalRoll === 20,
  );
  check(
    "quatro dados críticos já rolados e congelados",
    cp.rolledDamage?.[0].rolls.length === 4 &&
      cp.rolledDamage[0].rawAmount === 40,
  );
  check(
    "não aplicou dano ou veredito",
    (await hp()) === 100 &&
      (await verdicts()) === 0 &&
      first.snapshot.attacks.length === 0,
  );
  check(
    "card só informa dano bruto sem checkpoint",
    c.total === 40 &&
      !JSON.stringify(c).includes("contextHash") &&
      !JSON.stringify(c).includes("targetAc"),
  );
  check(
    "Mestre não gasta recurso do dono",
    (await act(c, "use", master.token)).status === 403,
  );
  check(
    "terceiro não gasta recurso",
    (await act(c, "use", other.token)).status === 403,
  );
  check(
    "sem confirmação não gasta",
    (await act(c, "use")).status === 409 && (await used()) === 0,
  );
  check(
    "dado forjado recusado",
    (await act(c, "use", target.token, { value: 8 })).status === 400,
  );
  check(
    "versão obsoleta recusada",
    (await act(c, "use", target.token, { expectedCombatVersion: 9999 }))
      .status === 409,
  );
  check(
    "próximo turno bloqueado",
    (
      await http("/combat/next-turn", {
        combatId: combat.id,
        expectedVersion: await cv(),
        operationId: randomUUID(),
      })
    ).status === 409,
  );
  c = await confirm();
  const input = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const path = `/combat/cutting-words/${combat.id}/${c.id}`;
  let done = await http(path, input, target.token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  let occurrence = done.data.cast.resolution.attacks[0],
    reduction = occurrence.damage.components[0].reductions[0];
  check(
    "subtrai d8 do dano antes das defesas",
    reduction.sides === 8 &&
      reduction.value >= 1 &&
      reduction.value <= 8 &&
      occurrence.damage.rawDamage === 40 - reduction.value,
  );
  check(
    "d20, crítico e dados preservados",
    occurrence.attack.naturalRoll === 20 &&
      occurrence.attack.critical &&
      JSON.stringify(occurrence.damage.components[0].rolls) ===
        JSON.stringify(cp.rolledDamage![0].rolls),
  );
  check(
    "PV debitados pelo dano reduzido",
    (await hp()) === 100 - occurrence.damage.finalDamage,
  );
  check(
    "uma Reação e um uso de Inspiração",
    (await used()) === 1 &&
      !economyOf(
        (
          await prisma.combatant.findUniqueOrThrow({
            where: { id: bardUnit.id },
          })
        ).turnEconomy,
      ).reactionAvailable,
  );
  check("Ação não cobrada outra vez", (await economy()).actionsUsed === 1);
  const after = await hp();
  check(
    "retry idempotente",
    (await http(path, input, target.token)).data.replayed &&
      (await hp()) === after &&
      (await used()) === 1,
  );
  check(
    "mesma chave com outra parcela rejeitada",
    (await http(path, { ...input, damageComponentIndex: 9 }, target.token)).data
      .error === "IDEMPOTENCY_KEY_REUSED",
  );
  check("veredito publicado uma vez", (await verdicts()) === 1);
  await reset();
  await prisma.character.update({
    where: { id: target.c.id },
    data: { raceResistances: ["Fogo"] },
  });
  first = await start(20);
  c = await confirm();
  check(
    "parcela inexistente recusa antes do consumo",
    (await act(c, "use", target.token, { damageComponentIndex: 5 })).data
      .error === "DAMAGE_COMPONENT_REQUIRED" && (await used()) === 0,
  );
  done = await act(c, "use", target.token, { damageComponentIndex: 0 });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  occurrence = done.data.cast.resolution.attacks[0];
  check(
    "resistência vem depois da redução",
    occurrence.damage.finalDamage ===
      Math.floor(occurrence.damage.rawDamage / 2) &&
      occurrence.damage.components[0].modifier === "resistance",
  );
  await reset();
  await prisma.character.update({
    where: { id: owner.c.id },
    data: { classes: [{ classKey: "wizard", level: 1 }] },
  });
  first = await start(20, { kind: "character", id: target.c.id }, 1);
  cp = await checkpoint(first.cast.id);
  c = await confirm();
  done = await act(c, "use");
  assert.equal(done.status, 200, JSON.stringify(done.data));
  occurrence = done.data.cast.resolution.attacks[0];
  reduction = occurrence.damage.components[0].reductions[0];
  check(
    "dano nunca fica negativo",
    occurrence.damage.rawDamage ===
      Math.max(0, cp.rolledDamage![0].rawAmount - reduction.value) &&
      (await hp()) === 100 - occurrence.damage.finalDamage,
  );
  await prisma.character.update({
    where: { id: owner.c.id },
    data: { classes: [{ classKey: "wizard", level: 5 }] },
  });
  await reset();
  first = await start(20);
  cp = await checkpoint(first.cast.id);
  done = await act(await card(), "decline");
  check(
    "recusa preserva dano original e recurso",
    done.status === 200 &&
      done.data.cast.resolution.attacks[0].damage.rawDamage ===
        cp.rolledDamage![0].rawAmount &&
      (await used()) === 0,
  );
  await reset();
  first = await start(19);
  check(
    "ataque oferece janela anterior ao dano",
    (await card()).context === "attack",
  );
  const attackCard = await card();
  const declineInput = {
    action: "decline",
    expectedCombatVersion: await cv(),
    expectedVersion: attackCard.characterVersion,
    operationId: randomUUID(),
  };
  const attackPath = `/combat/cutting-words/${combat.id}/${attackCard.id}`;
  done = await http(attackPath, declineInput, target.token);
  check(
    "recusa no ataque continua para dano",
    done.status === 200 &&
      done.data.cast.status === "resolving" &&
      (await card()).context === "damage" &&
      (await hp()) === 100 &&
      (await verdicts()) === 0,
  );
  check(
    "retry intermediário não expõe dados internos",
    !JSON.stringify(
      (await http(attackPath, declineInput, target.token)).data,
    ).includes("rolledDamage"),
  );
  await act(await card(), "decline");
  check(
    "recibo do ataque recebe final",
    (await http(attackPath, declineInput, target.token)).data.cast.status ===
      "resolved",
  );
  await reset();
  first = await start(19);
  c = await confirm();
  done = await act(c, "use");
  check(
    "usar Reação no ataque impede segunda janela",
    done.status === 200 &&
      done.data.cast.status === "resolved" &&
      !(await card()),
  );
  await reset();
  const gift = await inspire();
  first = await start(19);
  const inspInput = await choice();
  done = await decide(first.cast.id, inspInput);
  check(
    "Inspiração precede duas janelas",
    done.status === 200 &&
      (await card()).context === "attack" &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: gift.id },
        })
      ).status === "ended",
  );
  await act(await card(), "decline");
  c = await confirm();
  done = await act(c, "use");
  check(
    "mantém Inspiração no ataque e subtrai Palavras do dano",
    done.status === 200 &&
      done.data.cast.resolution.attacks[0].attack.total > 25 &&
      done.data.cast.resolution.attacks[0].damage.components[0].reductions
        .length === 1,
  );
  check(
    "recibo de Inspiração recebe final",
    (await decide(first.cast.id, inspInput)).data.cast.status === "resolved",
  );
  await reset();
  first = await start(20);
  c = await card();
  check(
    "Mestre cancela sem aplicar dano",
    (await act(c, "cancel", master.token)).status === 200 &&
      (await hp()) === 100 &&
      (await used()) === 0 &&
      (await economy()).actionsUsed === 1,
  );
  await reset();
  first = await start(20);
  await prisma.character.update({
    where: { id: owner.c.id },
    data: { version: { increment: 1 } },
  });
  c = await card();
  check(
    "mudança em voo bloqueia continuação",
    (await act(c, "decline")).data.error === "ATTACK_CONTEXT_CHANGED",
  );
  check(
    "mudança em voo permite cancelar",
    (await act(c, "cancel", master.token)).status === 200,
  );
  await reset();
  first = await start(20);
  c = await confirm();
  cp = await checkpoint(first.cast.id);
  assert.match(target.c.id, /^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION smoke_cure_wounds.fixture_reject_magic_reduction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${target.c.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$`,
  );
  try {
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER fixture_reject_magic_reduction BEFORE UPDATE ON smoke_cure_wounds.characters FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_magic_reduction()",
    );
    const failed = await act(c, "use");
    check(
      "falha do dano faz rollback",
      failed.status === 500 && (await used()) === 0 && (await hp()) === 100,
    );
    check(
      "rollback preserva dados",
      JSON.stringify((await checkpoint(first.cast.id)).rolledDamage) ===
        JSON.stringify(cp.rolledDamage),
    );
  } finally {
    await prisma.$executeRawUnsafe(
      "DROP TRIGGER IF EXISTS fixture_reject_magic_reduction ON smoke_cure_wounds.characters",
    );
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION smoke_cure_wounds.fixture_reject_magic_reduction()",
    );
  }
  check(
    "retomada após rollback conclui",
    (await act(await card(), "use")).status === 200 && (await used()) === 1,
  );
  await reset();
  first = await start(20);
  c = await confirm();
  const raceInput = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const race = await Promise.all([
    http(`/combat/cutting-words/${combat.id}/${c.id}`, raceInput, target.token),
    http(`/combat/cutting-words/${combat.id}/${c.id}`, raceInput, target.token),
  ]);
  check(
    "retries concorrentes únicos",
    race.every((r) => r.status === 200) &&
      race.filter((r) => r.data.replayed).length === 1 &&
      (await used()) === 1,
  );
  await reset();
  await prisma.character.update({
    where: { id: other.c.id },
    data: {
      classes: [{ classKey: "bard", level: 10, subclass: "lore" }],
      charisma: 16,
    },
  });
  first = await start(20);
  c = await confirm();
  const firstInput = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const firstPath = `/combat/cutting-words/${combat.id}/${c.id}`;
  done = await http(firstPath, firstInput, target.token);
  check(
    "dois Bardos mantêm dano em fila",
    done.status === 200 &&
      done.data.cast.status === "resolving" &&
      (await hp()) === 100,
  );
  const secondCard = await card(other.token);
  check(
    "segundo Bardo vê dano reduzido e dado d10",
    secondCard.context === "damage" &&
      secondCard.total < 40 &&
      secondCard.sides === 10,
  );
  const secondDone = await act(secondCard, "decline", other.token, {
    expectedVersion: secondCard.characterVersion,
  });
  check(
    "segundo Bardo conclui sem repetir dados",
    secondDone.status === 200 &&
      JSON.stringify(
        secondDone.data.cast.resolution.attacks[0].damage.components[0].rolls,
      ) === "[10,10,10,10]",
  );
  check(
    "recibo intermediário atualizado",
    (await http(firstPath, firstInput, target.token)).data.cast.status ===
      "resolved",
  );
  await reset();
  const enemy = await prisma.creature.create({
    data: { name: "NPC Fixture", hpCurrent: 100, hpMax: 100, armorClass: 1 },
  });
  creatures.push(enemy.id);
  const npc = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "NPC",
      creatureId: enemy.id,
      name: enemy.name,
      initiative: 1,
      dexterityMod: 0,
      hpCurrent: 100,
      hpMax: 100,
      sideKey: "neutral",
      spatialVisibility: "public",
    },
  });
  first = await start(20, { kind: "combatant", id: npc.id });
  check(
    "NPC público não recebe dano antes da reação",
    (await prisma.combatant.findUniqueOrThrow({ where: { id: npc.id } }))
      .hpCurrent === 100,
  );
  c = await confirm();
  done = await act(c, "use");
  assert.equal(done.status, 200, JSON.stringify(done.data));
  occurrence = done.data.cast.resolution.attacks[0];
  check(
    "NPC preserva CA e PV privados",
    occurrence.attack.targetAc === null &&
      occurrence.damage.hpBefore === null &&
      occurrence.damage.hpAfter === null,
  );
  check(
    "NPC recebe dano após redução",
    (await prisma.combatant.findUniqueOrThrow({ where: { id: npc.id } }))
      .hpCurrent! < 100,
  );
  await prisma.combatant.delete({ where: { id: npc.id } });
  await reset();
  first = await start(20);
  c = await confirm();
  if (process.env.MAGIC_DAMAGE_CARD_OUTPUT)
    writeFileSync(
      process.env.MAGIC_DAMAGE_CARD_OUTPUT,
      JSON.stringify({ player: c, master: await card(master.token) }),
    );
  await http("/combat/end", {});
  check(
    "fim do combate cancela dano mágico",
    (await prisma.spellCast.findUniqueOrThrow({ where: { id: first.cast.id } }))
      .status === "cancelled" &&
      !(await card()) &&
      (await hp()) === 100,
  );
  console.log(
    checks +
      " verificações de Palavras de Interrupção no dano mágico aprovadas.",
  );
} finally {
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.spellCast.deleteMany({ where: { id: { in: casts } } });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

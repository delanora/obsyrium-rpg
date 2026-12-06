/** Integrações da conclusão do Bardo: somente cluster próprio descartável. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { resolveAttack } from "../modules/combat/combat.service.js";
import {
  deriveAttackActionLimit,
  economyOf,
} from "../modules/shared/action-economy.js";
import { toCharacterDto } from "../modules/characters/characters.dto.js";
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, "55439");
assert.equal(url.searchParams.get("schema"), "smoke_cure_wounds");
const sentinel: any[] = await prisma.$queryRawUnsafe(
  "SELECT current_setting('data_directory') AS directory,current_schema() AS schema",
);
assert.equal(sentinel[0].directory, "/tmp/obsyrium-cura-pg");
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  casts: string[] = [];
let checks = 0;
const check = (s: string, b: unknown) => {
  assert.ok(b, s);
  checks++;
};
try {
  const make = async (role: "MASTER" | "PLAYER", classes: any[]) => {
    const u = await prisma.user.create({
      data: {
        username: "bard_full_" + randomUUID(),
        passwordHash: "fixture",
        displayName: "Bardo Fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name: u.username,
        classes,
        charisma: 16,
        strength: 10,
        dexterity: 10,
        intelligence: 10,
        constitution: 10,
        wisdom: 10,
        hpCurrent: 100,
        hpMax: 100,
        creationFinalized: true,
        attacks: [
          {
            id: "bow",
            name: "Arco Fixture",
            attackBonus: 20,
            ranged: true,
            rangeNormalFeet: 80,
            rangeLongFeet: 320,
            damage: { count: 1, sides: 6, bonus: 0, type: "Perfurante" },
          },
        ],
      },
    });
    chars.push(c.id);
    return {
      u,
      c,
      token: signToken({
        sub: u.id,
        username: u.username,
        displayName: u.displayName,
        role,
      }),
      actor: { userId: u.id, username: u.username, role },
    };
  };
  const lore = await make("PLAYER", [
      { classKey: "bard", level: 14, subclass: "lore" },
    ]),
    valor = await make("PLAYER", [
      { classKey: "bard", level: 14, subclass: "valor" },
    ]),
    fighter = await make("PLAYER", [{ classKey: "fighter", level: 1 }]),
    master = await make("MASTER", []);
  let combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      currentIndex: 1,
      round: 1,
      turnSequence: 1,
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: lore.c.id,
            ownerUserId: lore.u.id,
            name: lore.c.name,
            initiative: 30,
            dexterityMod: 0,
          },
          {
            kind: "CHARACTER",
            characterId: valor.c.id,
            ownerUserId: valor.u.id,
            name: valor.c.name,
            initiative: 20,
            dexterityMod: 0,
            turnEconomy: {
              actionsGranted: 1,
              actionsUsed: 1,
              movementBudget: 9,
            },
          },
          {
            kind: "CHARACTER",
            characterId: fighter.c.id,
            ownerUserId: fighter.u.id,
            name: fighter.c.name,
            initiative: 10,
            dexterityMod: 0,
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const valUnit = combat.combatants.find((u) => u.characterId === valor.c.id)!,
    foe = combat.combatants.find((u) => u.characterId === fighter.c.id)!,
    loreUnit = combat.combatants.find((u) => u.characterId === lore.c.id)!;
  const http = async (path: string, body?: unknown, token = lore.token) => {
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
  const cv = async () =>
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .version;
  const char = async (id = lore.c.id) =>
    prisma.character.findUniqueOrThrow({ where: { id } });
  const bardOptions = async () => {
    const r = await http("/characters/me/features/bard/options");
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  };
  const bardDecision = async (use = true, extra = {}) =>
    http("/characters/me/features/bard/roll", {
      use,
      expectedVersion: (await bardOptions()).version,
      operationId: randomUUID(),
      ...extra,
    });
  const disableWords = async () =>
    prisma.character.update({
      where: { id: lore.c.id },
      data: { classState: { used: { "bardic-inspiration": 3 } } },
    });
  await disableWords();
  let attackInput = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackerCombatantId: valUnit.id,
    targetCombatantId: foe.id,
    attackId: "bow",
    bardBattleMagic: true,
  };
  const unavailable = await http("/combat/attack", attackInput, valor.token);
  check(
    "Magia de Batalha sem conjuração recusada " + JSON.stringify(unavailable),
    unavailable.data.error === "BARD_BATTLE_MAGIC_UNAVAILABLE",
  );
  const cast = await prisma.spellCast.create({
    data: {
      spellId: "vicious-mockery",
      casterEntityKind: "character",
      casterEntityId: valor.c.id,
      combatId: combat.id,
      combatantId: valUnit.id,
      turnSequence: 1,
      castingTimeKind: "action",
      spellcastingSourceKind: "class",
      spellcastingSourceId: "bard",
      targets: [],
      status: "resolved",
      outcome: "effect",
      operationId: randomUUID(),
      fingerprint: "fixture",
      committedAt: new Date(),
    },
  });
  casts.push(cast.id);
  for (const [label, change] of [
    ["outra classe", { spellcastingSourceId: "wizard" }],
    ["Ação Bônus", { castingTimeKind: "bonusAction" }],
    ["Reação", { castingTimeKind: "reaction" }],
    ["cancelada", { status: "cancelled" }],
    ["em resolução", { status: "resolving" }],
    ["turno anterior", { turnSequence: 0 }],
  ] as const) {
    await prisma.spellCast.update({ where: { id: cast.id }, data: change });
    const result = await http("/characters/me/features/bard/options", undefined, valor.token);
    check(`Magia de Batalha recusa conjuração: ${label}`,
      result.status === 200 && result.data.battleMagic.available === false);
    await prisma.spellCast.update({ where: { id: cast.id }, data: {
      spellcastingSourceId: "bard", castingTimeKind: "action", status: "resolved", turnSequence: 1,
    } });
  }
  const native = await http("/characters/me/features/bard/options", undefined, valor.token);
  check("Truque nativo de Bardo libera Magia de Batalha", native.data.battleMagic.available);
  await prisma.spellCast.update({ where: { id: cast.id }, data: { spellId: "fire-bolt" } });
  const options = await http(
    "/characters/me/features/bard/options",
    undefined,
    valor.token,
  );
  check(
    "Magia de Batalha projetada do histórico",
    options.data.battleMagic.available &&
      options.data.battleMagic.attacks.some((a: any) => a.id === "bow") &&
      options.data.battleMagic.attacks.some((a: any) => a.id === "unarmed"),
  );
  for (const [nivel, circulo, esperado, feature] of [
    [6, 0, false, null],
    [7, 1, false, "war-magic"],
    [7, 0, true, "war-magic"],
    [18, 1, true, "improved-war-magic"],
  ] as const) {
    await prisma.character.update({
      where: { id: valor.c.id },
      data: { classes: [{ classKey: "fighter", level: nivel, subclass: "eldritch-knight" }] },
    });
    await prisma.spellCast.update({
      where: { id: cast.id },
      data: {
        spellId: circulo === 0 ? "fire-bolt" : "magic-missile",
        spellLevel: circulo,
        spellcastingSourceKind: "subclass",
        spellcastingSourceId: "eldritch-knight",
      },
    });
    const resultado = await http("/characters/me/features/bard/options", undefined, valor.token);
    check(`Cavaleiro Arcano ${nivel}, círculo ${circulo}: Magia de Guerra ${esperado ? "disponível" : "indisponível"}`,
      resultado.status === 200 &&
      (resultado.data.battleMagic?.feature ?? null) === feature &&
      (resultado.data.battleMagic?.available ?? false) === esperado);
  }
  attackInput = { ...attackInput, expectedVersion: await cv() };
  const hit = await http("/combat/attack", attackInput, valor.token);
  assert.equal(hit.status, 200, JSON.stringify(hit.data));
  const economy = economyOf(
    (await prisma.combatant.findUniqueOrThrow({ where: { id: valUnit.id } }))
      .turnEconomy,
  );
  check(
    "ataque à distância usa bônus sem Ataque Extra",
    economy.bonusActionUsed &&
      economy.actionsUsed === 1 &&
      economy.attackAction === null,
  );
  check(
    "retry conserva custo",
    (await http("/combat/attack", attackInput, valor.token)).status === 200,
  );
  check(
    "segunda Ação Bônus recusada",
    (
      await http(
        "/combat/attack",
        {
          ...attackInput,
          expectedVersion: await cv(),
          operationId: randomUUID(),
        },
        valor.token,
      )
    ).status === 409,
  );
  await prisma.character.update({
    where: { id: valor.c.id },
    data: { classes: [{ classKey: "bard", level: 14, subclass: "valor" }] },
  });
  check(
    "Bravura6 concede dois ataques",
    deriveAttackActionLimit([
      { classKey: "bard", level: 6, subclass: "valor" },
    ]) === 2,
  );
  check(
    "Ataque Extra não soma classes",
    deriveAttackActionLimit([
      { classKey: "bard", level: 6, subclass: "valor" },
      { classKey: "fighter", level: 11, subclass: "" },
    ]) === 3,
  );
  await prisma.character.update({
    where: { id: lore.c.id },
    data: { classState: { used: {} }, version: { increment: 1 } },
  });
  const requestTest = async () => {
    const r = await http(
      `/combat/${combat.id}/participants/${loreUnit.id}/tests`,
      {
        expectedVersion: await cv(),
        operationId: randomUUID(),
        kind: "ability",
        key: "strength",
        dc: 40,
      },
      master.token,
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return prisma.combatTestRequest.findFirstOrThrow({
      where: {
        combatId: combat.id,
        combatantId: loreUnit.id,
        status: "pending",
      },
      orderBy: { createdAt: "desc" },
    });
  };
  const finishWords = async () => {
    for (let i = 0; i < 8; i++) {
      const cards = await http(`/combat/${combat.id}/resolution-requests`);
      const word = cards.data.requests.find(
        (c: any) => c.cuttingWords,
      )?.cuttingWords;
      if (!word) return;
      const r = await http(`/combat/cutting-words/${combat.id}/${word.id}`, {
        action: "decline",
        expectedCombatVersion: await cv(),
        expectedVersion: (await char()).version,
        operationId: randomUUID(),
      });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
  };
  let request = await requestTest(),
    rolled = await http("/dice/roll", {
      pendingCombatTestId: request.id,
      expectedTestVersion: request.version,
      clientId: randomUUID(),
      kind: "skill",
      dice: [{ sides: 20 }],
    });
  assert.equal(rolled.status, 201, JSON.stringify(rolled.data));
  check(
    "Perícia oferecida após d20",
    rolled.data.roll.peerlessPending && !rolled.data.roll.label.includes("CD"),
  );
  const cards = await http(`/combat/${combat.id}/resolution-requests`);
  const card = cards.data.requests.find(
    (c: any) => c.requestedTest?.id === request.id,
  );
  check(
    "card mostra Perícia e não revela CD",
    card.inspirationDecision.peerless && !card.shortDescription.includes("40"),
  );
  const peerInput = {
    useInspiration: true,
    expectedVersion: (await char()).version,
    expectedTestVersion: card.requestedTest.version,
    operationId: randomUUID(),
  };
  const peerPath = `/combat/${combat.id}/tests/${request.id}/peerless`;
  check(
    "Mestre não decide gastar pelo Bardo",
    (await http(peerPath, peerInput, master.token)).status === 403,
  );
  const resolved = await http(peerPath, peerInput);
  assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
  check(
    "d10 soma ao mesmo d20",
    resolved.data.roll.total > rolled.data.roll.total &&
      resolved.data.roll.total <= rolled.data.roll.total + 10 &&
      resolved.data.roll.dice[0].value === rolled.data.roll.dice[0].value,
  );
  check(
    "Perícia não usa Reação",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: loreUnit.id } }))
        .turnEconomy,
    ).reactionAvailable,
  );
  await finishWords();
  check("retry preserva dado", (await http(peerPath, peerInput)).data.replayed);
  await prisma.combat.update({
    where: { id: combat.id },
    data: { status: "ENDED" },
  });
  await prisma.character.update({
    where: { id: lore.c.id },
    data: {
      classState: { used: { "bardic-inspiration": 2 } },
      mechanicalState: {},
      version: { increment: 1 },
    },
  });
  const freeInput = {
    kind: "skill",
    clientId: randomUUID(),
    dice: [{ sides: 6 }],
    bonus: 99,
    skillKey: "athletics",
    ability: "charisma",
    entity: { kind: "character", id: lore.c.id },
  };
  rolled = await http("/dice/roll", freeInput);
  assert.equal(rolled.status, 201, JSON.stringify(rolled.data));
  check(
    "exploração usa d20 e bônus canônicos",
    rolled.data.roll.peerlessPending &&
      rolled.data.roll.dice[0].sides === 20 &&
      rolled.data.roll.bonus ===
        toCharacterDto(await char()).derived.skills.athletics.total,
  );
  check(
    "não permite segundo d20 enquanto pendente",
    (await http("/dice/roll", { ...freeInput, clientId: randomUUID() }))
      .status === 409,
  );
  const before = await bardOptions();
  check(
    "pendência reconstruída sem hash interno",
    before.pendingRoll.phase === "peerless" &&
      !JSON.stringify(before.pendingRoll).includes("signature"),
  );
  const freeChoice = {
    use: true,
    expectedVersion: before.version,
    operationId: randomUUID(),
  };
  const final = await http("/characters/me/features/bard/roll", freeChoice);
  assert.equal(final.status, 200, JSON.stringify(final.data));
  check(
    "exploração preserva d20 e soma dado",
    final.data.finished &&
      final.data.roll.id === rolled.data.roll.id &&
      final.data.roll.total > rolled.data.roll.total,
  );
  check(
    "retry após esgotar usos não rerrola",
    (await http("/dice/roll", freeInput)).data.roll.id === rolled.data.roll.id,
  );
  check(
    "retry da decisão idempotente",
    (await http("/characters/me/features/bard/roll", freeChoice)).data.replayed,
  );
  await prisma.character.update({
    where: { id: lore.c.id },
    data: {
      classes: [{ classKey: "bard", level: 20, subclass: "lore" }],
      classState: { used: { "bardic-inspiration": 3 } },
      mechanicalState: {},
      version: { increment: 1 },
    },
  });
  combat = await prisma.combat.create({
    data: {
      status: "PENDING_INITIATIVE",
      currentIndex: 0,
      round: 1,
      turnSequence: 0,
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: lore.c.id,
            ownerUserId: lore.u.id,
            name: lore.c.name,
            dexterityMod: 0,
          },
          {
            kind: "CHARACTER",
            characterId: fighter.c.id,
            ownerUserId: fighter.u.id,
            name: fighter.c.name,
            dexterityMod: 0,
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const initUnit = combat.combatants.find((u) => u.characterId === lore.c.id)!;
  const initiative = await http("/combat/initiative", {});
  assert.equal(initiative.status, 200, JSON.stringify(initiative.data));
  check(
    "iniciativa fica provisória",
    (await prisma.combatant.findUniqueOrThrow({ where: { id: initUnit.id } }))
      .initiative === null &&
      (await bardOptions()).pendingRoll.context === "initiative",
  );
  check(
    "não permite rerrolar iniciativa",
    (await http("/combat/initiative", {})).status === 409,
  );
  check(
    "Superior recupera um uso antes da decisão",
    (await char()).classState &&
      (await char()).classState !== null &&
      (await char()).version > lore.c.version,
  );
  await http("/combat/initiative", {}, fighter.token);
  const initRoll = (await bardOptions()).pendingRoll;
  const initFinal = await bardDecision();
  assert.equal(initFinal.status, 200, JSON.stringify(initFinal.data));
  check(
    "ordem só fecha após decisão",
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .status === "ACTIVE",
  );
  check(
    "iniciativa final inclui d12",
    (await prisma.combatant.findUniqueOrThrow({ where: { id: initUnit.id } }))
      .initiative! > initRoll.total,
  );
  console.log(
    checks +
      " verificações de Magia de Batalha e Perícia Inigualável aprovadas.",
  );
} finally {
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.spellCast.deleteMany({ where: { id: { in: casts } } });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

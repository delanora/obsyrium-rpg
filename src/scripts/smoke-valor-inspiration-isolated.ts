import { finalizeSaveDamageCast } from "../modules/spells/execution/save-damage-finalizer.js";
/** Bravura: mesmo efeito recebido, decisão do dono e economia canônica. */
import { resolveAttackDamageSpell } from "../modules/spells/execution/attack-damage-resolution.js";
import { loadEntity } from "../modules/mechanical/mechanical.service.js";
import { FIRE_BOLT_DEFINITION } from "../modules/spells/execution/damage-cantrips.js";
import { magicCheckpoint } from "../modules/spells/execution/magic-inspiration-checkpoint.js";
import { setBroadcaster } from "../realtime/hub.js";
import { normalizeClassState } from "../modules/shared/classes.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { resolveAttack } from "../modules/combat/combat.service.js";
import { economyOf } from "../modules/shared/action-economy.js";
import { wordsCheckpoint } from "../modules/combat/cutting-words-checkpoint.js";
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, "55439");
assert.equal(url.searchParams.get("schema"), "smoke_cure_wounds");
const sent: any[] = await prisma.$queryRawUnsafe(
  "SELECT current_setting('data_directory') AS d",
);
assert.equal(sent[0].d, "/tmp/obsyrium-cura-pg");
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
setBroadcaster({
  toUser() {},
  toTable() {},
  toPlayers() {},
  toMasters() {},
  presence() {},
  disconnectUser() {},
});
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
  const make = async (role: "PLAYER" | "MASTER", classes: any[]) => {
    const u = await prisma.user.create({
      data: {
        username: "valor_" + randomUUID(),
        displayName: "Bravura Fixture",
        passwordHash: "fixture",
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
        hpCurrent: 100,
        hpMax: 100,
        armorClass: 18,
        attacks: [
          {
            id: "blade",
            name: "Espada Fixture",
            attackBonus: 6,
            damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
            reachFeet: 5,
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
  const giver = await make("PLAYER", [
      { classKey: "bard", level: 14, subclass: "valor" },
    ]),
    attacker = await make("PLAYER", [{ classKey: "fighter", level: 5 }]),
    defender = await make("PLAYER", [{ classKey: "fighter", level: 1 }]),
    master = await make("MASTER", []);
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      currentIndex: 0,
      round: 1,
      turnSequence: 1,
      spatialConfig: {
        mode: "grid-2d",
        widthFeet: 100,
        heightFeet: 100,
        cellSizeFeet: 5,
      },
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: giver.c.id,
            ownerUserId: giver.u.id,
            name: giver.c.name,
            initiative: 30,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 5 },
            elevationFeet: 0,
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          {
            kind: "CHARACTER",
            characterId: attacker.c.id,
            ownerUserId: attacker.u.id,
            name: attacker.c.name,
            initiative: 20,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            elevationFeet: 0,
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          {
            kind: "CHARACTER",
            characterId: defender.c.id,
            ownerUserId: defender.u.id,
            name: defender.c.name,
            initiative: 10,
            dexterityMod: 0,
            spatialPosition: { xFeet: 5, yFeet: 0 },
            elevationFeet: 0,
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const src = combat.combatants.find((u) => u.characterId === attacker.c.id)!,
    dst = combat.combatants.find((u) => u.characterId === defender.c.id)!,
    donor = combat.combatants.find((u) => u.characterId === giver.c.id)!;
  const char = async (id: string) =>
      prisma.character.findUniqueOrThrow({ where: { id } }),
    cv = async () =>
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .version;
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
  const reset = async () => {
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: chars } },
    });
    await prisma.combatOperation.deleteMany({ where: { combatId: combat.id } });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    for (const id of chars)
      await prisma.character.update({
        where: { id },
        data: {
          hpCurrent: 100,
          hpTemp: 0,
          classState: { used: {} },
          mechanicalState: {},
          raceResistances: [],
          version: { increment: 1 },
        },
      });
    await prisma.combatant.updateMany({
      where: { combatId: combat.id },
      data: {
        turnEconomy: {
          actionsGranted: 1,
          movementBudget: 9,
          reactionAvailable: true,
        },
      },
    });
    await prisma.combat.update({
      where: { id: combat.id },
      data: { currentIndex: 0, economyLog: [] },
    });
  };
  const gift = async (id: string) => {
    const r = await http(
      `/characters/${giver.c.id}/features/bardic-inspiration/grant`,
      {
        targetCharacterId: id,
        combatId: combat.id,
        expectedVersion: (await char(giver.c.id)).version,
        expectedTargetVersion: (await char(id)).version,
        expectedCombatVersion: await cv(),
        operationId: randomUUID(),
        confirmation: { withinRange: true, canHear: true },
      },
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    await prisma.combat.update({
      where: { id: combat.id },
      data: { currentIndex: 1 },
    });
    return r.data.effect;
  };
  const start = async (n = 12) => {
    const input = {
      combatId: combat.id,
      expectedVersion: await cv(),
      operationId: randomUUID(),
      attackerCombatantId: src.id,
      targetCombatantId: dst.id,
      attackId: "blade",
    };
    const response = await resolveAttack(attacker.actor, input, {
      roll: () => n,
    });
    return { input, response };
  };
  const card = async (token = defender.token) => {
    const r = await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      token,
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.requests.find((c: any) => c.combatInspiration)
      ?.combatInspiration;
  };
  const act = async (
    c: any,
    action: string,
    token = defender.token,
    extra = {},
  ) =>
    http(
      `/combat/valor-inspiration/${combat.id}/${c.operationId}`,
      {
        action,
        expectedCombatVersion: await cv(),
        expectedVersion: c.characterVersion,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  await reset();
  let effect = await gift(defender.c.id);
  check(
    "concessão captura Bravura e dado do nível",
    effect.definitionId === "feature.bardic-inspiration.valor.d10",
  );
  let started = await start(),
    c = await card();
  check(
    "defesa pausa antes do acerto",
    started.response.result === null &&
      c.kind === "armor" &&
      c.total === 18 &&
      (await char(defender.c.id)).hpCurrent === 100,
  );
  check(
    "atacante não vê escolha privada do defensor",
    !(await card(attacker.token)),
  );
  check(
    "Mestre não pode gastar pelo defensor",
    (await act(c, "use", master.token)).status === 403,
  );
  check(
    "atacante não pode gastar pelo defensor",
    (await act(c, "use", attacker.token)).status === 403,
  );
  check(
    "resultado forjado recusado",
    (await act(c, "use", defender.token, { value: 10 })).status === 400,
  );
  const payload = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const path = `/combat/valor-inspiration/${combat.id}/${c.operationId}`;
  let done = await http(path, payload, defender.token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  check(
    "bônus na CA muda empate para erro",
    done.data.result.hit === false &&
      done.data.result.attackRoll === 12 &&
      (await char(defender.c.id)).hpCurrent === 100,
  );
  check(
    "consome mesmo efeito e Reação",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: effect.id },
      })
    ).status === "ended" &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  check(
    "doador não paga outra vez",
    normalizeClassState((await char(giver.c.id)).classState).used[
      "bardic-inspiration"
    ] === 1,
  );
  check(
    "retry da defesa idempotente",
    (await http(path, payload, defender.token)).data.replayed === true &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: effect.id },
        })
      ).status === "ended",
  );
  await reset();
  effect = await gift(defender.c.id);
  started = await start();
  done = await act(await card(), "decline");
  check(
    "recusa conserva dado e Reação",
    done.status === 200 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: effect.id },
        })
      ).status === "active" &&
      economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  await reset();
  effect = await gift(defender.c.id);
  started = await start(20);
  check(
    "20 natural não oferece aumento inútil de CA",
    !!started.response.result?.critical && !(await card()),
  );
  await reset();
  effect = await gift(attacker.c.id);
  await prisma.character.update({
    where: { id: attacker.c.id },
    data: {
      attacks: [
        {
          id: "blade",
          name: "Espada Fixture",
          attackBonus: 6,
          damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
          extraDamages: [{ count: 1, sides: 6, bonus: 0, type: "Fogo" }],
          reachFeet: 5,
        },
      ],
    },
  });
  await prisma.character.update({
    where: { id: defender.c.id },
    data: { raceResistances: ["Fogo"] },
  });
  started = await start(20);
  c = await card(attacker.token);
  check(
    "crítico oferece dano sem Ação Bônus",
    c.kind === "damage" && c.critical && c.components.length === 2,
  );
  check(
    "sem parcela não consome",
    (await act(c, "use", attacker.token)).status === 400 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: effect.id },
        })
      ).status === "active",
  );
  const cp = wordsCheckpoint(
    (
      await prisma.combatOperation.findUniqueOrThrow({
        where: {
          combatId_operationId: {
            combatId: combat.id,
            operationId: c.operationId,
          },
        },
      })
    ).snapshot,
  )!;
  done = await act(c, "use", attacker.token, { damageComponentIndex: 1 });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const components = done.data.result.components,
    part = components[1].breakdown.parts.find(
      (p: any) => p.label === "Inspiração de Combate",
    );
  check(
    "dado dobra no crítico sem repetir arma",
    part.rolls.length === 2 &&
      part.dice === "2d10" &&
      JSON.stringify(components[0].breakdown.parts[0].rolls) ===
        JSON.stringify(cp.damage!.breakdowns[0].parts[0].rolls),
  );
  check(
    "beneficiário escolhe fogo antes da resistência",
    components[0].rolled === cp.damage!.components[0].rawAmount &&
      components[1].rolled ===
        cp.damage!.components[1].rawAmount + part.value &&
      components[1].applied === Math.floor(components[1].rolled / 2),
  );
  check(
    "dano não usa Reação ou Ação Bônus",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
        .turnEconomy,
    ).reactionAvailable &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
          .turnEconomy,
      ).bonusActionUsed,
  );
  check(
    "efeito termina uma vez",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: effect.id },
      })
    ).endReason === "consumed",
  );
  await reset();
  effect = await gift(attacker.c.id);
  started = await start(12);
  const requests = await http(
    `/combat/${combat.id}/resolution-requests`,
    undefined,
    attacker.token,
  );
  const accuracy = requests.data.requests.find(
    (r: any) => r.inspirationDecision,
  )?.inspirationDecision;
  check("mesmo dado também pode ser reservado após ataque", !!accuracy);
  const skip = await http(
    `/combat/weapon-inspiration/${combat.id}/${started.input.operationId}/decide`,
    {
      useInspiration: false,
      expectedVersion: accuracy.characterVersion,
      expectedTestVersion: 1,
      expectedCombatVersion: await cv(),
      operationId: randomUUID(),
    },
    attacker.token,
  );
  assert.equal(skip.status, 200, JSON.stringify(skip.data));
  c = await card(attacker.token);
  check("recusar acerto permite escolher dano", c?.kind === "damage");
  done = await act(c, "decline", attacker.token);
  check(
    "recusar dano conserva mesmo efeito",
    done.status === 200 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: effect.id },
        })
      ).status === "active",
  );
  // Ataque mágico preserva o mesmo d20; o dado defensivo continua sendo do alvo.
  await reset();
  effect = await gift(defender.c.id);
  const magic = await prisma.$transaction(async (db) => {
    const cast = await db.spellCast.create({
      data: {
        spellId: "fire-bolt",
        casterEntityKind: "character",
        casterEntityId: attacker.c.id,
        casterLabel: attacker.c.name,
        targets: [{ kind: "character", id: defender.c.id }],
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
        caster: await loadEntity({ kind: "character", id: attacker.c.id }, db),
        assignments: [
          await loadEntity({ kind: "character", id: defender.c.id }, db),
        ],
      },
      FIRE_BOLT_DEFINITION,
      { roll: (sides) => (sides === 20 ? 12 : 1) },
    );
  });
  c = await card();
  check(
    "magia oferece CA antes do veredito",
    !magic.snapshot.attacks.length &&
      c.kind === "armor" &&
      c.operationId === magic.cast.id &&
      magicCheckpoint(magic.cast.resolutionSnapshot)?.phase === "valor-armor",
  );
  check(
    "Mestre não gasta dado defensivo contra magia",
    (await act(c, "use", master.token)).status === 403,
  );
  const magicPayload = {
      action: "use",
      expectedCombatVersion: await cv(),
      expectedVersion: c.characterVersion,
      operationId: randomUUID(),
    },
    magicPath = `/combat/valor-inspiration/${combat.id}/${c.operationId}`;
  done = await http(magicPath, magicPayload, defender.token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const finalMagic = await prisma.spellCast.findUniqueOrThrow({
      where: { id: magic.cast.id },
    }),
    snap = finalMagic.resolutionSnapshot as any;
  check(
    "CA evita magia e mantém d20",
    finalMagic.status === "resolved" &&
      snap.attacks[0].attack.naturalRoll === 12 &&
      !snap.attacks[0].attack.hit &&
      (await char(defender.c.id)).hpCurrent === 100,
  );
  check(
    "magia consome dado e Reação uma vez",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: effect.id },
      })
    ).status === "ended" &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  check(
    "retry da defesa mágica não repete resolução",
    (await http(magicPath, magicPayload, defender.token)).data.replayed ===
      true,
  );
  // Barreira da área: reduzir UMA rolagem compartilhada antes de dividir saves e resistências.
  await reset();
  await prisma.character.update({
    where: { id: giver.c.id },
    data: { classes: [{ classKey: "bard", level: 14, subclass: "lore" }] },
  });
  await prisma.character.update({
    where: { id: defender.c.id },
    data: { raceResistances: ["Fogo"] },
  });
  const area = await prisma.spellCast.create({
    data: {
      spellId: "burning-hands",
      casterEntityKind: "character",
      casterEntityId: attacker.c.id,
      casterLabel: attacker.c.name,
      targets: [
        { kind: "character", id: attacker.c.id },
        { kind: "character", id: defender.c.id },
      ],
      combatId: combat.id,
      turnSequence: 1,
      castingTimeKind: "action",
      spellLevel: 1,
      castAtLevel: 1,
      operationId: randomUUID(),
      fingerprint: randomUUID(),
      committedAt: new Date(),
    },
  });
  casts.push(area.id);
  for (const [id, result] of [
    [attacker.c.id, "failure"],
    [defender.c.id, "success"],
  ] as const)
    await prisma.pendingEffectSave.create({
      data: {
        spellCastId: area.id,
        operationId: randomUUID(),
        fingerprint: randomUUID(),
        definitionId: "spell.burning-hands",
        casterEntityKind: "character",
        casterEntityId: attacker.c.id,
        targetEntityKind: "character",
        targetEntityId: id,
        ability: "dexterity",
        dc: 14,
        status: "resolved",
        result,
        resolvedAt: new Date(),
      },
    });
  let rng = 0;
  const deferred = await prisma.$transaction((db) =>
    finalizeSaveDamageCast(area.id, db, {
      roll: () => {
        rng++;
        return 6;
      },
    }),
  );
  check(
    "área aguarda reação sem aplicar PV",
    !deferred.completed &&
      (await char(attacker.c.id)).hpCurrent === 100 &&
      (await char(defender.c.id)).hpCurrent === 100 &&
      rng === 3,
  );
  const repeated = await prisma.$transaction((db) =>
    finalizeSaveDamageCast(area.id, db, {
      roll: () => {
        throw Error("dano não pode rerrolar");
      },
    }),
  );
  check("retry da área não rerrola", !repeated.completed);
  const requestsArea = await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      giver.token,
    ),
    words = requestsArea.data.requests.find(
      (r: any) => r.cuttingWords,
    )?.cuttingWords;
  check(
    "card de dano compartilhado aparece ao Bardo",
    words?.context === "damage" && words.total === 18,
  );
  const wordPath = `/combat/cutting-words/${combat.id}/${words.id}`;
  const confirmed = await http(
    wordPath,
    {
      action: "confirm",
      applies: true,
      expectedCombatVersion: await cv(),
      expectedVersion: words.characterVersion,
      operationId: randomUUID(),
    },
    master.token,
  );
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
  const wordBody = {
    action: "use",
    damageComponentIndex: 0,
    expectedCombatVersion: await cv(),
    expectedVersion: (await char(giver.c.id)).version,
    operationId: randomUUID(),
  };
  done = await http(wordPath, wordBody, giver.token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const finalArea = await prisma.spellCast.findUniqueOrThrow({
      where: { id: area.id },
    }),
    areaSnap = finalArea.resolutionSnapshot as any,
    raw = areaSnap.damageRoll.rawDamage;
  check(
    "reduz único roll antes de saves e resistências",
    finalArea.status === "resolved" &&
      raw < 18 &&
      raw >= 8 &&
      (await char(attacker.c.id)).hpCurrent === 100 - raw &&
      (await char(defender.c.id)).hpCurrent ===
        100 - Math.floor(Math.floor(raw / 2) / 2),
  );
  check(
    "área conserva dados originais",
    JSON.stringify(areaSnap.damageRoll.components[0].rolls) === "[6,6,6]",
  );
  const hpArea = (await char(defender.c.id)).hpCurrent;
  check(
    "retry da reação não reaplica dano",
    (await http(wordPath, wordBody, giver.token)).data.replayed &&
      (await char(defender.c.id)).hpCurrent === hpArea,
  );
  console.log(checks + " verificações de Inspiração de Combate aprovadas.");
} finally {
  await prisma.spellCast.deleteMany({ where: { id: { in: casts } } });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

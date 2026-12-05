/** Lote de truques PHB 2014: somente cluster e servidor descartáveis próprios. */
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
        { roll: (sides) => (sides === 20 ? n : 1) },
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
  const rawAct = async (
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
  // Casos deste arquivo verificam a janela de ATAQUE. A nova janela de dano
  // é recusada explicitamente quando precisam conferir o resultado final.
  const settleDamage = async (response: any) => {
    for (
      let i = 0;
      i < 8 &&
      response.status === 200 &&
      response.data.cast?.status === "resolving";
      i++
    ) {
      const c = await card(master.token);
      if (c?.context !== "damage") break;
      const participant = [owner, target, other, master].find(
        (p) => p.user.id === c.ownerUserId,
      );
      assert.ok(participant);
      response = await rawAct(
        await card(participant.token),
        "decline",
        participant.token,
        { expectedVersion: c.characterVersion },
      );
    }
    return response;
  };
  const act = async (...args: Parameters<typeof rawAct>) =>
    settleDamage(await rawAct(...args));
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
  await reset();
  let first = await start();
  let cp = magicCheckpoint(first.cast.resolutionSnapshot)!;
  check(
    "sem Inspiração abre diretamente fila do Bardo",
    cp.phase === "cutting-words" && cp.selection.naturalRoll === 12,
  );
  check(
    "não aplica dano nem revela veredito antes da reação",
    (await hp()) === 100 &&
      first.snapshot.attacks.length === 0 &&
      (await verdicts()) === 0,
  );
  check(
    "projeção não oferece decisão fictícia de Inspiração",
    !(
      await http(
        `/combat/${combat.id}/resolution-requests`,
        undefined,
        owner.token,
      )
    ).data.requests.some((r: any) => r.inspirationDecision),
  );
  let c = await card();
  check(
    "card do Bardo mostra somente total provisório",
    c.total === 18 &&
      c.natural === 12 &&
      !JSON.stringify(c).includes("targetAc") &&
      !JSON.stringify(c).includes("contextHash"),
  );
  check("terceiro não recebe o card", !(await card(other.token)));
  check("uso sem confirmação recusado", (await act(c, "use")).status === 409);
  check(
    "Mestre não gasta reação do jogador",
    (await act(c, "use", master.token)).status === 403,
  );
  check(
    "jogador não confirma elegibilidade",
    (await act(c, "confirm")).status === 403,
  );
  check(
    "dado forjado recusado",
    (await act(c, "use", target.token, { value: 8 })).status === 400,
  );
  check(
    "turno bloqueado",
    (
      await http("/combat/next-turn", {
        combatId: combat.id,
        expectedVersion: await cv(),
        operationId: randomUUID(),
      })
    ).status === 409,
  );
  c = await confirm();
  if (process.env.MAGIC_WORDS_CARD_OUTPUT)
    writeFileSync(
      process.env.MAGIC_WORDS_CARD_OUTPUT,
      JSON.stringify({ player: c, master: await card(master.token) }),
    );
  const payload = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const endpoint = `/combat/cutting-words/${combat.id}/${c.id}`;
  const done = await http(endpoint, payload, target.token);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const attack = done.data.cast.resolution.attacks[0].attack;
  check(
    "mantém d20 e subtrai dado d8",
    attack.naturalRoll === 12 && attack.total >= 10 && attack.total <= 17,
  );
  check(
    "redução transforma empate em erro sem dano",
    !attack.hit && (await hp()) === 100,
  );
  check(
    "gasta uma Inspiração e uma Reação",
    (await used()) === 1 &&
      !economyOf(
        (
          await prisma.combatant.findUniqueOrThrow({
            where: { id: bardUnit.id },
          })
        ).turnEconomy,
      ).reactionAvailable,
  );
  check("Ação original cobrada uma vez", (await economy()).actionsUsed === 1);
  check("um veredito somente", (await verdicts()) === 1);
  check(
    "replay mantém total e custo",
    (await http(endpoint, payload, target.token)).data.cast.resolution
      .attacks[0].attack.total === attack.total && (await used()) === 1,
  );
  check(
    "chave alterada recusada",
    (await http(endpoint, { ...payload, action: "decline" }, target.token)).data
      .error === "IDEMPOTENCY_KEY_REUSED",
  );
  await reset();
  first = await start();
  c = await card();
  const declined = await act(c, "decline");
  check(
    "recusa não gasta recurso nem reação",
    declined.status === 200 &&
      (await used()) === 0 &&
      economyOf(
        (
          await prisma.combatant.findUniqueOrThrow({
            where: { id: bardUnit.id },
          })
        ).turnEconomy,
      ).reactionAvailable,
  );
  check(
    "recusa mantém total original",
    declined.data.cast.resolution.attacks[0].attack.total === 18,
  );
  await reset();
  const gift = await inspire();
  first = await start();
  check(
    "Inspiração vem antes da reação",
    !magicCheckpoint(first.cast.resolutionSnapshot)?.phase && !(await card()),
  );
  const inspInput = await choice();
  const inspired = await decide(first.cast.id, inspInput);
  assert.equal(inspired.status, 200, JSON.stringify(inspired.data));
  check(
    "Inspiração continua sem dano/veredito",
    inspired.data.cast.status === "resolving" &&
      (await hp()) === 100 &&
      (await verdicts()) === 0,
  );
  check(
    "Inspiração consumida uma vez",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: gift.id } }))
      .status === "ended",
  );
  c = await confirm();
  const afterInsp = await act(c, "decline");
  assert.equal(afterInsp.status, 200, JSON.stringify(afterInsp.data));
  const finalAttack = afterInsp.data.cast.resolution.attacks[0].attack;
  check(
    "mantém d20 e bônus positivo após recusar Palavras",
    finalAttack.naturalRoll === 12 && finalAttack.total > 18,
  );
  check(
    "recibo anterior de Inspiração atualizado",
    (await decide(first.cast.id, inspInput)).data.cast.status === "resolved",
  );
  check("veredito final único após ambas decisões", (await verdicts()) === 1);
  await reset();
  first = await start();
  c = await card(master.token);
  const cancelInput = {
    action: "cancel",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const cancelPath = `/combat/cutting-words/${combat.id}/${c.id}`;
  check(
    "Mestre cancela sem devolver Ação",
    (await http(cancelPath, cancelInput)).status === 200 &&
      (await hp()) === 100 &&
      (await economy()).actionsUsed === 1 &&
      (await used()) === 0,
  );
  check(
    "retry de cancelamento idempotente",
    (await http(cancelPath, cancelInput)).data.replayed,
  );
  await reset();
  first = await start();
  await prisma.character.update({
    where: { id: owner.c.id },
    data: { version: { increment: 1 } },
  });
  c = await card();
  check(
    "contexto alterado impede continuar",
    (await act(c, "decline")).data.error === "ATTACK_CONTEXT_CHANGED",
  );
  check(
    "contexto alterado permite cancelar",
    (await act(c, "cancel", master.token)).status === 200,
  );
  await reset();
  let natural = await start(20);
  if (natural.cast.status === "resolving") {
    assert.equal((await card()).context, "damage");
    await act(await card(), "decline");
    natural.cast = await prisma.spellCast.findUniqueOrThrow({
      where: { id: natural.cast.id },
    });
  }
  check(
    "20 natural não abre redução de ataque impossível",
    natural.cast.status === "resolved" && !(await card()),
  );
  await reset();
  natural = await start(1);
  check(
    "1 natural mantém erro sem reação",
    natural.cast.status === "resolved" && !(await card()),
  );
  await reset();
  await prisma.combatant.update({
    where: { id: bardUnit.id },
    data: { spatialVisibility: "master-only" },
  });
  first = await start();
  check(
    "alvo oculto não abre reação pública",
    first.cast.status === "resolved" && !(await card()),
  );
  // Falha posterior ao consumo precisa reverter a decisão completa.
  await reset();
  first = await start(19);
  await prisma.spellCast.update({
    where: { id: first.cast.id },
    data: { spellAttackBonus: 100 },
  });
  c = await confirm();
  assert.match(target.c.id, /^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION smoke_cure_wounds.fixture_reject_words_magic() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${target.c.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$`,
  );
  try {
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER fixture_reject_words_magic BEFORE UPDATE ON smoke_cure_wounds.characters FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_words_magic()",
    );
    const failed = await act(c, "use");
    check(
      "falha do dano faz rollback",
      failed.status === 500 && (await used()) === 0 && (await hp()) === 100,
    );
    check(
      "rollback preserva d20 e reação",
      magicCheckpoint(
        (
          await prisma.spellCast.findUniqueOrThrow({
            where: { id: first.cast.id },
          })
        ).resolutionSnapshot,
      )?.selection.naturalRoll === 19 &&
        economyOf(
          (
            await prisma.combatant.findUniqueOrThrow({
              where: { id: bardUnit.id },
            })
          ).turnEconomy,
        ).reactionAvailable,
    );
  } finally {
    await prisma.$executeRawUnsafe(
      "DROP TRIGGER IF EXISTS fixture_reject_words_magic ON smoke_cure_wounds.characters",
    );
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION smoke_cure_wounds.fixture_reject_words_magic()",
    );
  }
  check(
    "retry após rollback conclui",
    (await act(await card(), "use")).status === 200 &&
      (await hp()) < 100 &&
      (await used()) === 1,
  );
  await reset();
  first = await start();
  c = await confirm();
  const raceBody = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const race = await Promise.all([
    http(`/combat/cutting-words/${combat.id}/${c.id}`, raceBody, target.token),
    http(`/combat/cutting-words/${combat.id}/${c.id}`, raceBody, target.token),
  ]);
  check(
    "retry concorrente único",
    race.every((r) => r.status === 200) &&
      race.filter((r) => r.data.replayed).length === 1 &&
      (await used()) === 1,
  );
  await reset();
  await prisma.character.update({
    where: { id: other.c.id },
    data: {
      classes: [{ classKey: "bard", level: 5, subclass: "lore" }],
      charisma: 16,
    },
  });
  first = await start();
  c = await confirm();
  const firstDecision = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: c.characterVersion,
    operationId: randomUUID(),
  };
  const firstPath = `/combat/cutting-words/${combat.id}/${c.id}`;
  const middle = await http(firstPath, firstDecision, target.token);
  check(
    "dois Bardos aguardam em fila",
    middle.status === 200 &&
      middle.data.cast.status === "resolving" &&
      (await hp()) === 100 &&
      (await verdicts()) === 0,
  );
  const secondCard = await card(other.token);
  check("segundo Bardo vê total já reduzido", secondCard.total < 18);
  check(
    "primeiro dono não decide segunda reação",
    (await act(secondCard, "decline")).status === 403,
  );
  check(
    "segundo Bardo conclui fila",
    (
      await act(secondCard, "decline", other.token, {
        expectedVersion: secondCard.characterVersion,
      })
    ).status === 200 && (await verdicts()) === 1,
  );
  check(
    "recibo da primeira reação atualizado",
    (await http(firstPath, firstDecision, target.token)).data.cast.status ===
      "resolved",
  );
  await reset();
  first = await start();
  await prisma.combatant.update({
    where: { id: unit.id },
    data: { spatialPosition: { xFeet: 15, yFeet: 0 } },
  });
  c = await card();
  check(
    "deslocamento em voo recusa continuação",
    (await act(c, "decline")).data.error === "ATTACK_CONTEXT_CHANGED",
  );
  await act(c, "cancel", master.token);
  await reset();
  await inspire();
  first = await start();
  const terminalInspInput = await choice();
  await decide(first.cast.id, terminalInspInput);
  check(
    "Mestre encerra combate com reação após Inspiração",
    (await http("/combat/end", {})).status === 200,
  );
  check(
    "recibo anterior reflete cancelamento no fim",
    (await decide(first.cast.id, terminalInspInput)).data.cast.status ===
      "cancelled",
  );
  await prisma.combat.update({
    where: { id: combat.id },
    data: { status: "ACTIVE" },
  });
  await reset();
  const enemy = await prisma.creature.create({
    data: {
      name: "Criatura Fixture",
      hpCurrent: 100,
      hpMax: 100,
      armorClass: 1,
    },
  });
  creatures.push(enemy.id);
  const threat = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "CREATURE",
      creatureId: enemy.id,
      name: enemy.name,
      initiative: 1,
      dexterityMod: 0,
      hpCurrent: 100,
      hpMax: 100,
      spatialVisibility: "public",
    },
  });
  first = await start(19, { kind: "combatant", id: threat.id });
  c = await confirm();
  const npcDone = await act(c, "use");
  assert.equal(npcDone.status, 200, JSON.stringify(npcDone.data));
  const npcOccurrence = npcDone.data.cast.resolution.attacks[0];
  check(
    "ataque contra criatura pública preserva CA e PV privados",
    npcOccurrence.attack.targetAc === null &&
      npcOccurrence.damage.hpBefore === null &&
      npcOccurrence.damage.hpAfter === null,
  );
  check(
    "criatura recebe dano somente depois da reação",
    (await prisma.combatant.findUniqueOrThrow({ where: { id: threat.id } }))
      .hpCurrent! < 100,
  );
  // Fluxo HTTP completo: commit, retry da conjuração e retomada pelo card.
  let actual: any, actualBody: any;
  for (let attempt = 0; attempt < 12; attempt++) {
    await reset();
    actualBody = castBody("fire-bolt");
    actual = await http("/spells/cast-proof", actualBody);
    assert.equal(actual.status, 201, JSON.stringify(actual.data));
    casts.push(actual.data.cast.id);
    if (actual.data.cast.status === "resolving") break;
  }
  check(
    "HTTP real compromete magia e pausa antes de dano",
    actual.data.cast.status === "resolving" &&
      (await hp()) === 100 &&
      (await economy()).actionsUsed === 1,
  );
  check(
    "HTTP não expõe checkpoint, CA ou hash",
    !JSON.stringify(actual.data).includes("contextHash") &&
      !JSON.stringify(actual.data).includes("wordsSourceHash") &&
      !JSON.stringify(actual.data).includes("targetAc"),
  );
  const actualRetry = await http("/spells/cast-proof", actualBody);
  check(
    "retry original mantém cast e custo",
    actualRetry.status === 200 &&
      actualRetry.data.cast.id === actual.data.cast.id &&
      (await economy()).actionsUsed === 1,
  );
  const actualDecline = await act(await card(), "decline");
  check(
    "card retoma conjuração HTTP",
    actualDecline.data.cast.status === "resolved" && (await verdicts()) === 1,
  );
  check(
    "retry da conjuração traz resolução final",
    (await http("/spells/cast-proof", actualBody)).data.cast.status ===
      "resolved",
  );
  await reset();
  first = await start();
  check(
    "fim do combate cancela magia e fila",
    (await http("/combat/end", {})).status === 200 &&
      (
        await prisma.spellCast.findUniqueOrThrow({
          where: { id: first.cast.id },
        })
      ).status === "cancelled" &&
      (await prisma.reactionOpportunity.count({
        where: {
          combatId: combat.id,
          status: "pending",
          kind: "cutting-words",
        },
      })) === 0,
  );
  console.log(
    checks +
      " verificações de Palavras de Interrupção em ataques mágicos aprovadas.",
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

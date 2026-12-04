import { economyOf } from "../modules/shared/action-economy.js";
import { normalizeClassState } from "../modules/shared/classes.js";
/** Palavras de Interrupção: PostgreSQL descartável, fixtures próprias e API real. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { resolveAttack } from "../modules/combat/combat.service.js";
import { attackSchema } from "../modules/combat/combat.schema.js";
import { wordsCheckpoint } from "../modules/combat/cutting-words-checkpoint.js";
import { setBroadcaster } from "../realtime/hub.js";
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
const events: any[] = [];
setBroadcaster({
  toUser: (_id, e, p) => events.push({ e, p }),
  toMasters: (e, p) => events.push({ e, p, private: true }),
  toPlayers: (e, p) => events.push({ e, p }),
  toTable: (e, p) => events.push({ e, p }),
  presence() {},
  disconnectUser() {},
});
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  creatures: string[] = [];
let checks = 0;
const check = (s: string, v: unknown) => {
  assert.ok(v, s);
  checks++;
};
try {
  const user = async (role: "MASTER" | "PLAYER") => {
    const u = await prisma.user.create({
      data: {
        username: "palavras_" + randomUUID(),
        passwordHash: "fixture",
        displayName: "Palavras Fixture",
        role,
      },
    });
    users.push(u.id);
    return {
      u,
      token: signToken({
        sub: u.id,
        username: u.username,
        displayName: u.displayName,
        role,
      }),
      actor: { userId: u.id, username: u.username, role },
    };
  };
  const source = await user("PLAYER"),
    bard = await user("PLAYER"),
    master = await user("MASTER");
  const attacker = await prisma.character.create({
    data: {
      userId: source.u.id,
      name: "Atacante Fixture",
      creationFinalized: true,
      hpCurrent: 100,
      hpMax: 100,
      strength: 16,
      classes: [{ classKey: "fighter", level: 5 }],
      attacks: [
        {
          id: "blade",
          name: "Espada Fixture",
          attackBonus: 20,
          damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
          reachFeet: 5,
        },
      ],
    },
  });
  chars.push(attacker.id);
  const target = await prisma.character.create({
    data: {
      userId: bard.u.id,
      name: "Bardo Fixture",
      creationFinalized: true,
      hpCurrent: 100,
      hpMax: 100,
      armorClass: 10,
      charisma: 16,
      classes: [
        { classKey: "bard", level: 9, subclass: "Colégio do Conhecimento" },
      ],
      classState: { active: [], used: {}, choices: {} },
    },
  });
  chars.push(target.id);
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
            characterId: attacker.id,
            ownerUserId: source.u.id,
            name: attacker.name,
            initiative: 20,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            elevationFeet: 0,
            turnEconomy: {
              actionsGranted: 1,
              actionsUsed: 0,
              movementBudget: 9,
              reactionAvailable: true,
            },
          },
          {
            kind: "CHARACTER",
            characterId: target.id,
            ownerUserId: bard.u.id,
            name: target.name,
            initiative: 10,
            dexterityMod: 0,
            spatialPosition: { xFeet: 5, yFeet: 0 },
            elevationFeet: 0,
            turnEconomy: {
              actionsGranted: 1,
              actionsUsed: 0,
              movementBudget: 9,
              reactionAvailable: true,
            },
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const src = combat.combatants.find((u) => u.characterId === attacker.id)!,
    dst = combat.combatants.find((u) => u.characterId === target.id)!;
  const fresh = () =>
      prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }),
    b = () => prisma.character.findUniqueOrThrow({ where: { id: target.id } });
  const http = async (path: string, body?: unknown, token = bard.token) => {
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
  const cards = async (token = bard.token) =>
    (await http(`/combat/${combat.id}/resolution-requests`, undefined, token))
      .data.requests;
  const word = async (token = bard.token) =>
    (await cards(token)).find((c: any) => c.cuttingWords)?.cuttingWords;
  const decision = async (
    v: any,
    action: string,
    token = bard.token,
    extra: any = {},
  ) =>
    http(
      `/combat/cutting-words/${combat.id}/${v.id}`,
      {
        action,
        expectedVersion: (await b()).version,
        expectedCombatVersion: (await fresh()).version,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  const reset = async () => {
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: chars } },
    });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    await prisma.combatOperation.deleteMany({ where: { combatId: combat.id } });
    await prisma.character.update({
      where: { id: target.id },
      data: {
        hpCurrent: 100,
        mechanicalState: {},
        deathState: {},
        raceResistances: [],
        hpTemp: 0,
        classState: { active: [], used: {}, choices: {} },
        version: { increment: 1 },
      },
    });
    await prisma.character.update({
      where: { id: attacker.id },
      data: { mechanicalState: {}, version: { increment: 1 } },
    });
    await prisma.combatant.update({
      where: { id: src.id },
      data: {
        turnEconomy: {
          actionsGranted: 1,
          actionsUsed: 0,
          movementBudget: 9,
          reactionAvailable: true,
        },
      },
    });
    await prisma.combatant.update({
      where: { id: dst.id },
      data: {
        spatialPosition: { xFeet: 5, yFeet: 0 },
        turnEconomy: {
          actionsGranted: 1,
          actionsUsed: 0,
          movementBudget: 9,
          reactionAvailable: true,
        },
      },
    });
  };
  const start = async (roll = 20) => {
    const input = attackSchema.parse({
      combatId: combat.id,
      expectedVersion: (await fresh()).version,
      operationId: randomUUID(),
      attackerCombatantId: src.id,
      targetCombatantId: dst.id,
      attackId: "blade",
    });
    const from = events.length;
    const response = await resolveAttack(source.actor, input, {
      roll: () => roll,
    });
    return { input, response, from };
  };

  const setup = async (mixed = false, small = false) => {
    await reset();
    await prisma.character.update({
      where: { id: attacker.id },
      data: {
        attacks: [
          {
            id: "blade",
            name: "Espada Fixture",
            attackBonus: 20,
            damage: {
              count: small ? 1 : 2,
              sides: small ? 2 : 6,
              bonus: small ? 0 : 10,
              type: "Cortante",
            },
            extraDamages: mixed
              ? [{ count: 2, sides: 6, bonus: 10, type: "Fogo" }]
              : [],
            reachFeet: 5,
          },
        ],
      },
    });
  };
  const checkpoint = async () =>
    wordsCheckpoint(
      (
        await prisma.combatOperation.findFirstOrThrow({
          where: {
            combatId: combat.id,
            snapshot: { path: ["pendingWords", "status"], equals: "pending" },
          },
        })
      ).snapshot,
    )!;
  const used = async () =>
    normalizeClassState((await b()).classState).used["bardic-inspiration"] ?? 0;
  const confirm = async () => {
    const c = await word(master.token);
    const response = await decision(c, "confirm", master.token, {
      applies: true,
    });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return word();
  };
  await setup();
  let started = await start(),
    cp = await checkpoint(),
    card = await word();
  check(
    "crítico oferece reação de dano, sem reduzir acerto automático",
    card.context === "damage" &&
      cp.damage &&
      cp.base.selection.naturalRoll === 20,
  );
  check(
    "crítico congela dados dobrados",
    cp.damage!.breakdowns[0].parts[0].rolls.length === 4,
  );
  check(
    "PV, morte e concentração intactos durante pausa",
    (await b()).hpCurrent === 100 && (await b()).deathState !== null,
  );
  check(
    "card mostra dano bruto e parcela sem CA",
    card.total === cp.damage!.components[0].rawAmount &&
      card.damageComponents.length === 1 &&
      !JSON.stringify(card).includes("targetArmorClass"),
  );
  check(
    "não publicou dano/ataque antes da reação",
    !events
      .slice(started.from)
      .some((e) => e.e === "combat:attack" || e.p?.kind === "damage"),
  );
  check(
    "não permite Mestre gastar",
    (await decision(card, "use", master.token)).status === 403,
  );
  check(
    "não permite fonte gastar pelo Bardo",
    (await decision(card, "use", source.token)).status === 403,
  );
  check(
    "sem confirmação não consome",
    (await decision(card, "use")).status === 409 && (await used()) === 0,
  );
  check(
    "valor de dado enviado recusado",
    (await decision(card, "use", bard.token, { value: 8 })).status === 400,
  );
  card = await confirm();
  const original = JSON.parse(JSON.stringify(cp.damage));
  const answer = {
    action: "use",
    expectedVersion: card.characterVersion,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  const path = `/combat/cutting-words/${combat.id}/${card.id}`;
  let done = await http(path, answer);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  let result = done.data.result;
  const reduction =
    original.components[0].rawAmount - result.components[0].rolled;
  check(
    "subtrai d8 do dano, preserva acerto e crítico",
    reduction >= 1 &&
      reduction <= 8 &&
      result.attackRoll === 20 &&
      result.critical &&
      result.hit,
  );
  check(
    "dados originais mantidos",
    JSON.stringify(result.components[0].breakdown.parts[0].rolls) ===
      JSON.stringify(original.breakdowns[0].parts[0].rolls),
  );
  check(
    "dano aplicado uma vez",
    (await b()).hpCurrent === 100 - result.damageRolled,
  );
  check(
    "gasta uma reação e Inspiração",
    (await used()) === 1 &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  const hp = (await b()).hpCurrent;
  check(
    "retry idempotente",
    (await http(path, answer)).data.replayed &&
      (await b()).hpCurrent === hp &&
      (await used()) === 1,
  );
  check(
    "payload diferente recusa mesma chave",
    (await http(path, { ...answer, damageComponentIndex: 1 })).data.error ===
      "IDEMPOTENCY_KEY_REUSED",
  );
  check(
    "retry ataque original traz resultado final",
    (await resolveAttack(source.actor, started.input)).result?.damageRolled ===
      result.damageRolled,
  );
  await setup(true);
  await prisma.character.update({
    where: { id: target.id },
    data: { raceResistances: ["Fogo"] },
  });
  started = await start();
  cp = await checkpoint();
  card = await confirm();
  check(
    "duas parcelas exigem escolha explícita",
    (await decision(card, "use")).data.error === "DAMAGE_COMPONENT_REQUIRED" &&
      (await used()) === 0,
  );
  check(
    "índice inexistente recusado",
    (await decision(card, "use", bard.token, { damageComponentIndex: 7 }))
      .status === 400 && (await used()) === 0,
  );
  done = await decision(card, "use", bard.token, { damageComponentIndex: 1 });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  result = done.data.result;
  const physical = cp.damage!.components[0].rawAmount,
    fire = cp.damage!.components[1].rawAmount,
    reducedFire = result.components[1].rolled;
  check(
    "Bardo escolhe fogo sem alterar cortante",
    result.components[0].rolled === physical && reducedFire < fire,
  );
  check(
    "redução antes da resistência",
    result.components[1].applied === Math.floor(reducedFire / 2) &&
      result.damageRolled === physical + Math.floor(reducedFire / 2),
  );
  await setup(true, true);
  started = await start();
  card = await confirm();
  done = await decision(card, "use", bard.token, { damageComponentIndex: 0 });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  check(
    "não transfere sobra para outro tipo",
    done.data.result.components[1].breakdown.parts.every(
      (p: any) => p.label !== "Palavras de Interrupção",
    ) && done.data.result.components[0].rolled >= 0,
  );
  await setup(false, true);
  await prisma.character.update({
    where: { id: attacker.id },
    data: {
      attacks: [
        {
          id: "blade",
          name: "Dano mínimo",
          attackBonus: 20,
          damage: { count: 1, sides: 2, bonus: 0, type: "Cortante" },
          reachFeet: 5,
        },
      ],
    },
  });
  started = await start();
  cp = await checkpoint();
  card = await confirm();
  done = await decision(card, "use");
  assert.equal(done.status, 200, JSON.stringify(done.data));
  const lastPart = done.data.result.components[0].breakdown.parts.at(-1);
  check(
    "limita dano a zero",
    done.data.result.damageRolled ===
      Math.max(0, cp.damage!.components[0].rawAmount - lastPart.rolls[0]) &&
      (await b()).hpCurrent === 100 - done.data.result.damageRolled,
  );
  check(
    "zero não dispara morte ou concentração",
    (await prisma.deathOperation.count({ where: { entityId: target.id } })) ===
      0,
  );
  await setup();
  started = await start();
  cp = await checkpoint();
  done = await decision(await word(), "decline");
  check(
    "recusar mantém dano original",
    done.status === 200 &&
      done.data.result.damageRolled === cp.damage!.components[0].rawAmount &&
      (await used()) === 0,
  );
  await setup();
  started = await start(12);
  check(
    "ataque comum começa com reação de ataque",
    (await word()).context !== "damage",
  );
  const attackCard = await word();
  const declineInput = {
    action: "decline",
    expectedVersion: attackCard.characterVersion,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  const attackPath = `/combat/cutting-words/${combat.id}/${attackCard.id}`;
  await http(attackPath, declineInput);
  const retryStage = await http(attackPath, declineInput);
  check(
    "retry na transição não expõe checkpoint",
    retryStage.status === 200 &&
      !("pendingWords" in retryStage.data) &&
      !JSON.stringify(retryStage.data).includes("sourceHash") &&
      !JSON.stringify(retryStage.data).includes("targetArmorClass"),
  );
  card = await word();
  check(
    "recusar ataque oferece dano depois",
    card.context === "damage" && (await b()).hpCurrent === 100,
  );
  await decision(card, "decline");
  check(
    "recibo inicial conclui após as duas fases",
    !!(await resolveAttack(source.actor, started.input)).result,
  );
  await setup();
  started = await start(12);
  card = await confirm();
  done = await decision(card, "use");
  check(
    "usar reação no ataque impede novo uso no dano",
    done.status === 200 && done.data.result !== null && !(await word()),
  );
  await setup();
  started = await start();
  card = await word(master.token);
  done = await decision(card, "cancel", master.token);
  check(
    "Mestre cancela sem aplicar dano",
    done.status === 200 &&
      (await b()).hpCurrent === 100 &&
      (await used()) === 0,
  );
  await setup();
  started = await start();
  await prisma.character.update({
    where: { id: target.id },
    data: { version: { increment: 1 } },
  });
  card = await word();
  check(
    "mudança de contexto recusa uso",
    (await decision(card, "use")).data.error === "ATTACK_CONTEXT_CHANGED",
  );
  check(
    "contexto alterado permite cancelamento",
    (await decision(card, "cancel", master.token)).status === 200,
  );
  await setup();
  started = await start();
  card = await confirm();
  cp = await checkpoint();
  assert.match(target.id, /^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION smoke_cure_wounds.fixture_reject_words_damage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${target.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$`,
  );
  try {
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER fixture_reject_words_damage BEFORE UPDATE ON smoke_cure_wounds.characters FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_words_damage()",
    );
    const failed = await decision(card, "use");
    check(
      "falha de PV reverte consumo",
      failed.status === 500 &&
        (await used()) === 0 &&
        (await b()).hpCurrent === 100,
    );
    check(
      "rollback preserva todos os dados",
      JSON.stringify((await checkpoint()).damage) === JSON.stringify(cp.damage),
    );
  } finally {
    await prisma.$executeRawUnsafe(
      "DROP TRIGGER IF EXISTS fixture_reject_words_damage ON smoke_cure_wounds.characters",
    );
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION smoke_cure_wounds.fixture_reject_words_damage()",
    );
  }
  check(
    "retomada após rollback conclui",
    (await decision(await word(), "use")).status === 200 &&
      (await used()) === 1,
  );
  await setup(true);
  started = await start();
  card = await confirm();
  const raceInput = {
    action: "use",
    damageComponentIndex: 1,
    expectedVersion: card.characterVersion,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  const race = await Promise.all([
    http(`/combat/cutting-words/${combat.id}/${card.id}`, raceInput),
    http(`/combat/cutting-words/${combat.id}/${card.id}`, raceInput),
  ]);
  check(
    "retry concorrente único",
    race.every((r) => r.status === 200) &&
      race.filter((r) => r.data.replayed).length === 1 &&
      (await used()) === 1,
  );
  await setup();
  const second = await user("PLAYER");
  const secondChar = await prisma.character.create({
    data: {
      userId: second.u.id,
      name: "Segundo Bardo Fixture",
      hpCurrent: 100,
      hpMax: 100,
      charisma: 16,
      classes: [{ classKey: "bard", level: 10, subclass: "lore" }],
      classState: {},
    },
  });
  chars.push(secondChar.id);
  const secondUnit = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "CHARACTER",
      characterId: secondChar.id,
      ownerUserId: second.u.id,
      name: secondChar.name,
      initiative: 5,
      dexterityMod: 0,
      spatialPosition: { xFeet: 10, yFeet: 0 },
      elevationFeet: 0,
      turnEconomy: { reactionAvailable: true },
    },
  });
  started = await start();
  cp = await checkpoint();
  card = await confirm();
  const firstDecision = {
    action: "use",
    expectedVersion: card.characterVersion,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  const firstPath = `/combat/cutting-words/${combat.id}/${card.id}`;
  done = await http(firstPath, firstDecision);
  check(
    "primeiro Bardo mantém dano em espera",
    done.status === 200 &&
      done.data.result === null &&
      (await b()).hpCurrent === 100,
  );
  const nextCard = await word(second.token);
  check(
    "segundo Bardo recebe total reduzido e dado do seu nível",
    nextCard.total < cp.damage!.components[0].rawAmount &&
      nextCard.sides === 10,
  );
  const otherDone = await http(
    `/combat/cutting-words/${combat.id}/${nextCard.id}`,
    {
      action: "decline",
      expectedVersion: secondChar.version,
      expectedCombatVersion: (await fresh()).version,
      operationId: randomUUID(),
    },
    second.token,
  );
  check(
    "segundo Bardo conclui sem rerrolar dano",
    otherDone.status === 200 &&
      JSON.stringify(
        otherDone.data.result.components[0].breakdown.parts[0].rolls,
      ) === JSON.stringify(cp.damage!.breakdowns[0].parts[0].rolls),
  );
  check(
    "recibo intermediário recebe resultado final",
    !!(await http(firstPath, firstDecision)).data.result,
  );
  await prisma.combatant.delete({ where: { id: secondUnit.id } });
  // Criatura pública também usa o checkpoint de dano, sem expor PV ou CA.
  await setup();
  const creature = await prisma.creature.create({
    data: {
      name: "Garra Fixture",
      hpCurrent: 100,
      hpMax: 100,
      armorClass: 12,
      attacks: [
        {
          id: "claw",
          name: "Garra",
          attackBonus: 20,
          damage: { count: 1, sides: 6, bonus: 10, type: "Cortante" },
          reachFeet: 5,
        },
      ],
    },
  });
  creatures.push(creature.id);
  const npc = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "CREATURE",
      creatureId: creature.id,
      name: creature.name,
      initiative: 30,
      dexterityMod: 0,
      hpCurrent: 100,
      hpMax: 100,
      sideKey: "hostile",
      spatialVisibility: "public",
      spatialPosition: { xFeet: 0, yFeet: 0 },
      elevationFeet: 0,
      turnEconomy: { actionsGranted: 1, actionsUsed: 0, movementBudget: 9 },
    },
  });
  const npcInput = attackSchema.parse({
    combatId: combat.id,
    expectedVersion: (await fresh()).version,
    operationId: randomUUID(),
    attackerCombatantId: npc.id,
    targetCombatantId: dst.id,
    attackId: "claw",
  });
  const npcAttack = await resolveAttack(master.actor, npcInput, {
    roll: () => 20,
  });
  check(
    "criatura pública pausa dano",
    npcAttack.result === null && (await word()).context === "damage",
  );
  card = await confirm();
  check(
    "Bardo reduz dano de criatura",
    (await decision(card, "use")).status === 200 && (await b()).hpCurrent < 100,
  );
  await prisma.combatant.delete({ where: { id: npc.id } });
  await setup(true);
  started = await start();
  card = await confirm();
  if (process.env.DAMAGE_WORDS_CARD_OUTPUT)
    writeFileSync(
      process.env.DAMAGE_WORDS_CARD_OUTPUT,
      JSON.stringify({ player: card, master: await word(master.token) }),
    );
  await http("/combat/end", {}, master.token);
  check(
    "fim do combate cancela dano pendente",
    !(await word()) &&
      (await b()).hpCurrent === 100 &&
      (await resolveAttack(source.actor, started.input)).result === null,
  );
  console.log(
    checks +
      " verificações de Palavras de Interrupção na rolagem de dano aprovadas.",
  );
} finally {
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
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

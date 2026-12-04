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
  const rawDecision = async (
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
  // Estes casos verificam a reação de ATAQUE; recusam explicitamente a nova
  // janela de DANO para conferir o mesmo desfecho final sem gastar outro recurso.
  const settleDamage = async (response: any) => {
    for (
      let i = 0;
      i < 8 && response.status === 200 && response.data.result === null;
      i++
    ) {
      const op = await prisma.combatOperation.findFirst({
        where: {
          combatId: combat.id,
          snapshot: { path: ["pendingWords", "status"], equals: "pending" },
        },
      });
      const cp = wordsCheckpoint(op?.snapshot);
      if (!cp?.damage) break;
      const row = await prisma.reactionOpportunity.findFirstOrThrow({
        where: {
          combatId: combat.id,
          kind: "cutting-words",
          status: "pending",
          resolution: { path: ["parentId"], equals: op!.operationId },
        },
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      });
      assert.ok(users.includes(row.reactorUserId!));
      const u = await prisma.user.findUniqueOrThrow({
        where: { id: row.reactorUserId! },
      });
      const token = signToken({
        sub: u.id,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
      });
      const card = await word(token);
      response = await rawDecision(card, "decline", token);
    }
    return response;
  };
  const decision = async (...args: Parameters<typeof rawDecision>) =>
    settleDamage(await rawDecision(...args));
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
  const start = async (roll = 12) => {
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
  let started = await start();
  check("Ataque pausa sem resultado", started.response.result === null);
  check(
    "Não publica veredito nem dano",
    !events.slice(started.from).some((e) => e.e === "combat:attack") &&
      (await b()).hpCurrent === 100,
  );
  let card = await word();
  check(
    "Card tem d20 e total, sem CA",
    card.natural === 12 && card.total === 32 && !("targetArmorClass" in card),
  );
  check(
    "Outro jogador não recebe decisão",
    (await word(source.token)) === undefined,
  );
  check(
    "Mestre recebe adjudicação",
    (await word(master.token)).canConfirm === true,
  );
  check(
    "Sem confirmação não gasta recurso",
    (await decision(card, "use")).status === 409 &&
      (await b()).classState !== null &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      )["reactionAvailable"] === false,
  );
  check(
    "Mestre não gasta reação do jogador",
    (await decision(card, "use", master.token)).status === 403,
  );
  check(
    "Jogador não confirma seus próprios fatos",
    (await decision(card, "confirm", bard.token, { applies: true })).status ===
      403,
  );
  check(
    "Passar turno é bloqueado",
    (await http("/combat/next-turn", {}, master.token)).status === 409,
  );
  check(
    "Confirmação do Mestre é aceita",
    (await decision(card, "confirm", master.token, { applies: true }))
      .status === 200,
  );
  card = await word();
  check("Dono recebe botão de uso após confirmação", card.canUse);
  const body = {
    action: "use",
    expectedVersion: (await b()).version,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  let done = await http(`/combat/cutting-words/${combat.id}/${card.id}`, body);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  check("Retoma com o mesmo d20", done.data.result.attackRoll === 12);
  check(
    "Redução é dado do Bardo, rolado no servidor",
    done.data.result.attackTotal >= 24 && done.data.result.attackTotal <= 31,
  );
  check(
    "Gasta exatamente um uso",
    normalizeClassState((await b()).classState)["used"][
      "bardic-inspiration"
    ] === 1,
  );
  check(
    "Gasta Reação e não Ação do Bardo",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
        .turnEconomy,
    )["reactionAvailable"] === false &&
      economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      )["actionsUsed"] === 0,
  );
  check(
    "Ataque não cobra a Ação novamente",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
        .turnEconomy,
    )["actionsUsed"] === 1,
  );
  const hp = (await b()).hpCurrent;
  check(
    "Replay não repete dano",
    (await http(`/combat/cutting-words/${combat.id}/${card.id}`, body))
      .status === 200 && (await b()).hpCurrent === hp,
  );
  check(
    "Retry do ataque original devolve conclusão",
    (await resolveAttack(source.actor, started.input)).result?.attackRoll ===
      12,
  );
  await reset();
  started = await start();
  card = await word();
  const declined = await decision(card, "decline");
  check(
    "Recusar conclui sem reduzir",
    declined.status === 200 && declined.data.result.attackTotal === 32,
  );
  check(
    "Recusar não gasta uso nem Reação",
    !normalizeClassState((await b()).classState)["used"][
      "bardic-inspiration"
    ] &&
      economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
          .turnEconomy,
      )["reactionAvailable"] === true,
  );
  await reset();
  await prisma.effectInstance.create({
    data: {
      definitionId: "feature.bardic-inspiration.d8",
      label: "Inspiração Fixture",
      sourceType: "feature",
      sourceId: randomUUID(),
      sourceEntityKind: "character",
      sourceEntityId: target.id,
      targetEntityKind: "character",
      targetEntityId: attacker.id,
      createdBy: master.u.id,
      visibility: "public",
      status: "active",
      modifiers: [],
      conditions: [],
      turnTriggers: [],
    },
  });
  started = await start();
  const inspiration = (await cards(source.token)).find(
    (c: any) => c.inspirationDecision,
  )?.inspirationDecision;
  check("Inspiração é oferecida primeiro", !!inspiration && !(await word()));
  const inspirationAnswer = {
    useInspiration: true,
    expectedVersion: inspiration.characterVersion,
    expectedTestVersion: 1,
    expectedCombatVersion: inspiration.combatVersion,
    operationId: randomUUID(),
  };
  const inspired = await http(
    `/combat/weapon-inspiration/${combat.id}/${started.input.operationId}/decide`,
    inspirationAnswer,
    source.token,
  );
  assert.equal(inspired.status, 200, JSON.stringify(inspired.data));
  const retryPending = await http(
    `/combat/weapon-inspiration/${combat.id}/${started.input.operationId}/decide`,
    inspirationAnswer,
    source.token,
  );
  check(
    "Retry da Inspiração não revela o checkpoint interno",
    retryPending.status === 200 &&
      !("pendingWords" in retryPending.data) &&
      !JSON.stringify(retryPending.data).includes("targetArmorClass"),
  );
  card = await word();
  check(
    "Depois da Inspiração abre Palavras sem resolver dano",
    !!card && (await b()).hpCurrent === 100 && card.total >= 33,
  );
  await decision(card, "decline");
  check(
    "Recibo original conclui também após as duas decisões",
    (await resolveAttack(source.actor, started.input)).result?.attackRoll ===
      12,
  );
  await reset();
  started = await start();
  card = await word();
  check(
    "Cancelamento exclusivo do Mestre",
    (await decision(card, "cancel")).status === 403,
  );
  check(
    "Mestre cancela e preserva custo do ataque",
    (await decision(card, "cancel", master.token)).status === 200 &&
      (await b()).hpCurrent === 100 &&
      economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
          .turnEconomy,
      )["actionsUsed"] === 1,
  );
  await reset();
  await prisma.character.update({
    where: { id: attacker.id },
    data: {
      mechanicalState: {
        conditions: [
          {
            id: randomUUID(),
            condition: "deafened",
            appliedAt: new Date().toISOString(),
          },
        ],
      },
    },
  });
  check(
    "Surdez comprovada não abre janela",
    (await start()).response.result !== null && !(await word()),
  );
  await reset();
  await prisma.character.update({
    where: { id: target.id },
    data: {
      mechanicalState: {
        conditions: [
          {
            id: randomUUID(),
            condition: "blinded",
            appliedAt: new Date().toISOString(),
          },
        ],
      },
    },
  });
  check(
    "Bardo cego não recebe janela",
    (await start()).response.result !== null,
  );
  await reset();
  check(
    "20 natural não oferece redução inútil de ataque",
    (
      await (async () => {
        const critical = await start(20);
        if (critical.response.result) return critical.response;
        const c = await word();
        assert.equal(c.context, "damage");
        return (await decision(c, "decline")).data;
      })()
    ).result !== null && !(await word()),
  );

  await reset();
  started = await start();
  card = await word();
  await decision(card, "confirm", master.token, { applies: true });
  const raceBody = {
    action: "use",
    expectedVersion: (await b()).version,
    expectedCombatVersion: (await fresh()).version,
    operationId: randomUUID(),
  };
  const race = await Promise.all([
    http(`/combat/cutting-words/${combat.id}/${card.id}`, raceBody),
    http(`/combat/cutting-words/${combat.id}/${card.id}`, {
      ...raceBody,
      operationId: randomUUID(),
    }),
  ]);
  check(
    "Concorrência de decisões tem um único vencedor",
    race.filter((r) => r.status === 200).length === 1 &&
      race.filter((r) => r.status === 409).length === 1,
  );
  check(
    "Concorrência consome somente um uso",
    normalizeClassState((await b()).classState)["used"][
      "bardic-inspiration"
    ] === 1,
  );
  await reset();
  started = await start();
  card = await word();
  await decision(card, "confirm", master.token, { applies: true });
  await prisma.character.update({
    where: { id: target.id },
    data: { version: { increment: 1 } },
  });
  check(
    "Alteração em voo é detectada",
    (await decision(card, "use")).data.error === "ATTACK_CONTEXT_CHANGED",
  );
  check(
    "Mestre cancela mesmo com contexto alterado",
    (await decision(card, "cancel", master.token)).status === 200,
  );
  await reset();
  started = await start();
  card = await word();
  await decision(card, "confirm", master.token, { applies: true });
  assert.match(target.id, /^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION smoke_cure_wounds.fixture_reject_words_damage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${target.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada'; END IF; RETURN NEW; END $$`,
  );
  try {
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER fixture_reject_words_damage BEFORE UPDATE ON smoke_cure_wounds.characters FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_words_damage()",
    );
    const failure = await decision(card, "use");
    check(
      "Falha no dano reverte uso e Reação",
      failure.status === 500 &&
        !normalizeClassState((await b()).classState)["used"][
          "bardic-inspiration"
        ] &&
        economyOf(
          (await prisma.combatant.findUniqueOrThrow({ where: { id: dst.id } }))
            .turnEconomy,
        )["reactionAvailable"] === true,
    );
    check(
      "Falha mantém o checkpoint e o mesmo d20",
      (await word()).natural === 12,
    );
  } finally {
    await prisma.$executeRawUnsafe(
      "DROP TRIGGER IF EXISTS fixture_reject_words_damage ON smoke_cure_wounds.characters",
    );
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION smoke_cure_wounds.fixture_reject_words_damage()",
    );
  }
  await decision(await word(), "decline");
  await reset();
  const second = await user("PLAYER");
  const secondCharacter = await prisma.character.create({
    data: {
      userId: second.u.id,
      name: "Segundo Bardo Fixture",
      hpCurrent: 100,
      hpMax: 100,
      charisma: 16,
      classes: [
        { classKey: "bard", level: 9, subclass: "Colégio do Conhecimento" },
      ],
      classState: { active: [], used: {}, choices: {} },
    },
  });
  chars.push(secondCharacter.id);
  const secondUnit = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "CHARACTER",
      characterId: secondCharacter.id,
      ownerUserId: second.u.id,
      name: secondCharacter.name,
      initiative: 5,
      dexterityMod: 0,
      spatialPosition: { xFeet: 10, yFeet: 0 },
      elevationFeet: 0,
      turnEconomy: {
        actionsGranted: 1,
        actionsUsed: 0,
        movementBudget: 9,
        reactionAvailable: true,
      },
    },
  });
  started = await start();
  card = await word();
  const firstPassed = await decision(card, "decline");
  check(
    "Primeiro Bardo recusa e mantém ataque pausado",
    firstPassed.status === 200 && firstPassed.data.result === null,
  );
  const secondCard = await word(second.token);
  check("Fila avança na ordem de iniciativa", !!secondCard && !(await word()));
  await decision(secondCard, "confirm", master.token, { applies: true });
  const secondDone = await settleDamage(
    await http(
      `/combat/cutting-words/${combat.id}/${secondCard.id}`,
      {
        action: "use",
        expectedVersion: secondCard.characterVersion,
        expectedCombatVersion: (await fresh()).version,
        operationId: randomUUID(),
      },
      second.token,
    ),
  );
  check(
    "Segundo Bardo conclui o mesmo ataque",
    secondDone.status === 200 && secondDone.data.result.attackRoll === 12,
  );
  await reset();
  await prisma.character.update({
    where: { id: target.id },
    data: { mechanicalState: { bard: { soundBlocked: true } } },
  });
  await prisma.combatant.update({
    where: { id: secondUnit.id },
    data: { spatialPosition: { xFeet: 70, yFeet: 0 } },
  });
  check(
    "Alcance comprovado maior que 18 m não permite reação",
    (await start()).response.result !== null && !(await word(second.token)),
  );
  await prisma.combatant.delete({ where: { id: secondUnit.id } });
  await reset();
  started = await start();
  card = await word();
  if (process.env.CUTTING_WORDS_FIXTURE_OUTPUT)
    writeFileSync(
      process.env.CUTTING_WORDS_FIXTURE_OUTPUT,
      JSON.stringify({ player: card, master: await word(master.token) }),
    );
  await http("/combat/end", {}, master.token);
  check(
    "Encerrar combate limpa a janela",
    !(await word()) && (await fresh()).status === "ENDED",
  );

  const creature = await prisma.creature.create({
    data: {
      name: "Inimigo Fixture",
      hpCurrent: 30,
      hpMax: 30,
      armorClass: 12,
      attacks: [
        {
          id: "claw",
          name: "Garra Fixture",
          attackBonus: 20,
          damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
          reachFeet: 5,
        },
      ],
    },
  });
  creatures.push(creature.id);
  await prisma.character.update({
    where: { id: target.id },
    data: { hpCurrent: 100, classState: { active: [], used: {}, choices: {} } },
  });
  const npcCombat = await prisma.combat.create({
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
            kind: "CREATURE",
            creatureId: creature.id,
            name: creature.name,
            initiative: 30,
            dexterityMod: 0,
            hpCurrent: 30,
            hpMax: 30,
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
  combats.push(npcCombat.id);
  const enemy = npcCombat.combatants.find((u) => u.creatureId)!,
    victim = npcCombat.combatants.find((u) => u.characterId)!;
  const npcInput = attackSchema.parse({
    combatId: npcCombat.id,
    expectedVersion: npcCombat.version,
    operationId: randomUUID(),
    attackerCombatantId: enemy.id,
    targetCombatantId: victim.id,
    attackId: "claw",
  });
  const pendingNPC = await resolveAttack(master.actor, npcInput, {
    roll: () => 12,
  });
  check("Ataque de criatura também pausa", pendingNPC.result === null);
  let npcCard = (
    await http(`/combat/${npcCombat.id}/resolution-requests`)
  ).data.requests.find((r: any) => r.cuttingWords).cuttingWords;
  const npcAnswer = async (action: string, token: string, extra: any = {}) =>
    http(
      `/combat/cutting-words/${npcCombat.id}/${npcCard.id}`,
      {
        action,
        expectedVersion: (await b()).version,
        expectedCombatVersion: (
          await prisma.combat.findUniqueOrThrow({ where: { id: npcCombat.id } })
        ).version,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  check(
    "Mestre confirma janela do ataque da criatura",
    (await npcAnswer("confirm", master.token, { applies: true })).status ===
      200,
  );
  const npcDone = await npcAnswer("use", bard.token);
  assert.equal(npcDone.status, 200, JSON.stringify(npcDone.data));
  check(
    "Bardo resolve ataque da criatura sem assumir autoridade do Mestre",
    npcDone.data.result.attackRoll === 12 &&
      npcDone.data.result.attackTotal < 32 &&
      npcDone.data.combat.combatants.find((u: any) => u.id === enemy.id)
        .hpCurrent === null &&
      npcDone.data.combat.legendaryWindow === null &&
      npcDone.data.combat.hostilityPrompts.length === 0,
  );
  console.log(
    checks +
      " verificações de Palavras de Interrupção em ataques comuns aprovadas.",
  );
} finally {
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

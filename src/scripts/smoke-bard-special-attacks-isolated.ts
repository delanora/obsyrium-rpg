/** Janelas do Bardo em contextos especiais, somente fixtures descartáveis. */
import { Prisma } from "@prisma/client";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { setBroadcaster } from "../realtime/hub.js";
import { resolveAttack } from "../modules/combat/combat.service.js";
import { resolveOpportunityAttack } from "../modules/combat/spatial/opportunity-attack.service.js";
import { useLegendaryAction } from "../modules/combat/legendary.service.js";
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
  toMasters() {},
  toPlayers() {},
  toTable() {},
  presence() {},
  disconnectUser() {},
});
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  creatures: string[] = [];
let checks = 0;
const check = (s: string, b: unknown) => {
  assert.ok(b, s);
  checks++;
};
try {
  const make = async (role: "PLAYER" | "MASTER", classes: any[]) => {
    const u = await prisma.user.create({
      data: {
        username: "bard_special_" + randomUUID(),
        displayName: "Especial Fixture",
        passwordHash: "fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name: "Especial Fixture",
        creationFinalized: true,
        classes,
        charisma: 16,
        hpCurrent: 200,
        hpMax: 200,
        armorClass: 10,
        attacks: [
          {
            id: "blade",
            name: "Espada Fixture",
            attackBonus: 20,
            reachFeet: 5,
            damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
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
  const source = await make("PLAYER", [
      { classKey: "barbarian", level: 14, subclass: "berserker" },
    ]),
    bard = await make("PLAYER", [
      { classKey: "bard", level: 9, subclass: "lore" },
    ]),
    master = await make("MASTER", []);
  const template = await prisma.creature.create({
    data: {
      name: "Criatura Especial Fixture",
      hpCurrent: 200,
      hpMax: 200,
      legendaryActionsMax: 3,
      attacks: [
        {
          id: "claw",
          name: "Garra Fixture",
          attackBonus: 20,
          reachFeet: 5,
          damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
        },
      ],
      abilities: [
        {
          id: "legendary-claw",
          name: "Garra lendária",
          cost: "legendary",
          execution: "legendary-attack",
          legendaryCost: 1,
          legendaryAttackId: "claw",
        },
      ],
    },
  });
  creatures.push(template.id);
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      round: 1,
      currentIndex: 0,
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
            characterId: source.c.id,
            ownerUserId: source.u.id,
            name: source.c.name,
            initiative: 30,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            elevationFeet: 0,
          },
          {
            kind: "CHARACTER",
            characterId: bard.c.id,
            ownerUserId: bard.u.id,
            name: bard.c.name,
            initiative: 20,
            dexterityMod: 0,
            spatialPosition: { xFeet: 5, yFeet: 0 },
            elevationFeet: 0,
          },
          {
            kind: "CREATURE",
            creatureId: template.id,
            name: template.name,
            hpCurrent: 200,
            hpMax: 200,
            initiative: 10,
            dexterityMod: 0,
            spatialPosition: { xFeet: 5, yFeet: 5 },
            elevationFeet: 0,
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const src = combat.combatants.find((u) => u.characterId === source.c.id)!,
    dst = combat.combatants.find((u) => u.characterId === bard.c.id)!,
    npc = combat.combatants.find((u) => u.creatureId === template.id)!;
  const cv = async () =>
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .version,
    bc = () => prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }),
    unit = (id: string) =>
      prisma.combatant.findUniqueOrThrow({ where: { id } });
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
  const word = async () => {
    const r = await http(`/combat/${combat.id}/resolution-requests`);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.requests.find((c: any) => c.cuttingWords)?.cuttingWords;
  };
  const act = async (w: any, action: string, extra = {}, token = bard.token) =>
    http(
      `/combat/cutting-words/${combat.id}/${w.id}`,
      {
        action,
        expectedCombatVersion: await cv(),
        expectedVersion: (await bc()).version,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  const finish = async (damage = false) => {
    let final: any = null;
    for (let i = 0; i < 4; i++) {
      const w = await word();
      if (!w) return final;
      if (damage && w.context === "damage") {
        const c = await act(w, "confirm", { applies: true }, master.token);
        assert.equal(c.status, 200, JSON.stringify(c.data));
        final = await act(await word(), "use", { damageComponentIndex: 0 });
      } else final = await act(w, "decline");
      assert.equal(final.status, 200, JSON.stringify(final.data));
    }
    throw Error("Fila não concluiu");
  };
  const reset = async () => {
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: chars } },
    });
    await prisma.movementIntent.deleteMany({ where: { combatId: combat.id } });
    await prisma.combatant.update({
      where: { id: dst.id },
      data: { spatialPosition: { xFeet: 5, yFeet: 0 } },
    });
    await prisma.combatOperation.deleteMany({ where: { combatId: combat.id } });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    await prisma.character.update({
      where: { id: bard.c.id },
      data: {
        hpCurrent: 200,
        classState: { used: {} },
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
        legendaryState: {},
      },
    });
    await prisma.combat.update({
      where: { id: combat.id },
      data: { currentIndex: 0, legendaryWindow: Prisma.DbNull },
    });
  };
  const rng = (sides: number) => (sides === 20 ? 12 : 6);
  await reset();
  await prisma.combat.update({
    where: { id: combat.id },
    data: { currentIndex: 1 },
  });
  await prisma.combatant.update({
    where: { id: src.id },
    data: {
      turnEconomy: {
        actionsGranted: 1,
        actionsUsed: 1,
        movementBudget: 9,
        reactionAvailable: true,
        ready: { trigger: "Fixture", intent: "Atacar" },
      },
    },
  });
  const prep = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackerCombatantId: src.id,
    targetCombatantId: dst.id,
    attackId: "blade",
    prepared: true,
  };
  let started = await resolveAttack(source.actor, prep, { roll: rng });
  check(
    "ataque preparado pausa antes de dano",
    started.result === null && !!(await word()),
  );
  check(
    "preparado já gastou somente Reação",
    !economyOf((await unit(src.id)).turnEconomy).reactionAvailable &&
      economyOf((await unit(src.id)).turnEconomy).actionsUsed === 1 &&
      !economyOf((await unit(src.id)).turnEconomy).ready,
  );
  let done = await finish(true);
  check(
    "preparado preserva d20 e reduz dano",
    done.data.result.attackRoll === 12 &&
      done.data.result.components[0].rolled < 9,
  );
  check(
    "preparado não gasta novamente",
    economyOf((await unit(src.id)).turnEconomy).actionsUsed === 1 &&
      !economyOf((await unit(src.id)).turnEconomy).reactionAvailable,
  );
  await reset();
  await prisma.combat.update({
    where: { id: combat.id },
    data: { currentIndex: 2 },
  });
  await prisma.combatant.update({
    where: { id: npc.id },
    data: {
      turnEconomy: {
        actionsGranted: 1,
        actionsUsed: 1,
        movementBudget: 9,
        multiattack: {
          id: "multi-fixture",
          abilityId: "multi",
          label: "Garras",
          attacks: [
            { kind: "attack", attackId: "claw", name: "Garra", remaining: 2 },
          ],
          performed: 0,
          total: 2,
        },
      },
    },
  });
  const multi = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackerCombatantId: npc.id,
    targetCombatantId: dst.id,
    attackId: "claw",
    multiattackId: "multi-fixture",
  };
  started = await resolveAttack(master.actor, multi, { roll: rng });
  check(
    "Ataques Múltiplos aguarda Palavras",
    started.result === null && !!(await word()),
  );
  check(
    "um golpe debitado ao pausar",
    economyOf((await unit(npc.id)).turnEconomy).multiattack?.performed === 1,
  );
  await finish(true);
  check(
    "continuação não duplica golpe",
    economyOf((await unit(npc.id)).turnEconomy).multiattack?.performed === 1 &&
      economyOf((await unit(npc.id)).turnEconomy).multiattack?.attacks[0]
        .remaining === 1,
  );
  await reset();
  await prisma.combat.update({
    where: { id: combat.id },
    data: {
      legendaryWindow: {
        id: "legend-fixture",
        turnSequence: 1,
        outgoingId: src.id,
        candidateIds: [npc.id],
        decidedIds: [],
      },
    },
  });
  const leg = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    windowId: "legend-fixture",
    combatantId: npc.id,
    abilityId: "legendary-claw",
    confirmed: false,
    targetCombatantId: dst.id,
  };
  started = (await useLegendaryAction(master.actor, leg, { roll: rng })) as any;
  check(
    "lendário pausa antes do veredito",
    started.result === null && !!(await word()),
  );
  check(
    "pool lendário debitado uma vez",
    ((await unit(npc.id)).legendaryState as any).used === 1,
  );
  done = await finish(true);
  check(
    "decisão prossegue na janela lendária aberta",
    done.status === 200 &&
      done.data.result.attackRoll === 12 &&
      ((await unit(npc.id)).legendaryState as any).used === 1,
  );
  await reset();
  const reaction = await prisma.reactionOpportunity.create({
    data: {
      combatId: combat.id,
      kind: "barbarian-retaliation",
      reactorCombatantId: src.id,
      reactorUserId: source.u.id,
      moverCombatantId: dst.id,
      reachFeet: 5,
      orderIndex: 0,
      visibilityStatus: "known-visible",
      visibilityConfirmedBy: master.u.id,
      options: [
        {
          id: "blade",
          attackId: "blade",
          label: "Espada Fixture",
          description: "Fixture",
          reachFeet: 5,
        },
      ],
    },
  });
  const ret = {
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackId: "blade",
  };
  const retaliated = await resolveOpportunityAttack(
    source.actor,
    combat.id,
    reaction.id,
    ret,
    { roll: rng },
  );
  check(
    "Retaliação pausa sua própria resolução",
    retaliated.result === null &&
      (
        await prisma.reactionOpportunity.findUniqueOrThrow({
          where: { id: reaction.id },
        })
      ).status === "pending",
  );
  check(
    "checkpoint conserva oportunidade",
    !!wordsCheckpoint(
      (
        await prisma.combatOperation.findUniqueOrThrow({
          where: {
            combatId_operationId: {
              combatId: combat.id,
              operationId: ret.operationId,
            },
          },
        })
      ).snapshot,
    )?.base.opportunityId,
  );
  await finish(true);
  check(
    "Retaliação conclui após todas as decisões",
    (
      await prisma.reactionOpportunity.findUniqueOrThrow({
        where: { id: reaction.id },
      })
    ).status === "resolved" &&
      !economyOf((await unit(src.id)).turnEconomy).reactionAvailable,
  );

  await prisma.combatDuel.create({
    data: {
      combatId: combat.id,
      requesterId: src.id,
      challengedId: dst.id,
      pairKey: [src.id, dst.id].sort().join(":"),
      status: "active",
    },
  });
  const movementOpportunity = async (before?: () => Promise<void>) => {
    await reset();
    if (before) await before();
    await prisma.combat.update({
      where: { id: combat.id },
      data: { currentIndex: 1 },
    });
    const intent = await prisma.movementIntent.create({
      data: {
        combatId: combat.id,
        combatantId: dst.id,
        operationId: randomUUID(),
        fingerprint: randomUUID(),
        checkpoint: { xFeet: 5, yFeet: 0 },
        remainingPath: [{ xFeet: 10, yFeet: 0 }],
      },
    });
    const row = await prisma.reactionOpportunity.create({
      data: {
        combatId: combat.id,
        movementIntentId: intent.id,
        kind: "opportunity-attack",
        reactorCombatantId: src.id,
        reactorUserId: source.u.id,
        moverCombatantId: dst.id,
        reachFeet: 5,
        orderIndex: 0,
        visibilityStatus: "known-visible",
        visibilityConfirmedBy: master.u.id,
        options: [
          {
            id: "blade",
            attackId: "blade",
            label: "Espada Fixture",
            description: "Fixture",
            reachFeet: 5,
          },
        ],
      },
    });
    const input = {
      expectedVersion: await cv(),
      operationId: randomUUID(),
      attackId: "blade",
    };
    const result = await resolveOpportunityAttack(
      source.actor,
      combat.id,
      row.id,
      input,
      { roll: rng },
    );
    return { intent, row, result };
  };
  let move = await movementOpportunity();
  check(
    "oportunidade aguarda sem mover token",
    move.result.result === null &&
      (await unit(dst.id)).spatialPosition &&
      JSON.stringify((await unit(dst.id)).spatialPosition) ===
        '{"xFeet":5,"yFeet":0}' &&
      (
        await prisma.movementIntent.findUniqueOrThrow({
          where: { id: move.intent.id },
        })
      ).status === "pending-reaction",
  );
  await finish(true);
  check(
    "movimento retoma somente ao concluir decisões",
    (
      await prisma.reactionOpportunity.findUniqueOrThrow({
        where: { id: move.row.id },
      })
    ).status === "resolved" &&
      (
        await prisma.movementIntent.findUniqueOrThrow({
          where: { id: move.intent.id },
        })
      ).status === "committed" &&
      ((await unit(dst.id)).spatialPosition as any).xFeet === 10,
  );
  move = await movementOpportunity();
  const cancel = await act(await word(), "cancel", {}, master.token);
  assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
  check(
    "cancelar janela preserva custo e resolve movimento",
    (
      await prisma.reactionOpportunity.findUniqueOrThrow({
        where: { id: move.row.id },
      })
    ).status === "cancelled" &&
      !economyOf((await unit(src.id)).turnEconomy).reactionAvailable &&
      ((await unit(dst.id)).spatialPosition as any).xFeet === 10 &&
      (await bc()).hpCurrent === 200,
  );
  check(
    "DTO de cancelamento reflete movimento consolidado",
    cancel.data.combat.combatants.find((u: any) => u.id === dst.id).spatial
      .position.xFeet === 10,
  );

  await prisma.character.update({
    where: { id: master.c.id },
    data: {
      classes: [{ classKey: "bard", level: 9, subclass: "valor" }],
      charisma: 16,
      classState: { used: {} },
    },
  });
  const donor = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "CHARACTER",
      characterId: master.c.id,
      ownerUserId: master.u.id,
      name: "Doador Bravura Fixture",
      initiative: 5,
      dexterityMod: 0,
      spatialPosition: { xFeet: 0, yFeet: 10 },
      elevationFeet: 0,
      turnEconomy: {
        actionsGranted: 1,
        movementBudget: 9,
        reactionAvailable: true,
      },
    },
  });
  move = await movementOpportunity(async () => {
    await prisma.combat.update({
      where: { id: combat.id },
      data: { currentIndex: 3 },
    });
    const grant = await http(
      `/characters/${master.c.id}/features/bardic-inspiration/grant`,
      {
        targetCharacterId: bard.c.id,
        combatId: combat.id,
        expectedVersion: (
          await prisma.character.findUniqueOrThrow({
            where: { id: master.c.id },
          })
        ).version,
        expectedTargetVersion: (await bc()).version,
        expectedCombatVersion: await cv(),
        operationId: randomUUID(),
        confirmation: { withinRange: true, canHear: true },
      },
      master.token,
    );
    assert.equal(grant.status, 200, JSON.stringify(grant.data));
  });
  await act(await word(), "decline");
  const value = (
    await http(`/combat/${combat.id}/resolution-requests`)
  ).data.requests.find((r: any) => r.combatInspiration)?.combatInspiration;
  check(
    "oportunidade oferece defesa depois de Palavras",
    value?.kind === "armor" &&
      (
        await prisma.reactionOpportunity.findUniqueOrThrow({
          where: { id: move.row.id },
        })
      ).status === "pending",
  );
  const defended = await http(
    `/combat/valor-inspiration/${combat.id}/${value.operationId}`,
    {
      action: "use",
      expectedCombatVersion: await cv(),
      expectedVersion: value.characterVersion,
      operationId: randomUUID(),
    },
  );
  assert.equal(defended.status, 200, JSON.stringify(defended.data));
  check(
    "defesa retoma mesma oportunidade e cobra Reação",
    (
      await prisma.reactionOpportunity.findUniqueOrThrow({
        where: { id: move.row.id },
      })
    ).status === "resolved" &&
      ((await unit(dst.id)).spatialPosition as any).xFeet === 10 &&
      !economyOf((await unit(dst.id)).turnEconomy).reactionAvailable,
  );
  console.log(
    checks + " verificações de ataques especiais com Bardo aprovadas.",
  );
} finally {
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

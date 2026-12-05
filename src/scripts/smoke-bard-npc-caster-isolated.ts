/** Conjurador NPC: cluster próprio, cópias independentes e decisões autoritativas. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { SPELL_EXECUTION_DEFINITIONS } from "../modules/spells/execution/spell-execution-registry.js";
import { prisma } from "../config/prisma.js";
import { loadEntity } from "../modules/mechanical/mechanical.service.js";
import { resolveAttackDamageSpell } from "../modules/spells/execution/attack-damage-resolution.js";
import { FIRE_BOLT_DEFINITION } from "../modules/spells/execution/damage-cantrips.js";
import { magicCheckpoint } from "../modules/spells/execution/magic-inspiration-checkpoint.js";
import {
  decideMagicInspiration,
  cancelMagicInspiration,
} from "../modules/spells/execution/magic-inspiration.service.js";
import { decideValorMagic } from "../modules/spells/execution/valor-magic.js";
import {
  decideCuttingWordsMagic,
  cuttingWordsMagicCard,
} from "../modules/spells/execution/cutting-words-magic.js";
import { resolutionRequestsForCombat } from "../modules/combat/resolution-requests.js";
import { loadCombatById } from "../modules/combat/combat.service.js";
import { setBroadcaster } from "../realtime/hub.js";
import { economyOf } from "../modules/shared/action-economy.js";
import { normalizeClassState } from "../modules/shared/classes.js";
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
  creatures: string[] = [],
  combats: string[] = [],
  casts: string[] = [],
  units: string[] = [];
let count = 0;
const check = (label: string, ok: unknown) => {
  assert.ok(ok, label);
  count++;
};
try {
  const make = async (
    name: string,
    role: "MASTER" | "PLAYER",
    classes: any[],
  ) => {
    const u = await prisma.user.create({
      data: {
        username: name + randomUUID(),
        passwordHash: "fixture",
        displayName: name,
        role,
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
        armorClass: 18,
        charisma: 18,
        classes,
      },
    });
    chars.push(c.id);
    return { u, c, actor: { userId: u.id, username: name, role } };
  };
  const master = await make("Mestre", "MASTER", []),
    bard = await make("Bardo", "PLAYER", [
      { classKey: "bard", level: 14, subclass: "lore" },
    ]),
    target = await make("Alvo", "PLAYER", [{ classKey: "fighter", level: 1 }]);
  const creature = await prisma.creature.create({
    data: {
      name: "Conjurador fixture",
      kind: "NPC",
      hpCurrent: 100,
      hpMax: 100,
      spellcastingProfile: {
        ability: "intelligence",
        attackBonus: 6,
        saveDc: 14,
        cantripScalingLevel: 1,
      },
    },
  });
  creatures.push(creature.id);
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
            kind: "NPC",
            creatureId: creature.id,
            name: "Conjurador A",
            hpCurrent: 100,
            hpMax: 100,
            initiative: 30,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            turnEconomy: {
              actionsGranted: 1,
              actionsUsed: 1,
              movementBudget: 9,
            },
          },
          {
            kind: "NPC",
            creatureId: creature.id,
            name: "Conjurador B",
            hpCurrent: 100,
            hpMax: 100,
            initiative: 25,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 5 },
          },
          {
            kind: "CHARACTER",
            characterId: target.c.id,
            ownerUserId: target.u.id,
            name: target.c.name,
            initiative: 20,
            dexterityMod: 0,
            spatialPosition: { xFeet: 20, yFeet: 0 },
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          {
            kind: "CHARACTER",
            characterId: bard.c.id,
            ownerUserId: bard.u.id,
            name: bard.c.name,
            initiative: 10,
            dexterityMod: 0,
            spatialPosition: { xFeet: 10, yFeet: 0 },
            turnEconomy: {
              actionsGranted: 1,
              movementBudget: 9,
              reactionAvailable: false,
            },
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  units.push(...combat.combatants.map((u) => u.id));
  const source = combat.combatants.find((u) => u.name === "Conjurador A")!,
    copy = combat.combatants.find((u) => u.name === "Conjurador B")!,
    singer = combat.combatants.find((u) => u.characterId === bard.c.id)!,
    defender = combat.combatants.find((u) => u.characterId === target.c.id)!;
  const cv = async () =>
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .version,
    unit = () =>
      prisma.combatant.findUniqueOrThrow({ where: { id: source.id } });
  const gift = async (
    entity: { kind: "combatant" | "character"; id: string },
    valor = false,
  ) =>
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
        targetEntityKind: entity.kind,
        targetEntityId: entity.id,
        createdBy: bard.u.id,
        visibility: "public",
        status: "active",
        modifiers: [],
        conditions: [],
        turnTriggers: [],
      },
    });
  const reset = async (words = false) => {
    await prisma.spellCast.updateMany({
      where: { id: { in: casts }, status: "resolving" },
      data: { status: "cancelled", outcome: "cancelled" },
    });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: [...chars, ...units] } },
    });
    await prisma.combatant.update({
      where: { id: source.id },
      data: {
        mechanicalState: {},
        spatialVisibility: "public",
        turnEconomy: { actionsGranted: 1, actionsUsed: 1, movementBudget: 9 },
      },
    });
    await prisma.combatant.update({
      where: { id: singer.id },
      data: {
        turnEconomy: {
          actionsGranted: 1,
          movementBudget: 9,
          reactionAvailable: words,
        },
      },
    });
    await prisma.combatant.update({
      where: { id: defender.id },
      data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
    });
    for (const id of chars)
      await prisma.character.update({
        where: { id },
        data: {
          hpCurrent: 100,
          mechanicalState: {},
          classState: { active: [], used: {}, choices: {} },
          version: { increment: 1 },
        },
      });
  };
  const start = async (natural = 12) =>
    prisma.$transaction(async (db) => {
      const cast = await db.spellCast.create({
        data: {
          spellId: "fire-bolt",
          casterEntityKind: "combatant",
          casterEntityId: source.id,
          casterLabel: source.name,
          targets: [{ kind: "character", id: target.c.id }],
          combatId: combat.id,
          turnSequence: 1,
          castingTimeKind: "action",
          spellAttackBonus: 6,
          spellLevel: 0,
          castAtLevel: 0,
          operationId: randomUUID(),
          fingerprint: randomUUID(),
          createdBy: master.u.id,
          committedAt: new Date(),
        },
      });
      casts.push(cast.id);
      return resolveAttackDamageSpell(
        db,
        cast,
        {
          caster: await loadEntity({ kind: "combatant", id: source.id }, db),
          assignments: [
            await loadEntity({ kind: "character", id: target.c.id }, db),
          ],
        },
        FIRE_BOLT_DEFINITION,
        { roll: (sides) => (sides === 20 ? natural : 1) },
      );
    });
  await reset();
  const own = await gift({ kind: "combatant", id: source.id }),
    other = await gift({ kind: "combatant", id: copy.id });
  let started = await start(),
    cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "NPC conjurador pausa após seu d20",
    started.snapshot.attacks.length === 0 &&
      cp.sourceEntity?.kind === "combatant" &&
      cp.sourceEntity.id === source.id &&
      cp.selection.naturalRoll === 12,
  );
  check(
    "dano não aplicado antes da decisão",
    (await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } }))
      .hpCurrent === 100,
  );
  const visible = await resolutionRequestsForCombat(master.actor, combat.id),
    choice = visible.requests.find(
      (x) => x.inspirationDecision?.magicCastId === started.cast.id,
    )?.inspirationDecision;
  if (process.env.NPC_CASTER_CARD_OUTPUT)
    writeFileSync(
      process.env.NPC_CASTER_CARD_OUTPUT,
      JSON.stringify(
        visible.requests.find(
          (x) => x.inspirationDecision?.magicCastId === started.cast.id,
        ),
      ),
    );
  check(
    "Mestre recebe a decisão da instância",
    choice?.canDecide &&
      choice.characterVersion === (await unit()).mechanicalVersion,
  );
  check(
    "jogador não recebe total nem decisão do conjurador NPC",
    !(await resolutionRequestsForCombat(bard.actor, combat.id)).requests.some(
      (x) => x.inspirationDecision?.magicCastId,
    ),
  );
  const input = {
    useInspiration: true,
    expectedTestVersion: 1 as const,
    expectedVersion: (await unit()).mechanicalVersion,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  };
  await assert.rejects(
    decideMagicInspiration(target.actor, combat.id, started.cast.id, input),
    (e) => (e as any).status === 403,
  );
  check("jogador não gasta dado do NPC", true);
  await assert.rejects(
    decideMagicInspiration(master.actor, combat.id, started.cast.id, {
      ...input,
      expectedVersion: 999,
    }),
    (e) => (e as any).status === 409,
  );
  check(
    "versão errada não gasta dado",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: own.id } }))
      .status === "active",
  );
  const done = await decideMagicInspiration(
      master.actor,
      combat.id,
      started.cast.id,
      input,
    ),
    final = (
      await prisma.spellCast.findUniqueOrThrow({
        where: { id: started.cast.id },
      })
    ).resolutionSnapshot as any;
  check(
    "mesmo d20 recebe Inspiração no servidor",
    final.attacks[0].attack.naturalRoll === 12 &&
      final.attacks[0].attack.total > 18,
  );
  check(
    "gasto fica só na instância A",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: own.id } }))
      .status === "ended" &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: other.id },
        })
      ).status === "active",
  );
  check(
    "não repete Ação comprometida",
    economyOf((await unit()).turnEconomy).actionsUsed === 1,
  );
  check(
    "retry devolve resultado sem novo dado",
    (
      await decideMagicInspiration(
        master.actor,
        combat.id,
        started.cast.id,
        input,
      )
    ).replayed,
  );
  await reset(true);
  started = await start();
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "Palavras pode reagir a magia de NPC visível",
    cp.phase === "cutting-words" && cp.sourceEntity?.id === source.id,
  );
  let opportunity = await prisma.reactionOpportunity.findFirstOrThrow({
    where: { combatId: combat.id, status: "pending", kind: "cutting-words" },
  });
  const words = async (
    action: "confirm" | "use" | "decline",
    actor = master.actor,
    index?: number,
  ) =>
    decideCuttingWordsMagic(actor, combat.id, opportunity.id, {
      action,
      ...(action === "confirm" ? { applies: true } : {}),
      expectedVersion: (
        await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
      ).version,
      expectedCombatVersion: await cv(),
      operationId: randomUUID(),
      ...(index === undefined ? {} : { damageComponentIndex: index }),
    });
  await words("confirm");
  await words("use", bard.actor);
  const reduced = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: started.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "Palavras reduz ataque NPC sem mudar d20",
    reduced.attacks[0].attack.naturalRoll === 12 &&
      reduced.attacks[0].attack.total < 18 &&
      !reduced.attacks[0].attack.hit,
  );
  check(
    "Bardo paga um uso e própria Reação",
    normalizeClassState(
      (await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }))
        .classState,
    ).used["bardic-inspiration"] === 1 &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: singer.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  await reset(true);
  started = await start(20);
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "crítico abre Palavras somente no dano",
    cp.phase === "cutting-words-damage" && cp.rolledDamage?.[0].rawAmount === 2,
  );
  opportunity = await prisma.reactionOpportunity.findFirstOrThrow({
    where: { combatId: combat.id, status: "pending", kind: "cutting-words" },
  });
  await words("confirm");
  await words("use", bard.actor, 0);
  const diminished = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: started.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "dano NPC reduzido antes de PV",
    diminished.attacks[0].attack.critical &&
      diminished.attacks[0].damage.rawDamage < 2,
  );
  await reset();
  await gift({ kind: "character", id: target.c.id }, true);
  started = await start();
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "Bravura defende personagem contra magia de NPC",
    cp.phase === "valor-armor",
  );
  const armor = {
    action: "use" as const,
    expectedCombatVersion: await cv(),
    expectedVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: target.c.id } })
    ).version,
    operationId: randomUUID(),
  };
  await assert.rejects(
    decideValorMagic(master.actor, combat.id, started.cast.id, armor),
    (e) => (e as any).status === 403,
  );
  check("Mestre não gasta defesa do personagem", true);
  await decideValorMagic(target.actor, combat.id, started.cast.id, armor);
  const defended = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: started.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "defesa retoma fonte NPC com d20 intacto",
    defended.attacks[0].attack.naturalRoll === 12 &&
      !defended.attacks[0].attack.hit,
  );
  await reset(true);
  await prisma.combatant.update({
    where: { id: source.id },
    data: { spatialVisibility: "master-only" },
  });
  await gift({ kind: "combatant", id: source.id });
  started = await start();
  cp = magicCheckpoint(started.cast.resolutionSnapshot)!;
  check(
    "NPC oculto só abre própria decisão do Mestre",
    !cp.phase && !!cp.effectId,
  );
  check(
    "NPC oculto não convida Bardo",
    !(await cuttingWordsMagicCard(
      bard.actor,
      await loadCombatById(combat.id),
    )) &&
      !(await resolutionRequestsForCombat(bard.actor, combat.id)).requests.some(
        (x) => x.inspirationDecision?.magicCastId,
      ),
  );
  await decideMagicInspiration(master.actor, combat.id, started.cast.id, {
    useInspiration: false,
    expectedTestVersion: 1,
    expectedVersion: (await unit()).mechanicalVersion,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  });
  const hiddenJournal = (
    await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } })
  ).economyLog as any[];
  check(
    "resultado da magia oculta permanece privado no Registro",
    hiddenJournal.filter((x) => x.action === "magic-inspiration-result").at(-1)
      ?.private === true,
  );
  check(
    "NPC oculto conclui sem reação reveladora",
    !(await prisma.reactionOpportunity.count({
      where: { combatId: combat.id, kind: "cutting-words" },
    })),
  );
  await reset();
  await gift({ kind: "combatant", id: source.id });
  started = await start();
  await prisma.creature.update({
    where: { id: creature.id },
    data: { intelligence: 18 },
  });
  await assert.rejects(
    decideMagicInspiration(master.actor, combat.id, started.cast.id, {
      useInspiration: true,
      expectedTestVersion: 1,
      expectedVersion: (await unit()).mechanicalVersion,
      expectedCombatVersion: await cv(),
      operationId: randomUUID(),
    }),
    (e) => (e as any).code === "ATTACK_CONTEXT_CHANGED",
  );
  check("alteração de statblock invalida continuação", true);
  await cancelMagicInspiration(master.actor, combat.id, started.cast.id, {
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  });
  check(
    "Mestre pode cancelar contexto alterado",
    (
      await prisma.spellCast.findUniqueOrThrow({
        where: { id: started.cast.id },
      })
    ).status === "cancelled",
  );

  await reset();
  await gift({ kind: "combatant", id: source.id });
  if (FIRE_BOLT_DEFINITION.resolution.kind !== "attack-damage")
    throw Error("Fixture inválida");
  const two = {
    ...FIRE_BOLT_DEFINITION,
    spellId: "fixture.npc-multi",
    resolution: {
      ...FIRE_BOLT_DEFINITION.resolution,
      attacks: { count: { kind: "fixed" as const, count: 2 } },
    },
  };
  SPELL_EXECUTION_DEFINITIONS[two.spellId] = two;
  const twin = await prisma.$transaction(async (db) => {
    const cast = await db.spellCast.create({
      data: {
        spellId: two.spellId,
        casterEntityKind: "combatant",
        casterEntityId: source.id,
        casterLabel: source.name,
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
        createdBy: master.u.id,
        committedAt: new Date(),
      },
    });
    casts.push(cast.id);
    let n = 0;
    return resolveAttackDamageSpell(
      db,
      cast,
      {
        caster: await loadEntity({ kind: "combatant", id: source.id }, db),
        assignments: await Promise.all(
          [target.c.id, target.c.id].map((id) =>
            loadEntity({ kind: "character", id }, db),
          ),
        ),
      },
      two,
      { roll: (sides) => (sides === 20 ? (n++ === 0 ? 1 : 12) : 1) },
    );
  });
  const twinCheckpoint = magicCheckpoint(twin.cast.resolutionSnapshot)!;
  check(
    "NPC mantém primeiro raio ao pausar no segundo",
    twinCheckpoint.index === 1 && twinCheckpoint.completed?.[0].attack.autoMiss,
  );
  await decideMagicInspiration(master.actor, combat.id, twin.cast.id, {
    useInspiration: true,
    expectedTestVersion: 1,
    expectedVersion: (await unit()).mechanicalVersion,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
  });
  const twinFinal = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: twin.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "continuação de NPC preserva ambos d20",
    twinFinal.attacks[0].attack.naturalRoll === 1 &&
      twinFinal.attacks[1].attack.naturalRoll === 12 &&
      twinFinal.attacks[1].attack.total > 18,
  );
  delete SPELL_EXECUTION_DEFINITIONS[two.spellId];
  await reset();
  await gift({ kind: "combatant", id: copy.id }, true);
  await prisma.combatant.update({
    where: { id: copy.id },
    data: {
      armorClass: 16,
      turnEconomy: { actionsGranted: 1, movementBudget: 9 },
    },
  });
  await prisma.creature.update({where:{id:creature.id},data:{armorClass:16}});
  const duel = await prisma.$transaction(async (db) => {
    const cast = await db.spellCast.create({
      data: {
        spellId: "fire-bolt",
        casterEntityKind: "combatant",
        casterEntityId: source.id,
        casterLabel: source.name,
        targets: [{ kind: "combatant", id: copy.id }],
        combatId: combat.id,
        turnSequence: 1,
        castingTimeKind: "action",
        spellAttackBonus: 6,
        spellLevel: 0,
        castAtLevel: 0,
        operationId: randomUUID(),
        fingerprint: randomUUID(),
        createdBy: master.u.id,
        committedAt: new Date(),
      },
    });
    casts.push(cast.id);
    return resolveAttackDamageSpell(
      db,
      cast,
      {
        caster: await loadEntity({ kind: "combatant", id: source.id }, db),
        assignments: [await loadEntity({ kind: "combatant", id: copy.id }, db)],
      },
      FIRE_BOLT_DEFINITION,
      { roll: (sides) => (sides === 20 ? 10 : 1) },
    );
  });
  check(
    "NPC pode defender outro NPC da magia",
    magicCheckpoint(duel.cast.resolutionSnapshot)?.phase === "valor-armor",
  );
  await decideValorMagic(master.actor, combat.id, duel.cast.id, {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: (
      await prisma.combatant.findUniqueOrThrow({ where: { id: copy.id } })
    ).mechanicalVersion,
    operationId: randomUUID(),
  });
  const npcDefense = (
    await prisma.spellCast.findUniqueOrThrow({ where: { id: duel.cast.id } })
  ).resolutionSnapshot as any;
  check(
    "defesa NPC contra NPC usa uma Reação e não repete magia",
    !npcDefense.attacks[0].attack.hit &&
      !economyOf(
        (await prisma.combatant.findUniqueOrThrow({ where: { id: copy.id } }))
          .turnEconomy,
      ).reactionAvailable,
  );
  console.log(
    count +
      " verificações de conjuradores NPC com decisões do Bardo aprovadas.",
  );
} finally {
  delete SPELL_EXECUTION_DEFINITIONS["fixture.npc-multi"];
  await prisma.pendingEffectSave.deleteMany({
    where: { targetEntityId: { in: [...chars, ...units] } },
  });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: [...chars, ...units] } },
  });
  await prisma.spellCast.deleteMany({ where: { id: { in: casts } } });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

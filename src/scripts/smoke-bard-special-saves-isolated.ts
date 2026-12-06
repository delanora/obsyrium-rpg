/** Salvaguardas especiais: fixtures próprias e cluster descartável obrigatório. */
import type { Prisma } from "@prisma/client";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { setBroadcaster } from "../realtime/hub.js";
import { signToken } from "../lib/jwt.js";
import { maybeSpecialBardSave } from "../modules/dice/bard-special-saves.js";
import { decideBardRoll } from "../modules/characters/bard-rolls.js";
import { decideEntityBardRoll } from "../modules/dice/bard-free-rolls.js";
import { bardStateOf } from "../modules/shared/bard-state.js";
import { mechanicalStateOf } from "../modules/shared/conditions.js";
import {
  deathStateOf,
  deathSaveOutcome,
  addHpZeroUnconscious,
} from "../modules/shared/death.js";
import type { DiceRollDto } from "../modules/dice/dice.dto.js";
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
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
  effects: string[] = [],
  creatures: string[] = [],
  combats: string[] = [],
  units: string[] = [];
let count = 0;
const check = (name: string, ok: unknown) => {
  assert.ok(ok, name);
  count++;
};
try {
  const make = async (role: "MASTER" | "PLAYER") => {
    const u = await prisma.user.create({
      data: {
        username: "special_" + randomUUID(),
        displayName: "Fixture",
        passwordHash: "fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name: "Fixture",
        creationFinalized: true,
        hpCurrent: 30,
        hpMax: 30,
        constitution: 14,
        classes: [{ classKey: "fighter", level: 1 }],
      },
    });
    chars.push(c.id);
    return {
      u,
      c,
      actor: {
        userId: u.id,
        username: u.username,
        displayName: "Fixture",
        role,
      },
      token: signToken({
        sub: u.id,
        username: u.username,
        displayName: "Fixture",
        role,
      }),
    };
  };
  const master = await make("MASTER"),
    player = await make("PLAYER"),
    other = await make("PLAYER");
  const state = () => {
    const id = randomUUID();
    return mechanicalStateOf({
      concentration: {
        id,
        label: "Concentração fixture",
        sourceType: "manual",
        startedAt: new Date().toISOString(),
        visibility: "public",
      },
      pendingConcentrationSaves: [
        {
          id: randomUUID(),
          concentrationId: id,
          dc: 10,
          damage: 10,
          eventId: randomUUID(),
          at: new Date().toISOString(),
        },
      ],
    });
  };
  const gift = async (
    kind: "character" | "creature" | "combatant",
    id: string,
  ) => {
    const e = await prisma.effectInstance.create({
      data: {
        definitionId: "feature.bardic-inspiration.d8",
        label: "Inspiração fixture",
        sourceType: "feature",
        sourceId: randomUUID(),
        sourceEntityKind: "character",
        sourceEntityId: master.c.id,
        sourceLabel: "Bardo fixture",
        targetEntityKind: kind,
        targetEntityId: id,
        createdBy: master.u.id,
        visibility: "private",
        status: "active",
        modifiers: [],
        conditions: [],
        turnTriggers: [],
      },
    });
    effects.push(e.id);
    return e;
  };
  const entity = { kind: "character" as const, id: player.c.id };
  const roll = (
    value: number,
    kind: "concentration" | "death-save",
    priv = false,
  ): DiceRollDto => ({
    id: randomUUID(),
    actorUserId: player.u.id,
    actorName: "Fixture",
    clientId: randomUUID(),
    kind,
    label: "Fixture",
    dice: [{ sides: 20, value }],
    bonus: 0,
    total: value,
    advantage: false,
    disadvantage: false,
    isPrivate: priv,
    ...(priv ? { audience: "masters" as const } : {}),
    crit: value === 20,
    lucky: false,
    at: new Date().toISOString(),
    ...(kind === "death-save"
      ? {
          deathSaveState: {
            before: {
              successes: 0,
              failures: 0,
              stabilized: false,
              dead: false,
            },
            after: {
              successes: 0,
              failures: 0,
              stabilized: false,
              dead: false,
            },
          },
        }
      : {}),
  });
  const char = () =>
    prisma.character.findUniqueOrThrow({ where: { id: player.c.id } });
  let mech = state();
  await prisma.character.update({
    where: { id: player.c.id },
    data: { mechanicalState: json(mech) },
  });
  let held = await gift("character", player.c.id);
  const input = {
    kind: "concentration" as const,
    entity,
    pendingConcentrationSaveId: mech.pendingConcentrationSaves[0].id,
    clientId: randomUUID(),
    dice: [{ sides: 20 as const }],
  };
  let rolled = 0;
  const [start, repeat] = await Promise.all([
    maybeSpecialBardSave(player.actor, input, async () => {
      rolled++;
      return roll(9, "concentration");
    }),
    maybeSpecialBardSave(player.actor, input, async () => {
      rolled++;
      return roll(9, "concentration");
    }),
  ]);
  check(
    "corrida do início rola um único d20",
    rolled === 1 && !!start && !!repeat && start.replayed !== repeat.replayed,
  );
  check(
    "Concentração ainda não resolvida",
    mechanicalStateOf((await char()).mechanicalState).pendingConcentrationSaves
      .length === 1 && start!.roll.bardRollPending,
  );
  check("mesma rolagem no retry", start!.roll.id === repeat!.roll.id);
  let row = await char();
  const decision = {
    expectedVersion: row.version,
    operationId: randomUUID(),
    use: true,
  };
  await assert.rejects(() =>
    decideBardRoll(
      { userId: other.u.id, username: "Outro", role: "PLAYER" },
      decision,
      player.c.id,
    ),
  );
  check("outro jogador não decide", true);
  const result = await decideBardRoll(player.actor, decision);
  check(
    "dado converte 9 em sucesso sem mudar natural",
    result.roll.total >= 10 && result.roll.dice[0].value === 9,
  );
  row = await char();
  check(
    "Concentração mantida e fila resolvida",
    !!mechanicalStateOf(row.mechanicalState).concentration &&
      !mechanicalStateOf(row.mechanicalState).pendingConcentrationSaves.length,
  );
  check(
    "Inspiração consumida uma vez",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: held.id } }))
      .status !== "active",
  );
  check(
    "replay da decisão é estável",
    (await decideBardRoll(player.actor, decision)).replayed,
  );
  const replay = await maybeSpecialBardSave(player.actor, input, async () => {
    throw Error("rerrolou");
  });
  check(
    "replay do início contém resultado consolidado",
    replay!.roll.total === result.roll.total && !replay!.roll.bardRollPending,
  );
  // Recusa também resolve o mesmo teste e conserva o dado.
  mech = state();
  await prisma.character.update({
    where: { id: player.c.id },
    data: { mechanicalState: json(mech) },
  });
  held = await gift("character", player.c.id);
  await maybeSpecialBardSave(
    player.actor,
    {
      ...input,
      clientId: randomUUID(),
      pendingConcentrationSaveId: mech.pendingConcentrationSaves[0].id,
    },
    async () => roll(9, "concentration"),
  );
  await decideBardRoll(player.actor, {
    expectedVersion: (await char()).version,
    operationId: randomUUID(),
    use: false,
  });
  check(
    "recusa falha concentração pelo total original",
    !mechanicalStateOf((await char()).mechanicalState).concentration,
  );
  check(
    "recusa não gasta dado",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: held.id } }))
      .status === "active",
  );
  // Alteração da ficha invalida uso e não consome nem resolve até recusar.
  mech = state();
  await prisma.character.update({
    where: { id: player.c.id },
    data: { mechanicalState: json(mech) },
  });
  await maybeSpecialBardSave(
    player.actor,
    {
      ...input,
      clientId: randomUUID(),
      pendingConcentrationSaveId: mech.pendingConcentrationSaves[0].id,
    },
    async () => roll(9, "concentration"),
  );
  await prisma.character.update({
    where: { id: player.c.id },
    data: { constitution: 16, version: { increment: 1 } },
  });
  await assert.rejects(() =>
    decideBardRoll(player.actor, {
      expectedVersion: (row as any).version,
      operationId: randomUUID(),
      use: true,
    }),
  );
  check(
    "versão antiga não gasta nem resolve",
    (await prisma.effectInstance.findUniqueOrThrow({ where: { id: held.id } }))
      .status === "active" &&
      mechanicalStateOf((await char()).mechanicalState)
        .pendingConcentrationSaves.length === 1,
  );
  await decideBardRoll(player.actor, {
    expectedVersion: (await char()).version,
    operationId: randomUUID(),
    use: false,
  });
  // NPC privado reaproveita a decisão do Mestre, conservando a audiência.
  const npc = await prisma.creature.create({
    data: {
      name: "NPC fixture",
      kind: "NPC",
      hpCurrent: 30,
      hpMax: 30,
      mechanicalState: json(state()),
    },
  });
  creatures.push(npc.id);
  await gift("creature", npc.id);
  const npcEntity = { kind: "creature" as const, id: npc.id },
    npcState = mechanicalStateOf(npc.mechanicalState);
  const npcStart = await maybeSpecialBardSave(
    master.actor,
    {
      ...input,
      entity: npcEntity,
      clientId: randomUUID(),
      pendingConcentrationSaveId: npcState.pendingConcentrationSaves[0].id,
    },
    async () => roll(9, "concentration", true),
  );
  const npcResult = await decideEntityBardRoll(master.actor, {
    entity: npcEntity,
    expectedVersion: (
      await prisma.creature.findUniqueOrThrow({ where: { id: npc.id } })
    ).version,
    operationId: randomUUID(),
    use: true,
  });
  check(
    "NPC conserva privacidade e mesmo d20",
    npcStart!.roll.isPrivate &&
      npcResult.roll.isPrivate &&
      npcResult.roll.dice[0].value === 9 &&
      npcResult.roll.total >= 10,
  );
  // Morte no próprio turno com estado canônico, sem usuários/combates de campanha.
  await prisma.character.update({
    where: { id: player.c.id },
    data: {
      hpCurrent: 0,
      mechanicalState: json(addHpZeroUnconscious({}).state),
      deathState: deathStateOf({ deathSaves: true }),
    },
  });
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      round: 1,
      currentIndex: 0,
      turnSequence: 1,
      combatants: {
        create: {
          kind: "CHARACTER",
          characterId: player.c.id,
          name: "Fixture",
          initiative: 20,
          dexterityMod: 0,
        },
      },
    },
  });
  combats.push(combat.id);
  const deathInput = {
    kind: "death-save" as const,
    entity,
    clientId: randomUUID(),
    dice: [{ sides: 20 as const }],
  };
  const dying = await maybeSpecialBardSave(player.actor, deathInput, async () =>
    roll(9, "death-save"),
  );
  check(
    "morte aguarda Inspiração sem contar falha",
    dying!.roll.bardRollPending &&
      deathStateOf((await char()).deathState).failures === 0,
  );
  const deathDecision = {
    expectedVersion: (await char()).version,
    operationId: randomUUID(),
    use: true,
  };
  const deathResult = await decideBardRoll(player.actor, deathDecision);
  row = await char();
  check(
    "Inspiração transforma falha em sucesso de morte",
    deathStateOf(row.deathState).successes === 1 &&
      deathStateOf(row.deathState).failures === 0 &&
      deathResult.roll.deathSaveState?.after.successes === 1,
  );
  check(
    "total elevado não revive",
    row.hpCurrent === 0 && !deathResult.roll.deathSaveState?.after.dead,
  );
  check(
    "retry não conta outro sucesso",
    (await decideBardRoll(player.actor, deathDecision)).replayed &&
      deathStateOf((await char()).deathState).successes === 1,
  );
  // Dois naturais fixos e um total 20 sem crítico.
  check(
    "1 natural conserva duas falhas",
    deathSaveOutcome(1, 25).failures === 2,
  );
  check(
    "20 natural revive independentemente do bônus",
    deathSaveOutcome(20, 2).revived,
  );
  check(
    "total 20 não é 20 natural",
    !deathSaveOutcome(19, 20).revived &&
      deathSaveOutcome(19, 20).successes === 1,
  );
  await prisma.character.update({
    where: { id: player.c.id },
    data: { deathState: deathStateOf({ deathSaves: true }) },
  });
  held = await gift("character", player.c.id);
  const one = await maybeSpecialBardSave(
    player.actor,
    { ...deathInput, clientId: randomUUID() },
    async () => roll(1, "death-save"),
  );
  check(
    "1 natural resolve sem gastar Inspiração inútil",
    !one!.roll.bardRollPending &&
      deathStateOf((await char()).deathState).failures === 2 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: held.id },
        })
      ).status === "active",
  );
  await prisma.character.update({
    where: { id: player.c.id },
    data: { deathState: deathStateOf({ deathSaves: true }) },
  });
  const twenty = await maybeSpecialBardSave(
    player.actor,
    { ...deathInput, clientId: randomUUID() },
    async () => roll(20, "death-save"),
  );
  check(
    "20 natural retorna a 1 PV sem gastar dado",
    !twenty!.roll.bardRollPending &&
      (await char()).hpCurrent === 1 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: held.id },
        })
      ).status === "active",
  );
  // A API real da bandeja prepara o d20 e ignora bônus/atributo adulterados.
  mech = state();
  await prisma.character.update({
    where: { id: player.c.id },
    data: { mechanicalState: json(mech) },
  });
  const realBody = {
    kind: "concentration",
    entity,
    pendingConcentrationSaveId: mech.pendingConcentrationSaves[0].id,
    clientId: randomUUID(),
    dice: [{ sides: 100 }],
    bonus: 99,
    ability: "charisma",
    visibility: "private",
  };
  const http = async (body: unknown, token = player.token) => {
    const r = await fetch("http://127.0.0.1:3309/api/dice/roll", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return { status: r.status, data: (await r.json()) as any };
  };
  check(
    "API não permite teste de outro jogador",
    (await http(realBody, other.token)).status === 403,
  );
  const real = await http(realBody);
  assert.equal(real.status, 201, JSON.stringify(real.data));
  check(
    "API usa Constituição e d20 canônicos",
    real.data.roll.dice.every((d: any) => d.sides === 20) &&
      real.data.roll.bonus === 5 &&
      real.data.roll.inspirationPending &&
      !real.data.roll.isPrivate,
  );
  const realRetry = await http(realBody);
  check(
    "API repete o mesmo d20 pendente",
    realRetry.status === 201 && realRetry.data.roll.id === real.data.roll.id,
  );
  const end = await decideBardRoll(player.actor, {
    expectedVersion: (await char()).version,
    operationId: randomUUID(),
    use: false,
  });
  check(
    "veredito canônico usa o mesmo total",
    !!mechanicalStateOf((await char()).mechanicalState).concentration ===
      end.roll.total >= 10,
  );
  // Cancelamento seguro quando uma concentração pendente deixa de existir.
  mech = state();
  await prisma.character.update({
    where: { id: player.c.id },
    data: { mechanicalState: json(mech) },
  });
  await maybeSpecialBardSave(
    player.actor,
    {
      ...input,
      clientId: randomUUID(),
      pendingConcentrationSaveId: mech.pendingConcentrationSaves[0].id,
    },
    async () => roll(9, "concentration"),
  );
  row = await char();
  const changed = mechanicalStateOf(row.mechanicalState);
  changed.concentration = null;
  changed.pendingConcentrationSaves = [];
  await prisma.character.update({
    where: { id: row.id },
    data: { mechanicalState: json(changed), version: { increment: 1 } },
  });
  const cancelled = await decideBardRoll(player.actor, {
    expectedVersion: (await char()).version,
    operationId: randomUUID(),
    use: false,
  });
  check(
    "concentração removida cancela sem travar a decisão",
    cancelled.finished &&
      cancelled.specialPublication?.cancelled &&
      !bardStateOf(mechanicalStateOf((await char()).mechanicalState).bard)
        .pendingRoll,
  );
  // Instância NPC: ciclo da morte e dado independentes do cadastro.
  const unit = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "NPC",
      creatureId: npc.id,
      name: "NPC instância",
      initiative: 30,
      dexterityMod: 0,
      hpCurrent: 0,
      hpMax: 30,
      deathState: deathStateOf({ deathSaves: true }),
    },
  });
  units.push(unit.id);
  const unitEntity = { kind: "combatant" as const, id: unit.id };
  const instanceGift = await gift("combatant", unit.id);
  const npcDeath = await maybeSpecialBardSave(
    master.actor,
    { ...deathInput, entity: unitEntity, clientId: randomUUID() },
    async () => roll(9, "death-save", true),
  );
  const instanceResult = await decideEntityBardRoll(master.actor, {
    entity: unitEntity,
    expectedVersion: (
      await prisma.combatant.findUniqueOrThrow({ where: { id: unit.id } })
    ).mechanicalVersion,
    operationId: randomUUID(),
    use: true,
  });
  const savedUnit = await prisma.combatant.findUniqueOrThrow({
    where: { id: unit.id },
  });
  check(
    "NPC privado aguarda e resolve no estado da instância",
    npcDeath!.roll.bardRollPending &&
      instanceResult.roll.isPrivate &&
      deathStateOf(savedUnit.deathState).successes === 1,
  );
  check(
    "cadastro NPC não recebe a alteração da instância",
    (await prisma.creature.findUniqueOrThrow({ where: { id: npc.id } }))
      .hpCurrent === 30,
  );
  check(
    "Inspiração da instância consumida",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: instanceGift.id },
      })
    ).status !== "active",
  );
  const guerreiro = await make("PLAYER");
  const alvo = { kind: "character" as const, id: guerreiro.c.id };
  const ficha = () => prisma.character.findUniqueOrThrow({ where: { id: alvo.id } });
  const desafio = state();
  desafio.pendingConcentrationSaves[0].dc = 30;
  await prisma.character.update({
    where: { id: alvo.id },
    data: { classes: [{ classKey: "fighter", level: 9 }], mechanicalState: json(desafio) },
  });
  await gift("character", alvo.id);
  const tentativa = { ...input, entity: alvo, clientId: randomUUID(), pendingConcentrationSaveId: desafio.pendingConcentrationSaves[0].id };
  const provisoria = await maybeSpecialBardSave(guerreiro.actor, tentativa, async () => ({
    ...roll(2, "concentration"), actorUserId: guerreiro.u.id, clientId: tentativa.clientId,
  }));
  check("Inspiração vem antes de Indomável", provisoria?.roll.inspirationPending);
  const decidiu = await decideBardRoll(guerreiro.actor, {
    expectedVersion: (await ficha()).version, operationId: randomUUID(), use: true,
  });
  check("Falha após Inspiração preserva a Concentração para decidir",
    decidiu.roll.bardRollPending && !decidiu.roll.inspirationPending &&
    mechanicalStateOf((await ficha()).mechanicalState).concentration?.id === desafio.concentration?.id);
  check("A janela de Indomável omite a CD", !decidiu.roll.label.includes("CD"));
  const pedido = { expectedVersion: (await ficha()).version, operationId: randomUUID(), use: true };
  const dois = await Promise.all([decideBardRoll(guerreiro.actor, pedido), decideBardRoll(guerreiro.actor, pedido)]);
  check("Retry conserva o rerrolado e cobra um uso",
    dois[0].roll.total === dois[1].roll.total && dois[0].replayed !== dois[1].replayed &&
    (await ficha()).classState && ((await ficha()).classState as { used: Record<string, number> }).used.indomitable === 1);
  check("O novo resultado não usa a Inspiração já consumida",
    !(dois[0].roll.effectModifiers?.dice ?? []).some((item) => item.label === "Inspiração de Bardo"));
  check("Concentração somente encerra após Indomável",
    !mechanicalStateOf((await ficha()).mechanicalState).concentration);
  const proxima = state();
  proxima.pendingConcentrationSaves[0].dc = 30;
  await prisma.character.update({ where: { id: alvo.id }, data: { mechanicalState: json(proxima) } });
  const exausto = await maybeSpecialBardSave(guerreiro.actor, {
    ...tentativa, clientId: randomUUID(), pendingConcentrationSaveId: proxima.pendingConcentrationSaves[0].id,
  }, async () => roll(2, "concentration"));
  check("Sem saldo, o teste resolve sem outra janela", !exausto?.roll.bardRollPending);
  await prisma.character.update({
    where: { id: alvo.id },
    data: {
      hpCurrent: 0, classState: {}, mechanicalState: json(addHpZeroUnconscious({}).state),
      deathState: deathStateOf({ deathSaves: true }),
    },
  });
  const combateIndomavel = await prisma.combat.create({
    data: {
      status: "ACTIVE", round: 1, currentIndex: 0, turnSequence: 1,
      combatants: { create: { kind: "CHARACTER", characterId: alvo.id, name: "Guerreiro fixture", initiative: 20, dexterityMod: 0 } },
    },
  });
  combats.push(combateIndomavel.id);
  const risco = { ...deathInput, entity: alvo, clientId: randomUUID() };
  const naturalUm = await maybeSpecialBardSave(guerreiro.actor, risco, async () => roll(1, "death-save"));
  check("Um natural espera Indomável antes das duas falhas",
    naturalUm?.roll.bardRollPending && deathStateOf((await ficha()).deathState).failures === 0);
  await assert.rejects(
    decideBardRoll(other.actor, { expectedVersion: (await ficha()).version, operationId: randomUUID(), use: true }, alvo.id),
    (error: unknown) => (error as { status?: number }).status === 403,
  );
  const novo = await decideBardRoll(guerreiro.actor, {
    expectedVersion: (await ficha()).version, operationId: randomUUID(), use: true,
  });
  const naturalNovo = novo.roll.dice.find((item) => item.sides === 20 && !item.dropped)!.value;
  const veredito = deathSaveOutcome(naturalNovo, novo.roll.total);
  const fichaFinal = await ficha();
  check("A morte aplica as consequências naturais do novo dado", veredito.revived
    ? fichaFinal.hpCurrent === 1
    : deathStateOf(fichaFinal.deathState).failures === veredito.failures &&
      deathStateOf(fichaFinal.deathState).successes === veredito.successes);
  console.log(
    count + " verificações de Inspiração e Indomável em Concentração/morte aprovadas.",
  );
} finally {
  await prisma.effectInstance.deleteMany({ where: { id: { in: effects } } });
  await prisma.mechanicalOperation.deleteMany({
    where: { entityId: { in: [...chars, ...creatures, ...units] } },
  });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

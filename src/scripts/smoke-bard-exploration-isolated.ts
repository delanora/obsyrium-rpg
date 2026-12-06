/** Exploração: API/cluster próprios, nenhuma entidade da campanha. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { bardStateOf } from "../modules/shared/bard-state.js";
import { mechanicalStateOf } from "../modules/shared/conditions.js";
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
const users: string[] = [],
  chars: string[] = [],
  creatures: string[] = [],
  effects: string[] = [],
  ops: string[] = [];
let n = 0;
const check = (label: string, value: unknown) => {
  assert.ok(value, label);
  n++;
};
try {
  const make = async (role: "MASTER" | "PLAYER", classes: any[] = []) => {
    const u = await prisma.user.create({
      data: {
        username: "explore_" + randomUUID(),
        displayName: "Fixture",
        passwordHash: "fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        name: "Fixture",
        userId: u.id,
        creationFinalized: true,
        hpCurrent: 50,
        hpMax: 50,
        charisma: 18,
        constitution: 14,
        classes,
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
    };
  };
  const master = await make("MASTER"),
    bard = await make("PLAYER", [
      { classKey: "bard", level: 14, subclass: "lore" },
    ]),
    player = await make("PLAYER", [{ classKey: "fighter", level: 1 }]),
    stranger = await make("PLAYER");
  const creature = await prisma.creature.create({
    data: {
      name: "NPC exploração",
      kind: "NPC",
      hpCurrent: 40,
      hpMax: 40,
      strength: 16,
    },
  });
  creatures.push(creature.id);
  const entity = { kind: "creature" as const, id: creature.id };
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
  const gift = async (kind: "creature" | "character", id: string) => {
    const e = await prisma.effectInstance.create({
      data: {
        definitionId: "feature.bardic-inspiration.d8",
        label: "Inspiração fixture",
        sourceType: "feature",
        sourceId: randomUUID(),
        sourceEntityKind: "character",
        sourceEntityId: bard.c.id,
        sourceLabel: "Bardo",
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
  await gift("creature", creature.id);
  const body = {
    kind: "skill",
    entity,
    ability: "strength",
    dice: [{ sides: 100 }],
    bonus: 99,
    label: "Força NPC",
    clientId: randomUUID(),
    private: true,
  };
  check(
    "jogador não rola NPC",
    (await http("/dice/roll", body, player.token)).status === 403,
  );
  const first = await http("/dice/roll", body);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  check(
    "NPC tem d20 canônico e bônus do atributo",
    first.data.roll.dice[0].sides === 20 &&
      first.data.roll.bonus === 3 &&
      first.data.roll.isPrivate &&
      first.data.roll.inspirationPending,
  );
  const opts = (await http("/dice/bard/pending")).data;
  check(
    "Mestre reconstrói decisão após recarga",
    opts.pending.length === 1 && opts.pending[0].entity.id === creature.id,
  );
  check(
    "jogador não vê pendência privada",
    (await http("/dice/bard/pending", undefined, bard.token)).data.pending
      .length === 0,
  );
  assert.deepEqual((await http("/dice/roll", body)).data.roll, first.data.roll);
  check("retry não rerrola NPC", true);
  const choice = {
    entity,
    expectedVersion: opts.pending[0].version,
    operationId: randomUUID(),
    use: true,
  };
  check(
    "jogador não gasta pelo NPC",
    (await http("/dice/bard/decide", choice, player.token)).status === 403,
  );
  check(
    "versão obsoleta não consome",
    (await http("/dice/bard/decide", { ...choice, expectedVersion: 999 }))
      .status === 409,
  );
  const consumed = await http("/dice/bard/decide", choice);
  assert.equal(consumed.status, 200, JSON.stringify(consumed.data));
  check(
    "NPC soma dado sem mudar o d20",
    consumed.data.roll.total > first.data.roll.total &&
      consumed.data.roll.dice[0].value === first.data.roll.dice[0].value &&
      !consumed.data.roll.inspirationPending,
  );
  check(
    "replay da decisão é idempotente",
    (await http("/dice/bard/decide", choice)).data.replayed,
  );
  check(
    "retry inicial recebe resultado consolidado",
    (await http("/dice/roll", body)).data.roll.total ===
      consumed.data.roll.total,
  );
  await gift("character", player.c.id);
  const saveBody = {
    kind: "save",
    entity: { kind: "character", id: player.c.id },
    ability: "constitution",
    dice: [{ sides: 100 }],
    bonus: 99,
    clientId: randomUUID(),
  };
  const saved = await http("/dice/roll", saveBody, player.token);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  check(
    "salvaguarda livre de personagem usa bônus canônico",
    saved.data.roll.bonus === 4 && saved.data.roll.inspirationPending,
  );
  const owner = await prisma.character.findUniqueOrThrow({
    where: { id: player.c.id },
  });
  check(
    "Mestre não gasta pelo personagem",
    (
      await http(`/characters/${player.c.id}/features/bard/roll`, {
        expectedVersion: owner.version,
        operationId: randomUUID(),
        use: true,
      })
    ).status === 403,
  );
  const own = await http(
    "/characters/me/features/bard/roll",
    { expectedVersion: owner.version, operationId: randomUUID(), use: true },
    player.token,
  );
  assert.equal(own.status, 200, JSON.stringify(own.data));
  check(
    "salvaguarda não abre Perícia Inigualável",
    own.data.finished && !own.data.roll.peerlessPending,
  );
  const confirmation = {
    beforeVerdict: true,
    canSee: true,
    canHear: true,
    withinRange: true,
    notCharmImmune: true,
    reactionAvailable: true,
  };
  const exploration = (await http("/dice/bard/exploration")).data;
  const record = exploration.rolls.find(
    (r: any) => r.id === first.data.roll.id,
  );
  assert.ok(record);
  const openBody = {
    reference: record.reference,
    bardId: bard.c.id,
    expectedBardVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
    ).version,
    operationId: randomUUID(),
    confirmation,
  };
  check(
    "jogador não abre oportunidade",
    (await http("/dice/bard/exploration/open", openBody, bard.token)).status ===
      403,
  );
  const opened = await http("/dice/bard/exploration/open", openBody);
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  ops.push(opened.data.id);
  check(
    "retry de abertura não duplica",
    (await http("/dice/bard/exploration/open", openBody)).data.replayed,
  );
  const invitation = (
    await http("/dice/bard/exploration", undefined, bard.token)
  ).data.pending[0];
  check(
    "convite privado não mostra números nem nome do alvo",
    invitation.privateRoll &&
      invitation.total === null &&
      invitation.natural === null &&
      !JSON.stringify(invitation).includes("Força NPC"),
  );
  check(
    "terceiro não recebe convite",
    (await http("/dice/bard/exploration", undefined, stranger.token)).data
      .pending.length === 0,
  );
  const decision = {
    id: invitation.id,
    expectedVersion: invitation.version,
    operationId: randomUUID(),
    action: "use",
  };
  check(
    "Mestre não decide gasto do Bardo",
    (await http("/dice/bard/exploration/decide", decision)).status === 403,
  );
  const used = await http(
    "/dice/bard/exploration/decide",
    decision,
    bard.token,
  );
  assert.equal(used.status, 200, JSON.stringify(used.data));
  check("resposta privada ao Bardo não vaza rolagem", used.data.roll === null);
  check(
    "replay privado também não vaza",
    (await http("/dice/bard/exploration/decide", decision, bard.token)).data
      .roll === null,
  );
  const bardAfter = await prisma.character.findUniqueOrThrow({
    where: { id: bard.c.id },
  });
  check(
    "Palavras cobra recurso e Reação de exploração",
    normalizeClassState(bardAfter.classState).used["bardic-inspiration"] ===
      1 &&
      bardStateOf(mechanicalStateOf(bardAfter.mechanicalState).bard)
        .explorationReactionUsed,
  );
  const reduced = (await http("/dice/roll", body)).data.roll;
  check(
    "Master recebe total reduzido mantendo d20",
    reduced.total < consumed.data.roll.total &&
      reduced.dice[0].value === first.data.roll.dice[0].value,
  );
  const reset = {
    bardId: bard.c.id,
    expectedVersion: bardAfter.version,
    operationId: randomUUID(),
    confirmNewReaction: true,
  };
  check(
    "jogador não renova própria Reação",
    (await http("/dice/bard/exploration/reset-reaction", reset, bard.token))
      .status === 403,
  );
  assert.equal(
    (await http("/dice/bard/exploration/reset-reaction", reset)).status,
    200,
  );
  check(
    "Mestre confirma renovação sem recuperar Inspiração",
    !bardStateOf(
      mechanicalStateOf(
        (await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }))
          .mechanicalState,
      ).bard,
    ).explorationReactionUsed &&
      normalizeClassState(
        (await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }))
          .classState,
      ).used["bardic-inspiration"] === 1,
  );
  check(
    "mesmo Bardo não reage duas vezes ao mesmo teste",
    (
      await http("/dice/bard/exploration/open", {
        ...openBody,
        expectedBardVersion: (
          await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
        ).version,
        operationId: randomUUID(),
      })
    ).status === 409,
  );

  const npcSave = {
    ...body,
    kind: "save",
    ability: "strength",
    clientId: randomUUID(),
  };
  await gift("creature", creature.id);
  const beforeSave = await http("/dice/roll", npcSave);
  assert.equal(beforeSave.status, 201, JSON.stringify(beforeSave.data));
  check(
    "salvaguarda livre NPC também oferece Inspiração",
    beforeSave.data.roll.inspirationPending,
  );
  const npcPending = (await http("/dice/bard/pending")).data.pending[0];
  const refused = await http("/dice/bard/decide", {
    entity,
    expectedVersion: npcPending.version,
    operationId: randomUUID(),
    use: false,
  });
  check(
    "recusa conserva o dado e libera NPC",
    refused.status === 200 &&
      !(await http("/dice/bard/pending")).data.pending.length &&
      !!(await prisma.effectInstance.findFirst({
        where: { targetEntityId: creature.id, status: "active" },
      })),
  );
  const saveReceipt = await prisma.mechanicalOperation.findUniqueOrThrow({
    where: {
      entityKind_entityId_operationId: {
        entityKind: "creature",
        entityId: creature.id,
        operationId: "bard-free:" + npcSave.clientId,
      },
    },
  });
  check(
    "Palavras não pode reduzir salvaguarda",
    (
      await http("/dice/bard/exploration/open", {
        ...openBody,
        reference: { storage: "mechanical", id: saveReceipt.id },
        expectedBardVersion: (
          await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
        ).version,
        operationId: randomUUID(),
      })
    ).status === 409,
  );
  const freshCheck = { ...body, clientId: randomUUID() };
  const newRoll = await http("/dice/roll", freshCheck);
  assert.equal(newRoll.status, 201, JSON.stringify(newRoll.data));
  const chooseAgain = (await http("/dice/bard/pending")).data.pending[0];
  await http("/dice/bard/decide", {
    entity,
    expectedVersion: chooseAgain.version,
    operationId: randomUUID(),
    use: false,
  });
  const newRecord = (await http("/dice/bard/exploration")).data.rolls.find(
    (r: any) => r.id === newRoll.data.roll.id,
  );
  const nextBody = {
    ...openBody,
    reference: newRecord.reference,
    expectedBardVersion: (
      await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } })
    ).version,
    operationId: randomUUID(),
  };
  const openingRace = await Promise.all([
    http("/dice/bard/exploration/open", nextBody),
    http("/dice/bard/exploration/open", nextBody),
  ]);
  check(
    "abertura concorrente tem um replay",
    openingRace.every((r) => r.status === 200) &&
      openingRace.filter((r) => r.data.replayed).length === 1,
  );
  const nextInvite = (
    await http("/dice/bard/exploration", undefined, bard.token)
  ).data.pending[0];
  const decline = await http(
    "/dice/bard/exploration/decide",
    {
      id: nextInvite.id,
      expectedVersion: nextInvite.version,
      operationId: randomUUID(),
      action: "decline",
    },
    bard.token,
  );
  check(
    "recusa de Palavras não gasta Reação ou recurso",
    decline.status === 200 &&
      !bardStateOf(
        mechanicalStateOf(
          (
            await prisma.character.findUniqueOrThrow({
              where: { id: bard.c.id },
            })
          ).mechanicalState,
        ).bard,
      ).explorationReactionUsed &&
      normalizeClassState(
        (await prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }))
          .classState,
      ).used["bardic-inspiration"] === 1,
  );
  const guerreiro = await make("PLAYER", [{ classKey: "fighter", level: 9 }]);
  const endpoint = `/characters/${guerreiro.c.id}/features/bard`;
  const entrada = { kind: "save", ability: "constitution", clientId: randomUUID(), dice: [{ sides: 20 }] };
  const primeira = await http("/dice/roll", entrada, guerreiro.token);
  const opcoes = await http(`${endpoint}/options`);
  const pendencia = opcoes.data.pendingRoll;
  check("salvaguarda livre aguarda Mestre sem Inspiração", primeira.status === 201 && pendencia.phase === "save-adjudication");
  const historico = async () => (await http("/dice/history")).data.rolls.filter((r: { id: string }) => r.id === primeira.data.roll.id);
  const persistido = () => prisma.$queryRaw<{ total: number }[]>`
    SELECT (roll->>'total')::int AS total FROM dice_roll_logs WHERE id = ${primeira.data.roll.id}
  `;
  check("provisória ainda não entra no histórico", (await historico()).length === 0);
  if (process.env.EXPECT_PERSISTED_DICE_HISTORY)
    check("provisória não é gravada no PostgreSQL", (await persistido()).length === 0);
  const adjudicar = { use: false, adjudication: "failure", pendingId: pendencia.id, expectedVersion: opcoes.data.version, operationId: randomUUID() };
  check("dono não confirma a própria falha", (await http("/characters/me/features/bard/roll", adjudicar, guerreiro.token)).status === 403);
  check("Mestre não adjudica outro recibo", (await http(`${endpoint}/roll`, { ...adjudicar, pendingId: randomUUID() })).status === 409);
  check("Mestre confirma falha do recibo original", (await http(`${endpoint}/roll`, adjudicar)).data.roll.id === primeira.data.roll.id);
  const aberta = (await http("/characters/me/features/bard/options", undefined, guerreiro.token)).data;
  check("reentrada restaura Indomável", aberta.pendingRoll.id === pendencia.id && aberta.pendingRoll.phase === "indomitable");
  const decisao = { use: true, expectedVersion: aberta.version, operationId: randomUUID() };
  check("Mestre não consome o recurso", (await http(`${endpoint}/roll`, decisao)).status === 403);
  const concorrentes = await Promise.all([
    http("/characters/me/features/bard/roll", decisao, guerreiro.token),
    http("/characters/me/features/bard/roll", decisao, guerreiro.token),
  ]);
  check("decisão concorrente preserva resultado e cobra uma vez", concorrentes.every(r => r.status === 200)
    && concorrentes.filter(r => r.data.replayed).length === 1
    && concorrentes[0].data.roll.total === concorrentes[1].data.roll.total
    && normalizeClassState((await prisma.character.findUniqueOrThrow({ where: { id: guerreiro.c.id } })).classState).used.indomitable === 1);
  check("histórico contém somente o resultado definitivo", (await historico()).length === 1);
  if (process.env.EXPECT_PERSISTED_DICE_HISTORY) {
    let registros = await persistido();
    for (let i = 0; i < 20 && !registros.length; i++) {
      await new Promise(resolve => setTimeout(resolve, 25));
      registros = await persistido();
    }
    check("histórico persistente contém somente o total definitivo",
      registros.length === 1 && registros[0].total === concorrentes[0].data.roll.total);
    await prisma.$executeRaw`DELETE FROM dice_roll_logs WHERE id = ${primeira.data.roll.id}`;
  }
  check("retry da entrada devolve o resultado definitivo", (await http("/dice/roll", entrada, guerreiro.token)).data.roll.total === concorrentes[0].data.roll.total);
  const atualGuerreiro = await prisma.character.findUniqueOrThrow({ where: { id: guerreiro.c.id } });
  check("resultado já adjudicado não pode ser reaberto", (await http(`${endpoint}/roll`, {
    ...adjudicar, expectedVersion: atualGuerreiro.version, operationId: randomUUID(),
  })).status === 409);
  await prisma.character.update({ where: { id: guerreiro.c.id }, data: { classState: {}, version: { increment: 1 } } });
  const pericia = await http("/dice/roll", { ...entrada, kind: "skill", clientId: randomUUID() }, guerreiro.token);
  check("teste de habilidade nunca espera Indomável", pericia.status === 201 && !pericia.data.roll.bardRollPending);
  await http("/dice/roll", { ...entrada, clientId: randomUUID() }, guerreiro.token);
  const segunda = (await http(`${endpoint}/options`)).data;
  const sucesso = await http(`${endpoint}/roll`, {
    ...adjudicar, pendingId: segunda.pendingRoll.id, adjudication: "success",
    operationId: randomUUID(), expectedVersion: segunda.version,
  });
  check("sucesso confirmado fecha o recibo sem Indomável", sucesso.status === 200 && sucesso.data.finished && !sucesso.data.roll.bardRollPending);
  console.log(n + " verificações de Bardo e Indomável na exploração aprovadas.");
} finally {
  await prisma.effectOperation.deleteMany({
    where: {
      kind: {
        in: ["bard-exploration-words", "bard-exploration-words-decision"],
      },
      OR: [{ snapshot: { path: ["bardId"], equals: chars[1] } }],
    },
  });
  await prisma.mechanicalOperation.deleteMany({
    where: { entityId: { in: [...chars, ...creatures] } },
  });
  await prisma.effectInstance.deleteMany({ where: { id: { in: effects } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

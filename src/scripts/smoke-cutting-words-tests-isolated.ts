import { io, type Socket } from "socket.io-client";
import { setBroadcaster } from "../realtime/hub.js";
/** Testes solicitados: cluster próprio, fixtures exclusivas, HTTP e callback de dado somente interno. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { normalizeClassState } from "../modules/shared/classes.js";
import { economyOf } from "../modules/shared/action-economy.js";
import { resolveCombatTest } from "../modules/combat/requested-tests.service.js";
import { tableRollSchema } from "../modules/dice/dice.schema.js";
import { withPostRollDie } from "../modules/effects/inspiration-consumption.js";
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
setBroadcaster({
  toUser() {},
  toMasters() {},
  toPlayers() {},
  toTable() {},
  presence() {},
  disconnectUser() {},
});
let watcher: Socket | undefined;
const delivered: any[] = [];
let checks = 0;
const check = (s: string, v: unknown) => {
  assert.ok(v, s);
  checks++;
};
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [],
  creatures: string[] = [];
try {
  const make = async (role: "PLAYER" | "MASTER") => {
    const u = await prisma.user.create({
      data: {
        username: "palavras_teste_" + randomUUID(),
        displayName: "Fixture de teste",
        passwordHash: "fixture",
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
  const owner = await make("PLAYER"),
    bard = await make("PLAYER"),
    master = await make("MASTER");
  const subject = await prisma.character.create({
    data: {
      userId: owner.u.id,
      name: "Sujeito Fixture",
      creationFinalized: true,
      hpCurrent: 100,
      hpMax: 100,
      strength: 16,
      classes: [{ classKey: "fighter", level: 3 }],
      skills: { athletics: { proficient: true, expertise: false } },
    },
  });
  chars.push(subject.id);
  const singer = await prisma.character.create({
    data: {
      userId: bard.u.id,
      name: "Bardo Fixture",
      creationFinalized: true,
      hpCurrent: 100,
      hpMax: 100,
      charisma: 16,
      classes: [
        { classKey: "bard", level: 9, subclass: "Colégio do Conhecimento" },
      ],
      classState: { active: [], used: {}, choices: {} },
    },
  });
  chars.push(singer.id);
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
            characterId: subject.id,
            ownerUserId: owner.u.id,
            name: subject.name,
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
            characterId: singer.id,
            ownerUserId: bard.u.id,
            name: singer.name,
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
  const subjectUnit = combat.combatants.find(
      (u) => u.characterId === subject.id,
    )!,
    bardUnit = combat.combatants.find((u) => u.characterId === singer.id)!;
  watcher = io("http://127.0.0.1:3309", {
    auth: { token: owner.token },
    transports: ["websocket"],
  });
  await new Promise<void>((resolve, reject) => {
    watcher!.once("connect", () => resolve());
    watcher!.once("connect_error", reject);
  });
  watcher.on("dice:roll", (p) => delivered.push(p));
  const version = async () =>
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .version;
  const row = () =>
    prisma.character.findUniqueOrThrow({ where: { id: singer.id } });
  const http = async (path: string, body?: unknown, token = owner.token) => {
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
  const cards = async (token = owner.token) =>
    (await http(`/combat/${combat.id}/resolution-requests`, undefined, token))
      .data.requests;
  const word = async (token = bard.token) =>
    (await cards(token)).find((r: any) => r.cuttingWords)?.cuttingWords;
  const request = async (kind = "skill", key = "athletics") => {
    const r = await http(
      `/combat/${combat.id}/participants/${subjectUnit.id}/tests`,
      {
        kind,
        key,
        dc: 15,
        expectedVersion: await version(),
        operationId: randomUUID(),
      },
      master.token,
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return prisma.combatTestRequest.findFirstOrThrow({
      where: { combatId: combat.id, status: "pending" },
    });
  };
  const body = (r: any) => ({
    pendingCombatTestId: r.id,
    expectedTestVersion: r.version,
    clientId: randomUUID(),
    kind: "free",
    dice: [{ sides: 100 }],
    bonus: 99,
    ability: "charisma",
    label: "Não confiar no cliente",
  });
  const action = async (
    card: any,
    action: string,
    token = bard.token,
    extra: any = {},
  ) =>
    http(
      `/combat/cutting-words/${combat.id}/${card.id}`,
      {
        action,
        expectedVersion: (await row()).version,
        expectedCombatVersion: await version(),
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  const verdicts = async () =>
    (
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .economyLog as { action: string }[]
    ).filter((e) => e.action === "requested-test").length;
  const reset = async () => {
    await prisma.combat.update({
      where: { id: combat.id },
      data: { economyLog: [] },
    });
    await prisma.reactionOpportunity.deleteMany({
      where: { combatId: combat.id },
    });
    await prisma.combatOperation.deleteMany({ where: { combatId: combat.id } });
    await prisma.combatTestRequest.deleteMany({
      where: { combatId: combat.id },
    });
    await prisma.effectInstance.deleteMany({
      where: { targetEntityId: { in: chars } },
    });
    await prisma.character.update({
      where: { id: singer.id },
      data: {
        mechanicalState: {},
        classState: { active: [], used: {}, choices: {} },
        version: { increment: 1 },
      },
    });
    await prisma.character.update({
      where: { id: subject.id },
      data: { mechanicalState: {}, version: { increment: 1 } },
    });
    await prisma.combatant.update({
      where: { id: bardUnit.id },
      data: {
        turnEconomy: {
          actionsGranted: 1,
          actionsUsed: 0,
          movementBudget: 9,
          reactionAvailable: true,
        },
      },
    });
  };
  const gift = () =>
    prisma.effectInstance.create({
      data: {
        definitionId: "feature.bardic-inspiration.d8",
        label: "Inspiração Fixture",
        sourceType: "feature",
        sourceId: randomUUID(),
        sourceEntityKind: "character",
        sourceEntityId: singer.id,
        targetEntityKind: "character",
        targetEntityId: subject.id,
        createdBy: master.u.id,
        visibility: "public",
        status: "active",
        modifiers: [],
        conditions: [],
        turnTriggers: [],
      },
    });
  let r = await request(),
    input = body(r),
    rolled = await http("/dice/roll", input);
  assert.equal(rolled.status, 201, JSON.stringify(rolled.data));
  let provisional = rolled.data.roll;
  check(
    "Perícia usa bônus canônico e ignora dado/bônus do cliente",
    provisional.bonus === 5 &&
      provisional.dice.every((d: any) => d.sides === 20),
  );
  check(
    "Resultado permanece provisório",
    provisional.cuttingWordsPending &&
      !(
        await prisma.combatTestRequest.findUniqueOrThrow({
          where: { id: r.id },
        })
      ).status.includes("resolved"),
  );
  check(
    "Card de rolar desaparece ao abrir reação",
    !(await cards()).some((c: any) => c.requestedTest?.id === r.id),
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  check(
    "WebSocket não publica resultado provisório",
    !delivered.some((p) => p.roll?.clientId === input.clientId),
  );
  check("Registro ainda não anuncia veredito", (await verdicts()) === 0);
  const again = await http("/dice/roll", input);
  assert.equal(again.status, 201, JSON.stringify(again.data));
  check(
    "Retry devolve o mesmo d20",
    again.status === 201 &&
      JSON.stringify(again.data.roll.dice) === JSON.stringify(provisional.dice),
  );
  check(
    "Segundo pedido não rerrola",
    (await http("/dice/roll", { ...input, clientId: randomUUID() })).status ===
      409,
  );
  check(
    "Próximo turno bloqueado",
    (
      await http(
        "/combat/next-turn",
        {
          combatId: combat.id,
          expectedVersion: await version(),
          operationId: randomUUID(),
        },
        master.token,
      )
    ).status === 409,
  );
  let c = await word();
  check(
    "Card identifica teste de habilidade",
    c.context === "check" && c.total === provisional.total,
  );
  check(
    "Outro dono não gasta o recurso",
    (await action(c, "use", owner.token)).status === 403,
  );
  check(
    "Mestre não gasta reação alheia",
    (await action(c, "use", master.token)).status === 403,
  );
  check(
    "Sem confirmação não cobra uso",
    (await action(c, "use")).status === 409 &&
      !normalizeClassState((await row()).classState).used["bardic-inspiration"],
  );
  check(
    "Mestre confirma",
    (await action(c, "confirm", master.token, { applies: true })).status ===
      200,
  );
  c = await word();
  if (process.env.CUTTING_TESTS_FIXTURE_OUTPUT)
    writeFileSync(
      process.env.CUTTING_TESTS_FIXTURE_OUTPUT,
      JSON.stringify({ player: c, master: await word(master.token) }),
    );
  const useBody = {
    action: "use",
    expectedVersion: (await row()).version,
    expectedCombatVersion: await version(),
    operationId: randomUUID(),
  };
  const applied = await http(
    `/combat/cutting-words/${combat.id}/${c.id}`,
    useBody,
    bard.token,
  );
  assert.equal(applied.status, 200, JSON.stringify(applied.data));
  const final = applied.data.roll;
  check(
    "Final mantém o mesmo d20",
    JSON.stringify(final.dice) === JSON.stringify(provisional.dice),
  );
  check(
    "Dado negativo é rolado no servidor",
    final.total < provisional.total &&
      provisional.total - final.total <= 8 &&
      final.effectModifiers.dice.at(-1).sign === -1,
  );
  check(
    "Consome um uso e uma Reação",
    normalizeClassState((await row()).classState).used["bardic-inspiration"] ===
      1 &&
      !economyOf(
        (
          await prisma.combatant.findUniqueOrThrow({
            where: { id: bardUnit.id },
          })
        ).turnEconomy,
      ).reactionAvailable,
  );
  check(
    "Não cobra Ação do sujeito nem do Bardo",
    economyOf(
      (
        await prisma.combatant.findUniqueOrThrow({
          where: { id: subjectUnit.id },
        })
      ).turnEconomy,
    ).actionsUsed === 0 &&
      economyOf(
        (
          await prisma.combatant.findUniqueOrThrow({
            where: { id: bardUnit.id },
          })
        ).turnEconomy,
      ).actionsUsed === 0,
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  check(
    "WebSocket publica o total final uma vez",
    delivered.filter((p) => p.roll?.clientId === input.clientId).length === 1 &&
      delivered.find((p) => p.roll?.clientId === input.clientId).roll.total ===
        final.total,
  );
  check("Anuncia veredito uma vez", (await verdicts()) === 1);
  check(
    "Replay de reação não cobra novamente",
    (
      await http(
        `/combat/cutting-words/${combat.id}/${c.id}`,
        useBody,
        bard.token,
      )
    ).status === 200 &&
      normalizeClassState((await row()).classState).used[
        "bardic-inspiration"
      ] === 1,
  );
  check(
    "Retry original vê total final",
    (await http("/dice/roll", input)).data.roll.total === final.total,
  );
  await reset();
  r = await request("ability", "strength");
  input = body(r);
  provisional = (await http("/dice/roll", input)).data.roll;
  c = await word();
  const declined = await action(c, "decline");
  check(
    "Teste de atributo aceita recusa sem reduzir",
    declined.status === 200 && declined.data.roll.total === provisional.total,
  );
  check(
    "Recusa é gratuita",
    !normalizeClassState((await row()).classState).used["bardic-inspiration"],
  );
  await reset();
  await gift();
  r = await request();
  input = body(r);
  provisional = (await http("/dice/roll", input)).data.roll;
  check(
    "Inspiração vem primeiro e ainda não abre Palavras",
    provisional.inspirationPending &&
      provisional.cuttingWordsQueued &&
      !(await word()),
  );
  const inspireCard = (await cards()).find((c: any) => c.inspirationDecision),
    d = inspireCard.inspirationDecision;
  const inspireBody = {
    useInspiration: true,
    expectedVersion: d.characterVersion,
    expectedTestVersion: inspireCard.requestedTest.version,
    operationId: randomUUID(),
  };
  const inspired = await http(
    `/combat/${combat.id}/tests/${r.id}/inspiration`,
    inspireBody,
  );
  assert.equal(inspired.status, 200, JSON.stringify(inspired.data));
  check(
    "Depois da Inspiração teste ainda aguarda reação",
    inspired.data.roll.cuttingWordsPending && !!(await word()),
  );
  check("Não anuncia sucesso entre decisões", (await verdicts()) === 0);
  check(
    "Retry de Inspiração não repete dado",
    (await http(`/combat/${combat.id}/tests/${r.id}/inspiration`, inspireBody))
      .data.roll.total === inspired.data.roll.total,
  );
  c = await word();
  await action(c, "decline");
  check(
    "Final preserva Inspiração anterior",
    (await http("/dice/roll", input)).data.roll.total ===
      inspired.data.roll.total,
  );
  check(
    "Retry da Inspiração acompanha o encerramento",
    (await http(`/combat/${combat.id}/tests/${r.id}/inspiration`, inspireBody))
      .data.roll.cuttingWordsPending === false,
  );
  await reset();
  await gift();
  r = await request();
  input = body(r);
  await http("/dice/roll", input);
  const cancelInput = {
    expectedVersion: await version(),
    operationId: randomUUID(),
  };
  check(
    "Mestre cancela fila ainda na Inspiração",
    (
      await http(
        `/combat/${combat.id}/tests/${r.id}/cancel`,
        cancelInput,
        master.token,
      )
    ).status === 200 &&
      (
        await prisma.combatTestRequest.findUniqueOrThrow({
          where: { id: r.id },
        })
      ).status === "cancelled",
  );
  check(
    "Retry do cancelamento preserva recibo",
    (
      await http(
        `/combat/${combat.id}/tests/${r.id}/cancel`,
        cancelInput,
        master.token,
      )
    ).status === 200,
  );
  await reset();
  r = await request("save", "strength");
  provisional = (await http("/dice/roll", body(r))).data.roll;
  check(
    "Salvaguarda não abre Palavras",
    !provisional.cuttingWordsPending &&
      !(await word()) &&
      (
        await prisma.combatTestRequest.findUniqueOrThrow({
          where: { id: r.id },
        })
      ).status === "resolved",
  );
  await reset();
  r = await request();
  provisional = (
    await http(
      "/dice/roll",
      { ...body(r), visibility: "private" },
      master.token,
    )
  ).data.roll;
  check(
    "Rolagem privada não abre janela pública",
    provisional.isPrivate && !(await word()),
  );
  await reset();
  r = await request();
  input = body(r);
  await http("/dice/roll", input);
  c = await word();
  check(
    "Cancelamento do card não publica sucesso",
    (await action(c, "cancel", master.token)).status === 200 &&
      (await verdicts()) === 0,
  );
  await reset();
  r = await request();
  input = body(r);
  await http("/dice/roll", input);
  c = await word();
  await action(c, "confirm", master.token, { applies: true });
  const raceBody = {
    action: "use",
    expectedVersion: (await row()).version,
    expectedCombatVersion: await version(),
    operationId: randomUUID(),
  };
  const race = await Promise.all([
    http(`/combat/cutting-words/${combat.id}/${c.id}`, raceBody, bard.token),
    http(
      `/combat/cutting-words/${combat.id}/${c.id}`,
      { ...raceBody, operationId: randomUUID() },
      bard.token,
    ),
  ]);
  check(
    "Concorrência tem um vencedor",
    race.filter((x) => x.status === 200).length === 1 &&
      race.filter((x) => x.status === 409).length === 1,
  );
  const base = {
    ...final,
    total: 20,
    minimumTotal: { value: 20, baseTotal: 7, label: "Força Indomável" },
  };
  const floor = withPostRollDie(base, {
    sides: 8,
    value: 8,
    sign: -1,
    label: "Palavras de Interrupção",
  });
  check(
    "Piso é aplicado depois da redução",
    floor.total === 20 && floor.minimumTotal?.baseTotal === -1,
  );

  await reset();
  r = await request();
  input = body(r);
  await http("/dice/roll", input);
  c = await word();
  await action(c, "confirm", master.token, { applies: true });
  assert.match(r.id, /^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION smoke_cure_wounds.fixture_reject_test_finish() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${r.id}' AND NEW.status = 'resolved' THEN RAISE EXCEPTION 'falha controlada do teste'; END IF; RETURN NEW; END $$`,
  );
  try {
    await prisma.$executeRawUnsafe(
      "CREATE TRIGGER fixture_reject_test_finish BEFORE UPDATE ON smoke_cure_wounds.combat_test_requests FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_test_finish()",
    );
    const failure = await action(c, "use");
    check(
      "Falha ao finalizar reverte recurso e Reação",
      failure.status === 500 &&
        !normalizeClassState((await row()).classState).used[
          "bardic-inspiration"
        ] &&
        economyOf(
          (
            await prisma.combatant.findUniqueOrThrow({
              where: { id: bardUnit.id },
            })
          ).turnEconomy,
        ).reactionAvailable,
    );
    check("Falha não anuncia veredito", (await verdicts()) === 0);
  } finally {
    await prisma.$executeRawUnsafe(
      "DROP TRIGGER IF EXISTS fixture_reject_test_finish ON smoke_cure_wounds.combat_test_requests",
    );
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION smoke_cure_wounds.fixture_reject_test_finish()",
    );
  }
  await action(await word(), "decline");
  await reset();
  const creature = await prisma.creature.create({
    data: {
      name: "NPC de Teste Fixture",
      kind: "NPC",
      strength: 16,
      hpCurrent: 20,
      hpMax: 20,
      armorClass: 12,
    },
  });
  creatures.push(creature.id);
  const npc = await prisma.combatant.create({
    data: {
      combatId: combat.id,
      kind: "NPC",
      creatureId: creature.id,
      name: creature.name,
      initiative: 5,
      dexterityMod: 0,
      hpCurrent: 20,
      hpMax: 20,
      spatialPosition: { xFeet: 10, yFeet: 0 },
      elevationFeet: 0,
    },
  });
  const npcAsked = await http(
    `/combat/${combat.id}/participants/${npc.id}/tests`,
    {
      kind: "ability",
      key: "strength",
      dc: 15,
      expectedVersion: await version(),
      operationId: randomUUID(),
    },
    master.token,
  );
  assert.equal(npcAsked.status, 200, JSON.stringify(npcAsked.data));
  r = await prisma.combatTestRequest.findFirstOrThrow({
    where: { combatId: combat.id, combatantId: npc.id, status: "pending" },
  });
  provisional = (
    await http("/dice/roll", { ...body(r), visibility: "public" }, master.token)
  ).data.roll;
  check(
    "Teste público de NPC abre a reação",
    provisional.cuttingWordsPending && !!(await word()),
  );
  c = await word();
  await action(c, "confirm", master.token, { applies: true });
  const npcDone = await action(c, "use");
  check(
    "Conclui teste de NPC sem expor seus PV",
    npcDone.status === 200 &&
      npcDone.data.roll.total < provisional.total &&
      npcDone.data.combat.combatants.find((u: any) => u.id === npc.id)
        .hpCurrent === null,
  );
  await reset();
  const privateRequest=async(allowed:boolean,token=master.token)=>http(`/combat/${combat.id}/participants/${npc.id}/tests`,{kind:'ability',key:'strength',dc:99,privateWordsAllowed:allowed,expectedVersion:await version(),operationId:randomUUID()},token);
  check('Jogador não abre oportunidade de rolagem privada',(await privateRequest(true,bard.token)).status===403);
  const plain=await privateRequest(false);assert.equal(plain.status,200,JSON.stringify(plain.data));let privateTest=await prisma.combatTestRequest.findFirstOrThrow({where:{combatId:combat.id,status:'pending'}});let privateRoll=(await http('/dice/roll',{...body(privateTest),visibility:'private'},master.token)).data.roll;
  check('Privado sem autorização não oferece Palavras',privateRoll.isPrivate&&!privateRoll.cuttingWordsPending&&!await word());
  await reset();const opened=await privateRequest(true);assert.equal(opened.status,200,JSON.stringify(opened.data));privateTest=await prisma.combatTestRequest.findFirstOrThrow({where:{combatId:combat.id,status:'pending'}});const privateInput={...body(privateTest),visibility:'private'};const marker=delivered.length;privateRoll=(await http('/dice/roll',privateInput,master.token)).data.roll;
  check('Mestre abre janela antes do veredito',privateRoll.isPrivate&&privateRoll.cuttingWordsPending&&(await verdicts())===0&&(await prisma.combatTestRequest.findUniqueOrThrow({where:{id:privateTest.id}})).status==='pending');
  const hiddenCard=await word();check('Convite não contém total nem d20',hiddenCard.privateRoll&&hiddenCard.total===null&&hiddenCard.natural===null&&hiddenCard.attackName==='Rolagem reservada autorizada pelo Mestre');check('Outros jogadores não recebem convite',!await word(owner.token));
  check('Retry não rola novamente no privado',(await http('/dice/roll',privateInput,master.token)).data.roll.id===privateRoll.id);
  const confirmedPrivate=await action(hiddenCard,'confirm',master.token,{applies:true});assert.equal(confirmedPrivate.status,200,JSON.stringify(confirmedPrivate.data));const usePrivate={action:'use',expectedVersion:(await row()).version,expectedCombatVersion:await version(),operationId:randomUUID()};const privatePath=`/combat/cutting-words/${combat.id}/${hiddenCard.id}`;const reducedPrivate=await http(privatePath,usePrivate,bard.token);assert.equal(reducedPrivate.status,200,JSON.stringify(reducedPrivate.data));const storedPrivate=(await prisma.combatTestRequest.findUniqueOrThrow({where:{id:privateTest.id}})).result as any;
  check('Resposta ao Bardo não expõe rolagem privada',reducedPrivate.data.roll===null);check('Servidor aplica dado e registra Reação no privado',storedPrivate.total<privateRoll.total&&!economyOf((await prisma.combatant.findUniqueOrThrow({where:{id:bardUnit.id}})).turnEconomy).reactionAvailable);check('Replay também esconde resultado',(await http(privatePath,usePrivate,bard.token)).data.roll===null);
  await new Promise(resolve=>setTimeout(resolve,100));check('Rolagem privada não é emitida para jogador',!delivered.slice(marker).some((e:any)=>e.id===privateRoll.id||e.roll?.id===privateRoll.id));
  await reset();await prisma.combatant.update({where:{id:npc.id},data:{spatialVisibility:'master-only'}});await privateRequest(true);privateTest=await prisma.combatTestRequest.findFirstOrThrow({where:{combatId:combat.id,status:'pending'}});privateRoll=(await http('/dice/roll',{...body(privateTest),visibility:'private'},master.token)).data.roll;check('Origem oculta não é revelada pela autorização',!privateRoll.cuttingWordsPending&&!await word());await prisma.combatant.update({where:{id:npc.id},data:{spatialVisibility:'visible'}});
  await reset();
  r = await request();
  const parsed = tableRollSchema.parse(body(r));
  const forced = await resolveCombatTest(
    owner.actor,
    parsed,
    async (canonical) => ({
      ...final,
      id: randomUUID(),
      clientId: parsed.clientId!,
      actorUserId: owner.u.id,
      actorName: subject.name,
      bonus: canonical.bonus ?? 0,
      total: 25,
      dice: [{ sides: 20, value: 20 }],
      crit: true,
      minimumTotal: undefined,
      effectModifiers: undefined,
      isPrivate: false,
      inspirationPending: false,
      cuttingWordsPending: false,
      cuttingWordsQueued: false,
    }),
  );
  check(
    "20 natural em perícia ainda permite redução",
    forced.roll.cuttingWordsPending && !!(await word()),
  );
  await action(await word(), "decline");
  await reset();
  r = await request();
  await http("/dice/roll", body(r));
  await http("/combat/end", {}, master.token);
  check(
    "Encerrar combate cancela a decisão do teste",
    (await prisma.combatTestRequest.findUniqueOrThrow({ where: { id: r.id } }))
      .status === "cancelled" && !(await word()),
  );
  console.log(
    checks +
      " verificações de Palavras de Interrupção em testes solicitados aprovadas.",
  );
} finally {
  watcher?.disconnect();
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

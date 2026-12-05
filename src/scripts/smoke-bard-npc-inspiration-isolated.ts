import {loadEntity} from '../modules/mechanical/mechanical.service.js';
import {resolveAttackDamageSpell} from '../modules/spells/execution/attack-damage-resolution.js';
import {FIRE_BOLT_DEFINITION} from '../modules/spells/execution/damage-cantrips.js';
/** Inspiração por instância NPC: cluster próprio, API e versões canônicas. */
import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { resolveAttack } from "../modules/combat/combat.service.js";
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
assert.equal(await prisma.effectInstance.count(), 0);
setBroadcaster({
  toUser() {},
  toPlayers() {},
  toMasters() {},
  toTable() {},
  presence() {},
  disconnectUser() {},
});
const casts:string[]=[];
const users: string[] = [],
  chars: string[] = [],
  creatures: string[] = [],
  combats: string[] = [],
  units: string[] = [];
let checks = 0;
const check = (label: string, ok: unknown) => {
  assert.ok(ok, label);
  checks++;
};
try {
  const make = async (role: "MASTER" | "PLAYER") => {
    const u = await prisma.user.create({
      data: {
        username: "inspiration_npc_" + randomUUID(),
        passwordHash: "fixture",
        displayName: "NPC Fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name: "Bardo Fixture",
        creationFinalized: true,
        classes: [{ classKey: "bard", level: 9, subclass: "valor" }],
        charisma: 18,
        hpCurrent: 100,
        hpMax: 100,
        armorClass: 18,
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
  const bard = await make("PLAYER"),
    master = await make("MASTER"),
    peer = await make("PLAYER");
  const template = await prisma.creature.create({
    data: {
      name: "NPC Clonado Fixture",
      kind: "NPC",
      hpCurrent: 100,
      hpMax: 100,
      attacks: [
        {
          id: "blade",
          name: "Lâmina Fixture",
          attackBonus: 6,
          reachFeet: 5,
          damage: { count: 1, sides: 6, bonus: 3, type: "Cortante" },
        },
      ],
    },
  });
  creatures.push(template.id);
  const outside = await prisma.creature.create({
    data: {
      name: "NPC Exploração Fixture",
      kind: "NPC",
      hpCurrent: 20,
      hpMax: 20,
    },
  });
  creatures.push(outside.id);
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      round: 1,
      currentIndex: 0,
      turnSequence: 1,
      spatialConfig: {
        mode: "grid-2d",
        widthFeet: 150,
        heightFeet: 150,
        cellSizeFeet: 5,
      },
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: bard.c.id,
            ownerUserId: bard.u.id,
            name: bard.c.name,
            initiative: 30,
            dexterityMod: 0,
            spatialPosition: { xFeet: 0, yFeet: 0 },
            elevationFeet: 0,
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
          ...[
            { name: "Cópia A", x: 5, init: 20 },
            { name: "Cópia B", x: 10, init: 10 },
            { name: "SEGREDO_NPC_FIXTURE", x: 15, init: 5, hidden: true },
            { name: "NPC Distante", x: 100, init: 4 },
          ].map((n) => ({
            kind: "NPC" as const,
            creatureId: template.id,
            name: n.name,
            hpCurrent: 100,
            hpMax: 100,
            initiative: n.init,
            dexterityMod: 0,
            spatialPosition: { xFeet: n.x, yFeet: 0 },
            elevationFeet: 0,
            spatialVisibility: n.hidden ? "master-only" : "public",
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          })),
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  units.push(...combat.combatants.map((u) => u.id));
  const a = combat.combatants.find((u) => u.name === "Cópia A")!,
    b = combat.combatants.find((u) => u.name === "Cópia B")!,
    hidden = combat.combatants.find((u) => u.name === "SEGREDO_NPC_FIXTURE")!,
    far = combat.combatants.find((u) => u.name === "NPC Distante")!,
    source = combat.combatants.find((u) => u.characterId === bard.c.id)!;
  const bc = () =>
      prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } }),
    cv = async () =>
      (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
        .version,
    npc = (id: string) => prisma.combatant.findUniqueOrThrow({ where: { id } });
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
  const options = async (token = bard.token, target = false) => {
    const r = await http(
      `/characters/${target ? bard.c.id : "me"}/features/bardic-inspiration/options`,
      undefined,
      token,
    );
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data;
  };
  const grant = async (
    id: string,
    token = bard.token,
    target = false,
    extra = {},
  ) =>
    http(
      `/characters/${target ? bard.c.id : "me"}/features/bardic-inspiration/grant`,
      {
        targetEntity: { kind: "combatant", id },
        combatId: combat.id,
        expectedVersion: (await bc()).version,
        expectedTargetVersion: (await npc(id)).mechanicalVersion,
        expectedCombatVersion: await cv(),
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  const rearm = async () => {
    await prisma.combatant.update({
      where: { id: source.id },
      data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
    });
    await prisma.combat.update({
      where: { id: combat.id },
      data: {
        currentIndex: 0,
        turnSequence: { increment: 1 },
        version: { increment: 1 },
      },
    });
  };
  let opts = await options();
  check(
    "oferece instâncias visíveis",
    opts.targets.some(
      (t: any) => t.id === a.id && t.entity.kind === "combatant",
    ) && opts.targets.some((t: any) => t.id === b.id),
  );
  check(
    "não revela instância escondida",
    !JSON.stringify(opts).includes("SEGREDO_NPC_FIXTURE") &&
      !opts.targets.some((t: any) => t.id === hidden.id),
  );
  check(
    "alcance comprovado bloqueia alvo distante",
    opts.targets.find((t: any) => t.id === far.id).reason?.includes("18 m"),
  );
  check(
    "jogador não força NPC oculto",
    (await grant(hidden.id)).status === 409,
  );
  check(
    "Mestre não sobrescreve fora de alcance",
    (
      await grant(far.id, master.token, true, {
        confirmation: { withinRange: true, canHear: true },
      })
    ).status === 409,
  );
  const body = {
    targetEntity: { kind: "combatant", id: a.id },
    combatId: combat.id,
    expectedVersion: (await bc()).version,
    expectedTargetVersion: (await npc(a.id)).mechanicalVersion,
    expectedCombatVersion: await cv(),
    operationId: randomUUID(),
    confirmation: { withinRange: true, canHear: true },
  };
  let gifted = await http(
    `/characters/${bard.c.id}/features/bardic-inspiration/grant`,
    body,
    master.token,
  );
  assert.equal(gifted.status, 200, JSON.stringify(gifted.data));
  const effectA = gifted.data.effect;
  check(
    "concessão usa mesma reserva e Ação Bônus",
    normalizeClassState((await bc()).classState).used["bardic-inspiration"] ===
      1 && economyOf((await npc(source.id)).turnEconomy).bonusActionUsed,
  );
  check(
    "efeito pertence à instância A",
    effectA.targetEntity.kind === "combatant" &&
      effectA.targetEntity.id === a.id,
  );
  check(
    "cópia B não compartilha dado",
    !(await prisma.effectInstance.findFirst({
      where: {
        targetEntityKind: "combatant",
        targetEntityId: b.id,
        status: "active",
      },
    })),
  );
  check(
    "retry não repete concessão",
    (
      await http(
        `/characters/${bard.c.id}/features/bardic-inspiration/grant`,
        body,
        master.token,
      )
    ).data.replayed,
  );
  await rearm();
  check(
    "não acumula segundo dado",
    (
      await grant(a.id, master.token, true, {
        confirmation: { withinRange: true, canHear: true },
      })
    ).status === 409,
  );
  gifted = await grant(b.id, master.token, true, {
    confirmation: { withinRange: true, canHear: true },
  });
  assert.equal(gifted.status, 200, JSON.stringify(gifted.data));
  const effectB = gifted.data.effect;
  await prisma.combat.update({
    where: { id: combat.id },
    data: { currentIndex: 1 },
  });
  const attack = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackerCombatantId: a.id,
    targetCombatantId: source.id,
    attackId: "blade",
  };
  let started = await resolveAttack(master.actor, attack, {
    roll: (sides) => (sides === 20 ? 12 : 1),
  });
  check("ataque do NPC pausa depois do d20", started.result === null);
  const card = (
    await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      master.token,
    )
  ).data.requests.find((c: any) => c.inspirationDecision)?.inspirationDecision;
  check(
    "jogador não recebe decisão nem total do NPC",
    !(
      await http(
        `/combat/${combat.id}/resolution-requests`,
        undefined,
        peer.token,
      )
    ).data.requests.some((c: any) => c.inspirationDecision),
  );
  const path = `/combat/weapon-inspiration/${combat.id}/${attack.operationId}/decide`,
    choice = {
      useInspiration: true,
      expectedVersion: card.characterVersion,
      expectedTestVersion: 1,
      expectedCombatVersion: await cv(),
      operationId: randomUUID(),
    };
  check(
    "jogador não gasta pelo NPC",
    (await http(path, choice, bard.token)).status === 403,
  );
  const used = await http(path, choice, master.token);
  assert.equal(used.status, 200, JSON.stringify(used.data));
  check(
    "NPC usa mesmo d20 e dado recebido",
    used.data.result.hit &&
      used.data.result.attackRoll === 12 &&
      used.data.result.attackTotal > 18,
  );
  check(
    "consumo de A não afeta B",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: effectA.id },
      })
    ).status === "ended" &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: effectB.id },
        })
      ).status === "active",
  );
  check(
    "consumo não cobra reserva do doador outra vez",
    normalizeClassState((await bc()).classState).used["bardic-inspiration"] ===
      2,
  );
  check(
    "retry do consumo não repete ação",
    (await http(path, choice, master.token)).data.replayed &&
      economyOf((await npc(a.id)).turnEconomy).actionsUsed === 1,
  );

  // O Mestre pode reservar o mesmo dado para dano em vez do acerto.
  await prisma.combatant.update({
    where: { id: a.id },
    data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
  });
  await prisma.combat.update({
    where: { id: combat.id },
    data: { currentIndex: 2, version: { increment: 1 } },
  });
  await prisma.combatant.update({where:{id:b.id},data:{spatialPosition:{xFeet:5,yFeet:5}}});
  const second = {
    combatId: combat.id,
    expectedVersion: await cv(),
    operationId: randomUUID(),
    attackerCombatantId: b.id,
    targetCombatantId: source.id,
    attackId: "blade",
  };
  await resolveAttack(master.actor, second, {
    roll: (sides) => (sides === 20 ? 12 : 1),
  });
  let cards = (
      await http(
        `/combat/${combat.id}/resolution-requests`,
        undefined,
        master.token,
      )
    ).data.requests,
    decision = cards.find(
      (c: any) => c.inspirationDecision,
    )?.inspirationDecision;
  let skipped = await http(
    `/combat/weapon-inspiration/${combat.id}/${second.operationId}/decide`,
    {
      useInspiration: false,
      expectedVersion: decision.characterVersion,
      expectedTestVersion: 1,
      expectedCombatVersion: await cv(),
      operationId: randomUUID(),
    },
    master.token,
  );
  assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
  cards = (
    await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      master.token,
    )
  ).data.requests;
  const valor = cards.find((c: any) => c.combatInspiration)?.combatInspiration;
  check(
    "NPC pode reservar dado para dano crítico",
    valor?.kind === "damage" && valor.canDecide,
  );
  const damageBody = {
    action: "use",
    expectedCombatVersion: await cv(),
    expectedVersion: valor.characterVersion,
    operationId: randomUUID(),
    damageComponentIndex: 0,
  };
  const damagePath = `/combat/valor-inspiration/${combat.id}/${valor.operationId}`;
  check(
    "jogador não decide dano do NPC",
    (await http(damagePath, damageBody, bard.token)).status === 403,
  );
  const boosted = await http(damagePath, damageBody, master.token);
  assert.equal(boosted.status, 200, JSON.stringify(boosted.data));
  check(
    "mesmo dado é consumido no dano do NPC",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: effectB.id },
      })
    ).status === "ended",
  );
  check(
    "retry de dano não repete gasto",
    (await http(damagePath, damageBody, master.token)).data.replayed,
  );
  // Testes e salvaguardas solicitados usam o resultado já rolado no servidor.
  await rearm();
  gifted = await grant(a.id, master.token, true, {
    confirmation: { withinRange: true, canHear: true },
  });
  assert.equal(gifted.status, 200, JSON.stringify(gifted.data));
  const requested = await http(
    `/combat/${combat.id}/participants/${a.id}/tests`,
    {
      kind: "save",
      key: "wisdom",
      dc: 15,
      expectedVersion: await cv(),
      operationId: randomUUID(),
    },
    master.token,
  );
  assert.equal(requested.status, 200, JSON.stringify(requested.data));
  const test = await prisma.combatTestRequest.findFirstOrThrow({
    where: { combatId: combat.id, combatantId: a.id, status: "pending" },
  });
  const rolled = await http(
    "/dice/roll",
    {
      pendingCombatTestId: test.id,
      expectedTestVersion: test.version,
      clientId: randomUUID(),
      kind: "free",
      dice: [{ sides: 20 }],
      bonus: 0,
      label: "Fixture NPC",
    },
    master.token,
  );
  assert.equal(rolled.status, 201, JSON.stringify(rolled.data));
  check(
    "NPC recebe decisão após salvaguarda",
    rolled.data.roll.inspirationPending,
  );
  cards = (
    await http(
      `/combat/${combat.id}/resolution-requests`,
      undefined,
      master.token,
    )
  ).data.requests;
  const testCard = cards.find((c: any) => c.requestedTest?.id === test.id),
    testDecision = testCard.inspirationDecision;
  check(
    "card NPC inclui versão do combate",
    testDecision.npc && testDecision.combatVersion === (await cv()),
  );
  const testBody = {
      useInspiration: true,
      expectedVersion: testDecision.characterVersion,
      expectedTestVersion: testCard.requestedTest.version,
      expectedCombatVersion: testDecision.combatVersion,
      operationId: randomUUID(),
    },
    testPath = `/combat/${combat.id}/tests/${test.id}/inspiration`;
  check(
    "salvaguarda NPC não é decidida por jogador",
    (await http(testPath, testBody, bard.token)).status === 403,
  );
  const saved = await http(testPath, testBody, master.token);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  check(
    "salvaguarda preserva d20 e soma dado",
    saved.data.roll.total > rolled.data.roll.total &&
      JSON.stringify(saved.data.roll.dice) ===
        JSON.stringify(rolled.data.roll.dice),
  );
  check(
    "retry da salvaguarda é idempotente",
    (await http(testPath, testBody, master.token)).data.replayed,
  );

  await rearm();gifted=await grant(a.id,master.token,true,{confirmation:{withinRange:true,canHear:true}});assert.equal(gifted.status,200,JSON.stringify(gifted.data));
  const defenseEffect=gifted.data.effect;
  await prisma.combatant.update({where:{id:source.id},data:{turnEconomy:{actionsGranted:1,movementBudget:9}}});
  await prisma.creature.update({where:{id:template.id},data:{armorClass:16}});
  await prisma.character.update({where:{id:bard.c.id},data:{attacks:[{id:'fixture',name:'Lâmina defensiva',attackBonus:6,reachFeet:5,damage:{count:1,sides:6,bonus:3,type:'Cortante'}}]}});
  const beforeHp=(await npc(a.id)).hpCurrent,defenseAttack={combatId:combat.id,expectedVersion:await cv(),operationId:randomUUID(),attackerCombatantId:source.id,targetCombatantId:a.id,attackId:'fixture'};
  const defenseStarted=await resolveAttack(bard.actor,defenseAttack,{roll:sides=>sides===20?10:1});
  cards=(await http(`/combat/${combat.id}/resolution-requests`,undefined,master.token)).data.requests;const armor=cards.find((c:any)=>c.combatInspiration)?.combatInspiration;
  check('defesa NPC pausa antes de aplicar dano',defenseStarted.result===null&&armor?.kind==='armor'&&(await npc(a.id)).hpCurrent===beforeHp);
  check('jogador não recebe decisão defensiva do NPC',!(await http(`/combat/${combat.id}/resolution-requests`,undefined,bard.token)).data.requests.some((c:any)=>c.combatInspiration));
  const armorBody={action:'use',expectedCombatVersion:await cv(),expectedVersion:armor.characterVersion,operationId:randomUUID()};
  const protectedResult=await http(`/combat/valor-inspiration/${combat.id}/${armor.operationId}`,armorBody,master.token);assert.equal(protectedResult.status,200,JSON.stringify(protectedResult.data));
  check('Inspiração na CA do NPC transforma empate em erro',protectedResult.data.result.hit===false&&(await npc(a.id)).hpCurrent===beforeHp);
  check('defesa NPC gasta mesmo dado e própria Reação',(await prisma.effectInstance.findUniqueOrThrow({where:{id:defenseEffect.id}})).status==='ended'&&!economyOf((await npc(a.id)).turnEconomy).reactionAvailable);
  await rearm();
  await prisma.character.update({where:{id:bard.c.id},data:{classState:{used:{},active:[],choices:{}},version:{increment:1}}});
  gifted = await grant(hidden.id, master.token, true, {
    confirmation: { withinRange: true, canHear: true },
  });
  assert.equal(gifted.status, 200, JSON.stringify(gifted.data));
  check(
    "Mestre administra dado privado sem expor alvo",
    gifted.data.effect.visibility === "private" &&
      !(await options()).targets.some((t: any) => t.id === hidden.id),
  );

  // Salvaguardas geradas por efeitos, inclusive em audiência privada do Mestre.
  const effectSave=async(dc:number,visibility:'public'|'private')=>prisma.pendingEffectSave.create({data:{definitionId:'spell.hold-person',casterEntityKind:'character',casterEntityId:bard.c.id,targetEntityKind:'combatant',targetEntityId:a.id,ability:'wisdom',dc,visibility,operationId:randomUUID(),fingerprint:'fixture',createdBy:master.u.id}});
  const inspireNpc=()=>prisma.effectInstance.create({data:{definitionId:'feature.bardic-inspiration.d8',label:'Inspiração Fixture',sourceType:'feature',sourceId:randomUUID(),sourceEntityKind:'character',sourceEntityId:bard.c.id,sourceLabel:bard.c.name,targetEntityKind:'combatant',targetEntityId:a.id,createdBy:master.u.id,visibility:'private',status:'active',modifiers:[],conditions:[],turnTriggers:[]}});
  const received=await inspireNpc(),generated=await effectSave(0,'private');
  const generatedBody={pendingEffectSaveId:generated.id,clientId:randomUUID(),dice:[{sides:20}],kind:'save',visibility:'private'};
  check('jogador não rola salvaguarda gerada de NPC',(await http('/dice/roll',generatedBody,bard.token)).status===403);
  const provisional=await http('/dice/roll',generatedBody,master.token);assert.equal(provisional.status,201,JSON.stringify(provisional.data));
  check('efeito gerado aguarda Inspiração e preserva audiência',provisional.data.roll.inspirationPending&&provisional.data.roll.isPrivate&&(await prisma.pendingEffectSave.findUniqueOrThrow({where:{id:generated.id}})).status==='pending');
  assert.deepEqual((await http('/dice/roll',generatedBody,master.token)).data.roll,provisional.data.roll);check('retry preserva d20 de efeito gerado',true);
  cards=(await http(`/combat/${combat.id}/resolution-requests`,undefined,master.token)).data.requests;const saveChoice=cards.find((c:any)=>c.reference.pendingId===generated.id)?.inspirationDecision;
  if(process.env.NPC_SAVE_CARD_OUTPUT)writeFileSync(process.env.NPC_SAVE_CARD_OUTPUT,JSON.stringify(cards.find((c:any)=>c.reference.pendingId===generated.id)));
  check('decisão gerada NPC aparece ao Mestre',saveChoice?.npc&&saveChoice.canDecide&&saveChoice.characterVersion===(await npc(a.id)).mechanicalVersion);
  check('decisão gerada NPC não vaza aos jogadores',!(await http(`/combat/${combat.id}/resolution-requests`,undefined,bard.token)).data.requests.some((c:any)=>c.reference.pendingId===generated.id));
  const saveBody={useInspiration:true,expectedVersion:saveChoice.characterVersion,expectedTestVersion:saveChoice.version,expectedCombatVersion:saveChoice.combatVersion,operationId:randomUUID()},savePath=`/combat/effect-saves/${generated.id}/inspiration`;
  check('terceiro não gasta dado de efeito NPC',(await http(savePath,saveBody,bard.token)).status===403);
  check('versão de combate obsoleta não consome',(await http(savePath,{...saveBody,expectedCombatVersion:999},master.token)).status===409&&(await prisma.effectInstance.findUniqueOrThrow({where:{id:received.id}})).status==='active');
  const resolvedSave=await http(savePath,saveBody,master.token);assert.equal(resolvedSave.status,200,JSON.stringify(resolvedSave.data));
  check('final de efeito conserva d20 e soma Inspiração',resolvedSave.data.roll.total>provisional.data.roll.total&&JSON.stringify(resolvedSave.data.roll.dice)===JSON.stringify(provisional.data.roll.dice));
  check('efeito resolvido consome só dado recebido',(await prisma.pendingEffectSave.findUniqueOrThrow({where:{id:generated.id}})).status==='resolved'&&(await prisma.effectInstance.findUniqueOrThrow({where:{id:received.id}})).status==='ended');
  check('replay de efeito não repete consumo',(await http(savePath,saveBody,master.token)).data.replayed);
  check('chave de efeito com escolha alterada é recusada',(await http(savePath,{...saveBody,useInspiration:false},master.token)).data.error==='IDEMPOTENCY_KEY_REUSED');

  const conserved=await inspireNpc(),failedEffect=await effectSave(100,'public');
  const failedRoll=await http('/dice/roll',{pendingEffectSaveId:failedEffect.id,clientId:randomUUID(),dice:[{sides:20}],kind:'save'},master.token);assert.equal(failedRoll.status,201,JSON.stringify(failedRoll.data));
  cards=(await http(`/combat/${combat.id}/resolution-requests`,undefined,master.token)).data.requests;const declineCard=cards.find((c:any)=>c.reference.pendingId===failedEffect.id).inspirationDecision;
  const declinedSave=await http(`/combat/effect-saves/${failedEffect.id}/inspiration`,{useInspiration:false,expectedVersion:declineCard.characterVersion,expectedTestVersion:declineCard.version,expectedCombatVersion:declineCard.combatVersion,operationId:randomUUID()},master.token);assert.equal(declinedSave.status,200,JSON.stringify(declinedSave.data));
  check('recusa em efeito NPC preserva o dado',(await prisma.effectInstance.findUniqueOrThrow({where:{id:conserved.id}})).status==='active');
  check('falha após decisão aplica o efeito canônico ao NPC',!!await prisma.effectInstance.findFirst({where:{targetEntityKind:'combatant',targetEntityId:a.id,definitionId:'spell.hold-person',status:'active'}}));

  // Inspiração de Combate defensiva também protege o NPC de ataque mágico.
  await prisma.effectInstance.deleteMany({where:{targetEntityId:a.id}});await prisma.combatant.update({where:{id:a.id},data:{mechanicalState:{},turnEconomy:{actionsGranted:1,movementBudget:9}}});
  await rearm();gifted=await grant(a.id,master.token,true,{confirmation:{withinRange:true,canHear:true}});assert.equal(gifted.status,200,JSON.stringify(gifted.data));
  const magicEffect=gifted.data.effect,magicHp=(await npc(a.id)).hpCurrent;
  const magic=await prisma.$transaction(async db=>{const cast=await db.spellCast.create({data:{spellId:'fire-bolt',casterEntityKind:'character',casterEntityId:bard.c.id,casterLabel:bard.c.name,targets:[{kind:'combatant',id:a.id}],combatId:combat.id,turnSequence:(await db.combat.findUniqueOrThrow({where:{id:combat.id}})).turnSequence,castingTimeKind:'action',spellAttackBonus:6,spellLevel:0,castAtLevel:0,operationId:randomUUID(),fingerprint:randomUUID(),committedAt:new Date()}});casts.push(cast.id);return resolveAttackDamageSpell(db,cast,{caster:await loadEntity({kind:'character',id:bard.c.id},db),assignments:[await loadEntity({kind:'combatant',id:a.id},db)]},FIRE_BOLT_DEFINITION,{roll:sides=>sides===20?10:1});});
  cards=(await http(`/combat/${combat.id}/resolution-requests`,undefined,master.token)).data.requests;const magicCard=cards.find((c:any)=>c.combatInspiration)?.combatInspiration;
  check('magia aguarda defesa do NPC antes do veredito',magic.snapshot.attacks.length===0&&magicCard?.kind==='armor'&&magicCard.canDecide&&(await npc(a.id)).hpCurrent===magicHp);
  check('defesa mágica do NPC não é oferecida ao jogador',!(await http(`/combat/${combat.id}/resolution-requests`,undefined,bard.token)).data.requests.some((c:any)=>c.combatInspiration));
  const magicBody={action:'use',expectedCombatVersion:await cv(),expectedVersion:magicCard.characterVersion,operationId:randomUUID()},magicPath=`/combat/valor-inspiration/${combat.id}/${magic.cast.id}`;
  check('jogador não gasta defesa mágica pelo NPC',(await http(magicPath,magicBody,bard.token)).status===403);
  const defended=await http(magicPath,magicBody,master.token);assert.equal(defended.status,200,JSON.stringify(defended.data));const finalMagic=await prisma.spellCast.findUniqueOrThrow({where:{id:magic.cast.id}}),magicSnapshot=finalMagic.resolutionSnapshot as any;
  check('CA do NPC impede magia e preserva d20',finalMagic.status==='resolved'&&!magicSnapshot.attacks[0].attack.hit&&magicSnapshot.attacks[0].attack.naturalRoll===10&&(await npc(a.id)).hpCurrent===magicHp);
  check('magia consome dado e Reação uma única vez',(await prisma.effectInstance.findUniqueOrThrow({where:{id:magicEffect.id}})).status==='ended'&&!economyOf((await npc(a.id)).turnEconomy).reactionAvailable);
  check('retry da defesa mágica não repete gasto',(await http(magicPath,magicBody,master.token)).data.replayed);
  console.log(checks + " verificações de Inspiração em NPCs aprovadas.");
} finally {
  await prisma.spellCast.deleteMany({where:{id:{in:casts}}});
  await prisma.pendingEffectSave.deleteMany({where:{targetEntityId:{in:units}}});
  await prisma.effectInstance.deleteMany({
    where: {
      OR: [
        { sourceEntityId: { in: chars } },
        { targetEntityId: { in: [...chars, ...units, ...creatures] } },
      ],
    },
  });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.creature.deleteMany({ where: { id: { in: creatures } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  assert.equal(await prisma.effectInstance.count(), 0);
  await prisma.$disconnect();
}

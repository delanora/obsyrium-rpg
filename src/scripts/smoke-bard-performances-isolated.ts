/** Canção, Contra-encanto e Inspiração na exploração: cluster próprio e fixtures exclusivas. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import {
  countercharmSaveAdvantage,
  bardTurnEnd,
} from "../modules/characters/bard-performance.service.js";
import { completeCollectiveShortRest } from "../modules/rest/collective-completion.js";
import { toCharacterDto } from "../modules/characters/characters.dto.js";
const u = new URL(process.env.DATABASE_URL!);
assert.equal(u.port, "55439");
assert.equal(u.searchParams.get("schema"), "smoke_cure_wounds");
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
  sessions: string[] = [],
  creatures: string[] = [];
let checks = 0;
const check = (s: string, b: unknown) => {
  assert.ok(b, s);
  checks++;
};
try {
  const make = async (role: "MASTER" | "PLAYER", isBard = false) => {
    const user = await prisma.user.create({
      data: {
        username: "bardo_performance_" + randomUUID(),
        displayName: "Fixture de apresentação",
        passwordHash: "fixture",
        role,
      },
    });
    users.push(user.id);
    const c = await prisma.character.create({
      data: {
        userId: user.id,
        name: isBard ? "Bardo Fixture" : "Ouvinte Fixture",
        creationFinalized: true,
        hpCurrent: 10,
        hpMax: 100,
        charisma: 16,
        classes: [
          { classKey: isBard ? "bard" : "fighter", level: isBard ? 9 : 3 },
        ],
        classState: { active: [], used: {}, choices: {} },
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
  const bard = await make("PLAYER", true),
    target = await make("PLAYER"),
    master = await make("MASTER");
  const row = (id = bard.c.id) =>
    prisma.character.findUniqueOrThrow({ where: { id } });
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
  const feature = async (
    action: string,
    extra: Record<string, unknown> = {},
    asMaster = false,
  ) =>
    http(
      "/characters/" + (asMaster ? bard.c.id : "me") + "/features/bard",
      {
        action,
        expectedVersion: (await row()).version,
        operationId: randomUUID(),
        ...extra,
      },
      asMaster ? master.token : bard.token,
    );
  const rest = async (id: string) => {
    const s = await prisma.shortRestSession.create({
      data: { characterId: id, status: "ACTIVE" },
    });
    sessions.push(s.id);
    return s;
  };
  const finish = async (
    id: string,
    token: string,
    operationId = randomUUID(),
  ) =>
    http(
      "/characters/me/rest/short/complete",
      {
        sessionId: id,
        expectedVersion: (
          await row(token === bard.token ? bard.c.id : target.c.id)
        ).version,
        operationId,
      },
      token,
    );
  const spend = async (id: string, token = target.token, die = 10) =>
    http(
      "/characters/me/rest/short/hit-die",
      {
        sessionId: id,
        die,
        expectedVersion: (
          await row(token === bard.token ? bard.c.id : target.c.id)
        ).version,
        operationId: randomUUID(),
      },
      token,
    );
  const bs = await rest(bard.c.id),
    ts = await rest(target.c.id);
  check(
    "Confirmar antes de apresentação é recusado",
    (
      await feature(
        "song-listener",
        {
          listenerCharacterId: target.c.id,
          listenerVersion: (await row(target.c.id)).version,
          sessionId: ts.id,
          applies: true,
        },
        true,
      )
    ).status === 409,
  );
  const declaration = {
    action: "song-declare",
    sessionId: bs.id,
    expectedVersion: (await row()).version,
    operationId: randomUUID(),
  };
  check(
    "O próprio Bardo indica apresentação",
    (await http("/characters/me/features/bard", declaration)).status === 200,
  );
  const dv = (await row()).version;
  check(
    "Replay da declaração não regrava a ficha",
    (await http("/characters/me/features/bard", declaration)).data.replayed ===
      true && (await row()).version === dv,
  );
  check(
    "Jogador não confirma audiência por conta própria",
    (
      await feature("song-listener", {
        listenerCharacterId: target.c.id,
        listenerVersion: (await row(target.c.id)).version,
        sessionId: ts.id,
        applies: true,
      })
    ).status === 403,
  );
  check(
    "Gasto real de Dado de Vida usa o endpoint existente",
    (await spend(ts.id)).status === 200,
  );
  const before = (await row(target.c.id)).hpCurrent;
  const pending = await finish(ts.id, target.token);
  check(
    "Conclusão aguarda confirmação dos ouvintes",
    pending.status === 409 && pending.data.error === "SONG_LISTENERS_PENDING",
  );
  check(
    "Recusa não muda HP nem fecha a sessão",
    (await row(target.c.id)).hpCurrent === before &&
      (
        await prisma.shortRestSession.findUniqueOrThrow({
          where: { id: ts.id },
        })
      ).status === "ACTIVE",
  );
  const hearing = await feature(
    "song-listener",
    {
      listenerCharacterId: target.c.id,
      listenerVersion: (await row(target.c.id)).version,
      sessionId: ts.id,
      applies: true,
    },
    true,
  );
  assert.equal(hearing.status, 200, JSON.stringify(hearing.data));
  check("Mestre confirma o ouvinte", true);
  check(
    "O Bardo pode concluir sua própria sessão sem gastar HD",
    (await finish(bs.id, bard.token)).status === 200,
  );
  const finishKey = randomUUID(),
    completed = await finish(ts.id, target.token, finishKey);
  assert.equal(completed.status, 200, JSON.stringify(completed.data));
  check(
    "Canção no individual usa d8 do Bardo 9",
    completed.data.songOfRest.die === 8 &&
      completed.data.songOfRest.value >= 1 &&
      completed.data.songOfRest.value <= 8,
  );
  check(
    "Cura é aplicada na mesma conclusão",
    (await row(target.c.id)).hpCurrent ===
      before + completed.data.songOfRest.value,
  );
  const hpDone = (await row(target.c.id)).hpCurrent;
  check(
    "Replay da conclusão não cura de novo",
    (await finish(ts.id, target.token, finishKey)).data.replayed === true &&
      (await row(target.c.id)).hpCurrent === hpDone,
  );
  const noDice = await rest(target.c.id);
  const noDiceDone = await finish(noDice.id, target.token);
  check(
    "Sem HD não recebe cura extra",
    noDiceDone.status === 200 && noDiceDone.data.songOfRest === null,
  );
  await prisma.character.update({where:{id:target.c.id},data:{hpCurrent:500}});
  const aboveCapRest=await rest(target.c.id);
  const aboveCapDone=await finish(aboveCapRest.id,target.token);
  check('Concluir sem Canção não reduz PV acima do máximo',aboveCapDone.status===200&&(await row(target.c.id)).hpCurrent===500);
  await prisma.character.update({where:{id:target.c.id},data:{hpCurrent:10}});
  const bs2 = await rest(bard.c.id),
    deafRest = await rest(target.c.id);
  await feature("song-declare", { sessionId: bs2.id });
  await prisma.character.update({
    where: { id: target.c.id },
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
    "Surdez conhecida não pode ser sobreposta pela confirmação",
    (
      await feature(
        "song-listener",
        {
          listenerCharacterId: target.c.id,
          listenerVersion: (await row(target.c.id)).version,
          sessionId: deafRest.id,
          applies: true,
        },
        true,
      )
    ).status === 409,
  );
  check(
    "Mestre pode confirmar ausência de benefício",
    (
      await feature(
        "song-listener",
        {
          listenerCharacterId: target.c.id,
          listenerVersion: (await row(target.c.id)).version,
          sessionId: deafRest.id,
          applies: false,
        },
        true,
      )
    ).status === 200,
  );
  check(
    "Pode gastar HD sem ouvir a Canção",
    (await spend(deafRest.id)).status === 200,
  );
  check(
    "Negativa explícita permite finalizar sem bônus",
    (await finish(deafRest.id, target.token)).data.songOfRest === null,
  );
  await prisma.shortRestSession.update({
    where: { id: bs2.id },
    data: { status: "CANCELLED" },
  });
  await prisma.character.update({
    where: { id: target.c.id },
    data: { mechanicalState: {} },
  });
  // Mesmo executor de Inspiração, com confirmação administrativa na exploração.
  const grant = async (extra: any = {}, token = master.token) =>
    http(
      "/characters/" + bard.c.id + "/features/bardic-inspiration/grant",
      {
        targetCharacterId: target.c.id,
        combatId: null,
        expectedCombatVersion: null,
        expectedVersion: (await row()).version,
        expectedTargetVersion: (await row(target.c.id)).version,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  const grantBefore = (await row()).classState;
  check(
    "Sem confirmação do Mestre, concessão na exploração é recusada",
    (await grant()).status === 409,
  );
  check(
    "Recusa não consome uso",
    JSON.stringify((await row()).classState) === JSON.stringify(grantBefore),
  );
  check(
    "Jogador não assume controle do Bardo pelo endpoint administrativo",
    (
      await grant(
        { confirmation: { withinRange: true, canHear: true } },
        target.token,
      )
    ).status === 403,
  );
  const grantBody = {
    targetCharacterId: target.c.id,
    combatId: null,
    expectedCombatVersion: null,
    expectedVersion: (await row()).version,
    expectedTargetVersion: (await row(target.c.id)).version,
    operationId: randomUUID(),
    confirmation: { withinRange: true, canHear: true },
  };
  const granted = await http(
    "/characters/" + bard.c.id + "/features/bardic-inspiration/grant",
    grantBody,
    master.token,
  );
  assert.equal(granted.status, 200, JSON.stringify(granted.data));
  check(
    "Exploração consome um uso e cria o mesmo Effect de Inspiração",
    granted.data.remaining === 2 &&
      granted.data.effect.definitionId === "feature.bardic-inspiration.d8",
  );
  const inspired = await prisma.effectInstance.findFirstOrThrow({
    where: {
      targetEntityId: target.c.id,
      definitionId: "feature.bardic-inspiration.d8",
      status: "active",
    },
  });
  check(
    "Duração narrativa usa controle manual",
    (inspired.durationSnapshot as any).tracking === "manual",
  );
  check(
    "Retry não consome outra Inspiração",
    (
      await http(
        "/characters/" + bard.c.id + "/features/bardic-inspiration/grant",
        grantBody,
        master.token,
      )
    ).data.replayed === true,
  );
  check(
    "Não acumula dois dados na mesma criatura",
    (await grant({ confirmation: { withinRange: true, canHear: true } }))
      .status === 409,
  );
  await prisma.effectInstance.update({
    where: { id: inspired.id },
    data: { status: "ended" },
  });
  // Contra-encanto não encerra nem exige a concentração existente.
  const concentration = {
    id: randomUUID(),
    label: "Concentração Fixture",
    sourceType: "manual",
    visibility: "public",
    startedAt: new Date().toISOString(),
    startedBy: bard.user.id,
  };
  await prisma.character.update({
    where: { id: bard.c.id },
    data: { mechanicalState: { concentration } },
  });
  check(
    "Contra-encanto pode começar na exploração",
    (await feature("counter-start")).status === 200,
  );
  let source = await row(),
    counter = (source.mechanicalState as any).bard.countercharm;
  check(
    "Concentração anterior permanece",
    (source.mechanicalState as any).concentration.id === concentration.id,
  );
  const benefit = () =>
    prisma.$transaction((db) =>
      countercharmSaveAdvantage(
        db,
        { kind: "character", id: target.c.id },
        "feature.barbarian.intimidating-presence",
      ),
    );
  await assert.rejects(
    benefit(),
    (e: any) => e.code === "COUNTERCHARM_UNKNOWN",
  );
  checks++;
  check(
    "Contra-encanto não dá vantagem a qualquer efeito",
    !(await prisma.$transaction((db) =>
      countercharmSaveAdvantage(
        db,
        { kind: "character", id: target.c.id },
        "spell.hold-person",
      ),
    )),
  );
  check(
    "O Bardo ouve sua própria apresentação",
    await prisma.$transaction((db) =>
      countercharmSaveAdvantage(
        db,
        { kind: "character", id: bard.c.id },
        "feature.barbarian.intimidating-presence",
      ),
    ),
  );
  check(
    "Mestre confirma aliado, alcance e audição",
    (
      await feature(
        "counter-listener",
        { target: { kind: "character", id: target.c.id }, applies: true },
        true,
      )
    ).status === 200,
  );
  check("A confirmação aplica vantagem ao save contra medo", await benefit());
  check(
    "DTO público não expõe evidências de audiência",
    toCharacterDto(await row()).mechanicalState.bard?.counterListeners
      .length === 0,
  );
  check(
    "Contra-encanto pode terminar voluntariamente sem custo",
    (await feature("counter-end")).status === 200,
  );
  check(
    "Encerramento usa lifecycle canônico",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: counter.effectId },
      })
    ).status === "ended",
  );
  // Custos, assinatura espacial e duração no combate real.
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      round: 1,
      turnSequence: 1,
      currentIndex: 0,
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
            characterId: bard.c.id,
            ownerUserId: bard.user.id,
            name: "Bardo Fixture",
            initiative: 20,
            dexterityMod: 0,
            sideKey: "players",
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
            characterId: target.c.id,
            ownerUserId: target.user.id,
            name: "Ouvinte Fixture",
            initiative: 10,
            dexterityMod: 0,
            sideKey: "players",
            spatialPosition: { xFeet: 5, yFeet: 0 },
            elevationFeet: 0,
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const src = combat.combatants.find((c) => c.characterId === bard.c.id)!,
    dst = combat.combatants.find((c) => c.characterId === target.c.id)!;
  check(
    "Ativação em combate gasta a Ação",
    (await feature("counter-start")).status === 200 &&
      (
        (await prisma.combatant.findUniqueOrThrow({ where: { id: src.id } }))
          .turnEconomy as any
      ).actionsUsed === 1,
  );
  check(
    "Segunda ativação não consegue gastar uma Ação inexistente",
    (await feature("counter-start")).status === 409,
  );
  check(
    "Confirmação do ouvinte no grid",
    (
      await feature(
        "counter-listener",
        { target: { kind: "character", id: target.c.id }, applies: true },
        true,
      )
    ).status === 200,
  );
  check("Benefício conhecido pelo servidor", await benefit());
  const area = await prisma.creatureAreaUse.create({
    data: {
      combatId: combat.id,
      casterEntityKind: "combatant",
      casterEntityId: src.id,
      casterLabel: "Origem oculta",
      abilityId: "fixture-area",
      label: "Área de teste",
      definition: { conditions: ["charmed"] },
      placement: {},
      targets: [],
      visibility: "private",
    },
  });
  const benefitArea = () => prisma.$transaction((db) =>
    countercharmSaveAdvantage(db, { kind: "character", id: target.c.id },
      "creature-ability.fixture-area", area.id),
  );
  check("Área com encanto explícito recebe Contra-encanto", await benefitArea());
  await prisma.creatureAreaUse.update({
    where: { id: area.id },
    data: { definition: { conditions: ["frightened"] } },
  });
  check("Área com medo explícito recebe Contra-encanto", await benefitArea());
  await prisma.creatureAreaUse.update({
    where: { id: area.id },
    data: { definition: { conditions: ["poisoned"], description: "causa medo" } },
  });
  check("Área sem encanto ou medo explícito não recebe vantagem", !(await benefitArea()));
  const fear = await prisma.pendingEffectSave.create({
    data: {
      definitionId: "feature.barbarian.intimidating-presence",
      casterEntityKind: "character",
      casterEntityId: bard.c.id,
      targetEntityKind: "character",
      targetEntityId: target.c.id,
      ability: "wisdom",
      dc: 10,
      operationId: randomUUID(),
      fingerprint: "fixture-countercharm",
      createdBy: master.user.id,
    },
  });
  const fearRoll = await http(
    "/dice/roll",
    {
      pendingEffectSaveId: fear.id,
      clientId: randomUUID(),
      dice: [{ sides: 20 }],
      kind: "save",
    },
    target.token,
  );
  assert.equal(fearRoll.status, 201, JSON.stringify(fearRoll.data));
  check(
    "Salvaguarda real passa pela vantagem de Contra-encanto",
    fearRoll.data.roll.advantage === true &&
      fearRoll.data.roll.dice.length === 2,
  );
  check(
    "Detalhamento explica a fonte da vantagem",
    fearRoll.data.roll.modifierView.cards.some(
      (c: any) => c.label === "Contra-encanto" && c.applied,
    ),
  );

  await prisma.combatant.update({
    where: { id: dst.id },
    data: { spatialPosition: { xFeet: 10, yFeet: 0 } },
  });
  await assert.rejects(
    benefit(),
    (e: any) => e.code === "COUNTERCHARM_UNKNOWN",
  );
  checks++;
  await prisma.combatant.update({
    where: { id: dst.id },
    data: { spatialPosition: { xFeet: 60, yFeet: 0 } },
  });
  check("Distância fora de alcance não oferece benefício", !(await benefit()));
  check(
    "Mestre não pode sobrepor distância comprovada",
    (
      await feature(
        "counter-listener",
        { target: { kind: "character", id: target.c.id }, applies: true },
        true,
      )
    ).status === 409,
  );
  source = await row();
  counter = (source.mechanicalState as any).bard.countercharm;
  check(
    "Primeiro fim de turno mantém apresentação",
    await prisma.$transaction((db) => bardTurnEnd(db, bard.c.id, combat.id)),
  );
  check(
    "Fronteira repetida não conta duas vezes",
    !(await prisma.$transaction((db) => bardTurnEnd(db, bard.c.id, combat.id))),
  );
  check(
    "Efeito ainda ativo após primeiro fim",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: counter.effectId },
      })
    ).status === "active",
  );
  await prisma.combat.update({
    where: { id: combat.id },
    data: { turnSequence: 3 },
  });
  await prisma.$transaction((db) => bardTurnEnd(db, bard.c.id, combat.id));
  check(
    "Fim do próximo turno encerra o efeito",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: counter.effectId },
      })
    ).status === "ended",
  );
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
  await feature("counter-start");
  counter = (await row()).mechanicalState as any;
  check(
    "Silêncio confirmado encerra a apresentação",
    (await feature("sound-block", { applies: true }, true)).status === 200 &&
      (
        await prisma.effectInstance.findUniqueOrThrow({
          where: { id: counter.bard.countercharm.effectId },
        })
      ).status === "ended",
  );
  check(
    "Silêncio impede reinício",
    (await feature("counter-start")).status === 409,
  );
  await feature("sound-block", { applies: false }, true);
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
  await feature("counter-start");
  counter = (await row()).mechanicalState as any;
  const stunned = await http(
    "/mechanical/mutate",
    {
      entity: { kind: "character", id: bard.c.id },
      expectedVersion: (await row()).version,
      operationId: randomUUID(),
      action: "apply",
      condition: "stunned",
      expectedCombatVersion: (
        await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } })
      ).version,
    },
    master.token,
  );
  assert.equal(stunned.status, 200, JSON.stringify(stunned.data));
  check(
    "Incapacidade encerra Contra-encanto pelo lifecycle",
    (
      await prisma.effectInstance.findUniqueOrThrow({
        where: { id: counter.bard.countercharm.effectId },
      })
    ).status === "ended",
  );

  // Descanso coletivo usa as mesmas aprovações, sem presumir que todos ouviram.
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.character.update({
    where: { id: bard.c.id },
    data: { mechanicalState: {}, hpCurrent: 10 },
  });
  await prisma.character.update({
    where: { id: target.c.id },
    data: { mechanicalState: {}, hpCurrent: 10 },
  });
  await prisma.shortRestSession.updateMany({
    where: { id: { in: sessions }, status: "ACTIVE" },
    data: { status: "CANCELLED" },
  });
  const request = await prisma.shortRestRequest.create({
    data: {
      requestedByUserId: bard.user.id,
      status: "APPROVED",
      participants: {
        create: [
          {
            userId: bard.user.id,
            characterId: bard.c.id,
            response: "ACCEPTED",
          },
          {
            userId: target.user.id,
            characterId: target.c.id,
            response: "ACCEPTED",
          },
        ],
      },
    },
  });
  const cs = await rest(bard.c.id),
    ct = await rest(target.c.id);
  await prisma.shortRestSession.updateMany({
    where: { id: { in: [cs.id, ct.id] } },
    data: { shortRestRequestId: request.id },
  });
  await feature("song-declare", { sessionId: cs.id });
  await prisma.characterOperation.create({
    data: {
      characterId: target.c.id,
      operationId: randomUUID(),
      type: "SHORT_REST_HIT_DIE",
      requestFingerprint: "fixture",
      result: {},
      shortRestSessionId: ct.id,
    },
  });
  await assert.rejects(
    prisma.$transaction((db) => completeCollectiveShortRest(db, request.id)),
    (e: any) => e.code === "SONG_LISTENERS_PENDING",
  );
  check(
    "Coletivo também aguarda decisão sem fechar sessões",
    (await prisma.shortRestSession.findUniqueOrThrow({ where: { id: ct.id } }))
      .status === "ACTIVE",
  );
  await feature(
    "song-listener",
    {
      listenerCharacterId: target.c.id,
      listenerVersion: (await row(target.c.id)).version,
      sessionId: ct.id,
      applies: true,
    },
    true,
  );
  const result = await prisma.$transaction((db) =>
    completeCollectiveShortRest(db, request.id),
  );
  check(
    "Coletivo cura somente ouvinte que gastou HD",
    result.completion.songOfRest.rolls.length === 1 &&
      result.completion.songOfRest.rolls[0].characterId === target.c.id,
  );
  check(
    "Coletivo deriva o dado do Bardo confirmado",
    result.completion.songOfRest.die === 8,
  );
  const afterCollective = (await row(target.c.id)).hpCurrent;
  await assert.rejects(
    prisma.$transaction((db) => completeCollectiveShortRest(db, request.id)),
  );
  check(
    "Coletivo não repete cura após conclusão",
    (await row(target.c.id)).hpCurrent === afterCollective,
  );
  console.log(
    checks +
      " verificações de apresentações e Inspiração na exploração aprovadas.",
  );
} finally {
  await prisma.pendingEffectSave.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.effectInstance.deleteMany({
    where: {
      OR: [
        { targetEntityId: { in: chars } },
        { sourceEntityId: { in: chars } },
      ],
    },
  });
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.shortRestSession.deleteMany({ where: { id: { in: sessions } } });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

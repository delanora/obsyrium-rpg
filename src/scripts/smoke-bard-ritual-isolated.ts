/** Rituais: cluster próprio e servidor descartável, sem dados da campanha. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getSpell } from "../modules/shared/spells/index.js";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import { seedSpellRepertoire } from "./spell-slot-fixtures.js";
import { bardStateOf } from "../modules/shared/bard-state.js";
import { mechanicalStateOf } from "../modules/shared/conditions.js";
import { bardRitualTurnEnd } from "../modules/characters/bard-ritual.js";
import { economyOf } from "../modules/shared/action-economy.js";
const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, "55439");
assert.equal(url.searchParams.get("schema"), "smoke_cure_wounds");
const sent: any[] = await prisma.$queryRawUnsafe(
  "SELECT current_setting('data_directory') AS d",
);
assert.equal(sent[0].d, "/tmp/obsyrium-cura-pg");
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
const users: string[] = [],
  chars: string[] = [],
  combats: string[] = [];
let checks = 0;
const check = (s: string, b: unknown) => {
  assert.ok(b, s);
  checks++;
};
try {
  const make = async (role: "PLAYER" | "MASTER") => {
    const u = await prisma.user.create({
      data: {
        username: "bard_ritual_" + randomUUID(),
        displayName: "Ritual Fixture",
        passwordHash: "fixture",
        role,
      },
    });
    users.push(u.id);
    const c = await prisma.character.create({
      data: {
        userId: u.id,
        name: "Ritual Fixture",
        creationFinalized: true,
        classes: [{ classKey: "bard", level: 3, subclass: "lore" }],
        charisma: 16,
        hpCurrent: 30,
        hpMax: 30,
      },
    });
    chars.push(c.id);
    await seedSpellRepertoire({
      characterId: c.id,
      classKey: "bard",
      spellIds: ["speak-with-animals", "identify", "healing-word"],
    });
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
  const bard = await make("PLAYER"),
    master = await make("MASTER"),
    stranger = await make("PLAYER");
  const char = () =>
    prisma.character.findUniqueOrThrow({ where: { id: bard.c.id } });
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
  const act = async (
    action: string,
    extra = {},
    token = bard.token,
    target = false,
  ) =>
    http(
      `/characters/${target ? bard.c.id : "me"}/features/bard/ritual`,
      {
        action,
        expectedVersion: (await char()).version,
        expectedCombatVersion: null,
        operationId: randomUUID(),
        ...extra,
      },
      token,
    );
  let opts = await http("/characters/me/features/bard/options");
  check(
    "oferece somente rituais conhecidos",
    opts.data.ritual.known.length === 2 &&
      !opts.data.ritual.known.some((r: any) => r.id === "healing-word"),
  );
  check(
    "magia não ritual recusada",
    (await act("start", { spellId: "healing-word" })).status === 409,
  );
  check(
    "ritual não conhecido recusado",
    (await act("start", { spellId: "detect-magic" })).status === 409,
  );
  check(
    "material específico ausente bloqueia identificar",
    (await act("start", { spellId: "identify" })).status === 409,
  );
  const before = await char(),
    startBody = {
      action: "start",
      spellId: "speak-with-animals",
      expectedVersion: before.version,
      expectedCombatVersion: null,
      operationId: randomUUID(),
    };
  let r = await http("/characters/me/features/bard/ritual", startBody);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let state = mechanicalStateOf((await char()).mechanicalState);
  check(
    "anúncio inicia Concentração canônica",
    bardStateOf(state.bard).ritual?.status === "casting" &&
      state.concentration?.sourceId?.startsWith("bard:ritual:"),
  );
  check(
    "retry do anúncio não repete escrita",
    (await http("/characters/me/features/bard/ritual", startBody)).data
      .replayed && (await char()).version === before.version + 1,
  );
  check(
    "jogador não conclui pelo Mestre",
    (await act("complete", { elapsedConfirmed: true })).status === 403,
  );
  check(
    "Mestre precisa confirmar tempo",
    (await act("complete", { elapsedConfirmed: false }, master.token, true))
      .status === 409,
  );
  check(
    "outro jogador não administra",
    (await act("end", {}, stranger.token, true)).status === 403,
  );
  const completeBody = {
    action: "complete",
    elapsedConfirmed: true,
    expectedVersion: (await char()).version,
    expectedCombatVersion: null,
    operationId: randomUUID(),
  };
  r = await http(
    `/characters/${bard.c.id}/features/bard/ritual`,
    completeBody,
    master.token,
  );
  assert.equal(r.status, 200, JSON.stringify(r.data));
  state = mechanicalStateOf((await char()).mechanicalState);
  check(
    "conclusão assistida sem concentração desnecessária",
    r.data.assisted &&
      bardStateOf(state.bard).ritual?.status === "active" &&
      !state.concentration,
  );
  check(
    "nenhum espaço gasto",
    JSON.stringify((await char()).spells) === JSON.stringify(before.spells),
  );
  check(
    "retry da conclusão idempotente",
    (
      await http(
        `/characters/${bard.c.id}/features/bard/ritual`,
        completeBody,
        master.token,
      )
    ).data.replayed,
  );
  await act("end");
  await act("start", { spellId: "speak-with-animals" });
  await prisma.character.update({
    where: { id: bard.c.id },
    data: {
      mechanicalState: {
        bard: {
          ritual: bardStateOf(
            mechanicalStateOf((await char()).mechanicalState).bard,
          ).ritual,
        },
      },
      version: { increment: 1 },
    },
  });
  check(
    "perda da Concentração impede concluir",
    (await act("complete", { elapsedConfirmed: true }, master.token, true))
      .status === 409,
  );
  await act("end");

  await seedSpellRepertoire({
    characterId: bard.c.id,
    classKey: "bard",
    spellIds: ["speak-with-animals", "identify", "illusory-script"],
  });
  const gear = {
    id: "ink-fixture",
    name: "Tinta de chumbo Fixture",
    description: "",
    quantity: 2,
    weight: 0,
    slot: null,
    backpackX: null,
    backpackY: null,
    imageUrl: "",
    itemId: "",
    category: "Item Geral",
    rarity: null,
    requiresAttunement: false,
    attuned: false,
    details: {
      spellComponentKeys: ["illusory-script-lead-ink"],
      componentValueGp: 10,
    },
    campSupply: { enabled: false, value: 0 },
  };
  await prisma.character.update({
    where: { id: bard.c.id },
    data: { inventory: [gear], version: { increment: 1 } },
  });
  r = await act("start", { spellId: "illusory-script" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  check(
    "anúncio não consome material antecipadamente",
    ((await char()).inventory as any[])[0].quantity === 2,
  );
  const inkBody = {
    action: "complete",
    elapsedConfirmed: true,
    expectedVersion: (await char()).version,
    expectedCombatVersion: null,
    operationId: randomUUID(),
  };
  r = await http(
    `/characters/${bard.c.id}/features/bard/ritual`,
    inkBody,
    master.token,
  );
  assert.equal(r.status, 200, JSON.stringify(r.data));
  check(
    "conclusão consome uma unidade de material",
    ((await char()).inventory as any[])[0].quantity === 1,
  );
  await http(
    `/characters/${bard.c.id}/features/bard/ritual`,
    inkBody,
    master.token,
  );
  check(
    "retry não consome material novamente",
    ((await char()).inventory as any[])[0].quantity === 1,
  );
  await act("end");
  check(
    "metadados de rituais caros são estruturados",
    getSpell("identify")!.material!.costGp === 100 &&
      !getSpell("identify")!.material!.consumed &&
      getSpell("magic-mouth")!.material!.consumed === true &&
      getSpell("forbiddance")!.castingTimeKind === "minute" &&
      !getSpell("forbiddance")!.material!.consumed,
  );
  const combat = await prisma.combat.create({
    data: {
      status: "ACTIVE",
      currentIndex: 0,
      round: 1,
      turnSequence: 1,
      combatants: {
        create: [
          {
            kind: "CHARACTER",
            characterId: bard.c.id,
            ownerUserId: bard.u.id,
            name: "Ritual Fixture",
            initiative: 20,
            dexterityMod: 0,
            turnEconomy: { actionsGranted: 1, movementBudget: 9 },
          },
        ],
      },
    },
    include: { combatants: true },
  });
  combats.push(combat.id);
  const unit = combat.combatants[0];
  const cv = async () =>
    (await prisma.combat.findUniqueOrThrow({ where: { id: combat.id } }))
      .version;
  r = await act("start", {
    spellId: "speak-with-animals",
    expectedCombatVersion: await cv(),
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  check(
    "combate dedica Ação e primeiro turno",
    economyOf(
      (await prisma.combatant.findUniqueOrThrow({ where: { id: unit.id } }))
        .turnEconomy,
    ).actionsUsed === 1 &&
      bardStateOf(mechanicalStateOf((await char()).mechanicalState).bard).ritual
        ?.steps === 1,
  );
  check(
    "mesmo turno não conta duas Ações",
    (await act("continue", { expectedCombatVersion: await cv() })).status ===
      409,
  );
  check(
    "Mestre não pode pular cem turnos",
    (
      await act(
        "complete",
        { expectedCombatVersion: await cv(), elapsedConfirmed: true },
        master.token,
        true,
      )
    ).status === 409,
  );
  check(
    "fim do turno registrado preserva ritual",
    !(await prisma.$transaction((db) =>
      bardRitualTurnEnd(db, bard.c.id, combat.id),
    )),
  );
  await prisma.combat.update({
    where: { id: combat.id },
    data: { turnSequence: 2 },
  });
  await prisma.combatant.update({
    where: { id: unit.id },
    data: { turnEconomy: { actionsGranted: 1, movementBudget: 9 } },
  });
  r = await act("continue", { expectedCombatVersion: await cv() });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  check(
    "novo turno registra Ação uma vez",
    bardStateOf(mechanicalStateOf((await char()).mechanicalState).bard).ritual
      ?.steps === 2,
  );
  await prisma.combat.update({
    where: { id: combat.id },
    data: { turnSequence: 3 },
  });
  check(
    "turno sem conjurar interrompe",
    await prisma.$transaction((db) =>
      bardRitualTurnEnd(db, bard.c.id, combat.id),
    ),
  );
  check(
    "interrupção limpa Concentração e ritual",
    !mechanicalStateOf((await char()).mechanicalState).concentration &&
      !bardStateOf(mechanicalStateOf((await char()).mechanicalState).bard)
        .ritual,
  );
  await prisma.combat.update({ where: { id: combat.id }, data: { status: "ENDED" } });
  const doBruxo = "/characters/me/features/warlock/ritual";
  const doMestre = `/characters/${bard.c.id}/features/warlock/ritual`;
  assert.equal((await http(doBruxo)).status, 404);
  const original = await prisma.character.update({ where: { id: bard.c.id }, data: {
    classes: [{ classKey: "warlock", level: 3, subclass: "fiend" }],
    classState: { choices: { "pact-boon": ["chain"] } },
    inventory: [{ ...gear, id: "componentes-familiar", name: "Componentes de Encontrar Familiar",
      details: { spellComponentKeys: ["find-familiar-materials"], componentValueGp: 10 } }],
    version: { increment: 1 },
  } });
  assert.equal((await http(doMestre, undefined, stranger.token)).status, 403);
  const sinal = await http(doBruxo);
  check("Corrente apresenta quatro formas especiais e exige o tempo canônico", sinal.status === 200 &&
    ["imp", "pseudodragon", "quasit", "sprite"].every(key => sinal.data.formas.some((forma: { key: string }) => forma.key === key)));
  const inicio = {
    action: "start", spellId: "find-familiar", formaFamiliar: "pseudodragon", naturezaFamiliar: "fey",
    expectedVersion: original.version, expectedCombatVersion: null, operationId: randomUUID(),
  };
  r = await http(doBruxo, inicio);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const retomada = await http(doBruxo);
  check("recarga conserva forma e duração de 70 minutos", retomada.data.ritual.current?.formaFamiliar === "pseudodragon" &&
    retomada.data.ritual.current.requiredTurns === 700);
  assert.equal((await act("end")).status, 409);
  const concluir = { action: "complete", elapsedConfirmed: true, expectedVersion: (await char()).version,
    expectedCombatVersion: null, operationId: randomUUID() };
  assert.equal((await http(doBruxo, concluir)).status, 403);
  assert.equal((await http(doMestre, concluir, master.token)).data.error, "FAMILIAR_LOCATION_REQUIRED");
  const confirmado = { ...concluir, localFamiliarConfirmado: true };
  r = await http(doMestre, confirmado, master.token);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const registroFamiliar = await char();
  const familiar = mechanicalStateOf(registroFamiliar.mechanicalState).familiarDoBruxo;
  check("a conclusão registra o familiar, gasta material e preserva os espaços", familiar?.forma === "pseudodragon" && familiar.natureza === "fey" &&
    ((registroFamiliar.inventory as { quantity: number }[])[0]?.quantity === 1) &&
    JSON.stringify(registroFamiliar.spells) === JSON.stringify(original.spells));
  const repetida = await http(doMestre, confirmado, master.token);
  check("repetição preserva uma única identificação de familiar", repetida.data.replayed === true &&
    mechanicalStateOf((await char()).mechanicalState).familiarDoBruxo?.id === familiar?.id);
  const fichaAtual = async () => ({
    expectedVersion: (await char()).version, expectedCombatVersion: null, operationId: randomUUID(),
  });
  const espacoFamiliar = { kind: "pact-slot", level: 2 };
  const comEspaco = { ...inicio, ...await fichaAtual(), formaFamiliar: "imp", espacoFamiliar };
  check("o painel oferece espaço de Pacto válido", (await http(doBruxo)).data.ritual.espacos
    .some((espaco: { kind: string; level: number }) => espaco.kind === "pact-slot" && espaco.level === 2));
  assert.equal((await http(doBruxo, { ...comEspaco, espacoFamiliar: { ...espacoFamiliar, level: 9 } })).data.error, "SPELLCASTING_RESOURCE_INVALID");
  assert.equal((await http(doBruxo, comEspaco)).status, 200);
  const pendente = (await http(doBruxo)).data.ritual.current;
  check("a recarga conserva a escolha do espaço e 600 turnos", pendente?.requiredTurns === 600 &&
    pendente?.espacoFamiliar?.kind === "pact-slot" && pendente.espacoFamiliar.level === 2);
  check("anunciar a conjuração não gasta o espaço", JSON.stringify((await char()).spells) === JSON.stringify(original.spells));
  assert.equal((await http(doBruxo, { action: "end", ...await fichaAtual() })).status, 200);
  check("interrupção preserva material e espaço", JSON.stringify((await char()).spells) === JSON.stringify(original.spells) &&
    ((await char()).inventory as { quantity: number }[])[0]?.quantity === 1);
  assert.equal((await http(doBruxo, { ...comEspaco, ...await fichaAtual() })).status, 200);
  const concluirComEspaco = { action: "complete", elapsedConfirmed: true, localFamiliarConfirmado: true, ...await fichaAtual() };
  const concluidas = await Promise.all([http(doMestre, concluirComEspaco, master.token), http(doMestre, concluirComEspaco, master.token)]);
  check("conclusão e reenvio concorrente usam o mesmo recibo", concluidas.every(res => res.status === 200) &&
    concluidas.filter(res => res.data.replayed === true).length === 1);
  const comNovoFamiliar = await char();
  check("conclusão gasta um espaço, consome material e mantém a identidade",
    (comNovoFamiliar.spells as { pactMagic: { used: number } }).pactMagic.used === 1 &&
    !(comNovoFamiliar.inventory as { id: string }[]).some(item => item.id === "componentes-familiar") &&
    mechanicalStateOf(comNovoFamiliar.mechanicalState).familiarDoBruxo?.forma === "imp" &&
    mechanicalStateOf(comNovoFamiliar.mechanicalState).familiarDoBruxo?.id === familiar?.id);
  const prepararMulticlasse = (usos: number) => prisma.character.update({ where: { id: bard.c.id }, data: {
    spells: { list: [], slotsUsed: { "1": usos }, pactMagic: { used: 1 } },
    version: { increment: 1 },
  } });
  await prisma.character.update({ where: { id: bard.c.id }, data: {
    classes: [{ classKey: "warlock", level: 3, subclass: "fiend" }, { classKey: "cleric", level: 1 }],
    inventory: [{ ...gear, id: "componentes-multiclasse", quantity: 1, details: {
      spellComponentKeys: ["find-familiar-materials"], componentValueGp: 10,
    } }],
    version: { increment: 1 },
  } });
  await prepararMulticlasse(0);
  const comoMulticlasse = { ...comEspaco, ...await fichaAtual(), espacoFamiliar: { kind: "spell-slot", level: 1 } };
  assert.equal((await http(doBruxo, comoMulticlasse)).status, 200);
  await prepararMulticlasse(2);
  const esgotado = await http(doMestre, { ...concluirComEspaco, ...await fichaAtual() }, master.token);
  check("espaço esgotado na conclusão preserva material e manifestação", esgotado.data.error === "SPELLCASTING_RESOURCE_INVALID" &&
    ((await char()).inventory as { id: string }[]).some(item => item.id === "componentes-multiclasse") &&
    mechanicalStateOf((await char()).mechanicalState).familiarDoBruxo?.manifestacao ===
      mechanicalStateOf(comNovoFamiliar.mechanicalState).familiarDoBruxo?.manifestacao);
  await prepararMulticlasse(0);
  assert.equal((await http(doMestre, { ...concluirComEspaco, ...await fichaAtual() }, master.token)).status, 200);
  const posConjuracao = (await char()).spells as { pactMagic: { used: number }; slotsUsed: Record<string, number> };
  check("o espaço normal escolhido é gasto sem alterar o uso de Pacto", posConjuracao.slotsUsed["1"] === 1 &&
    posConjuracao.pactMagic.used === 1);
  console.log(
    checks + " verificações de Conjuração Ritual do Bardo e do Bruxo aprovadas.",
  );
} finally {
  await prisma.combat.deleteMany({ where: { id: { in: combats } } });
  await prisma.effectInstance.deleteMany({
    where: { targetEntityId: { in: chars } },
  });
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

import { writeFileSync } from "node:fs";
/** Segredos Mágicos: cluster descartável, catálogo, progressão e repertório reais. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { signToken } from "../lib/jwt.js";
import {
  getClassDefinition,
  resolveFeatureChoices,
  featureChoiceInfo,
} from "../modules/shared/classes.js";
import {
  bardMagicalSecrets,
  magicalSecretChoice,
} from "../modules/shared/spells/magical-secrets.js";
import { validateSpellbook } from "../modules/shared/spells/spellbook.js";
import { SPELLS } from "../modules/shared/spells/index.js";
import { toCharacterDto } from "../modules/characters/characters.dto.js";
import { loadEntity } from "../modules/mechanical/mechanical.service.js";
import { resolveSpellAuthorization } from "../modules/spells/execution/spell-authorization.service.js";
import { loadRepertoire } from "../modules/spells/execution/spell-repertoire.service.js";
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
let checks = 0;
const check = (s: string, v: unknown) => {
  assert.ok(v, s);
  checks++;
};
const users: string[] = [],
  chars: string[] = [];
try {
  const bard = getClassDefinition("bard")!,
    lore = "Colégio do Conhecimento";
  for (const [level, max] of [
    [6, 3],
    [10, 5],
    [14, 7],
    [18, 9],
  ]) {
    const pool = magicalSecretChoice(level).options;
    check(
      "Catálogo inteiro até o limite em " + level,
      pool.length === SPELLS.filter((s) => s.level <= max).length,
    );
    check(
      "Inclui truques",
      pool.some((s) => s.key === "fire-bolt"),
    );
  }
  const choices = resolveFeatureChoices(
    bard,
    6,
    { "additional-magical-secrets": ["fireball", "bless"] },
    {},
    lore,
  );
  check(
    "Conhecimento 6 resolve duas magias de outras classes",
    choices["additional-magical-secrets"].length === 2,
  );
  for (const incoming of [
    { "additional-magical-secrets": ["fireball", "fireball"] },
    { "additional-magical-secrets": ["wish", "bless"] },
    { "additional-magical-secrets": ["invalid", "bless"] },
  ]) {
    assert.throws(() => resolveFeatureChoices(bard, 6, incoming, {}, lore));
    checks++;
  }
  assert.throws(() =>
    resolveFeatureChoices(bard, 6, choices, {}, "Colégio da Bravura"),
  );
  checks++;
  const magic = (level: number, subclass = lore, state: any = { choices }) =>
    bardMagicalSecrets([{ classKey: "bard", level, subclass }], state);
  check("Antes do nível não concede", magic(5).length === 0);
  check(
    "Outra subclasse não concede",
    magic(6, "Colégio da Bravura").length === 0,
  );
  check("Nível 6 concede e deriva classe", magic(6).length === 2);
  check(
    "Escolhas do 6 não viram magias de 9º no nível 18",
    magic(18, lore, {
      choices: { "additional-magical-secrets": ["wish", "bless"] },
    }).every((s) => s.spell.id !== "wish"),
  );
  const later = featureChoiceInfo(bard, choices, lore, {}, 10).find(
    (i) => i.featureId === "magical-secrets",
  )!;
  check(
    "Não repete Segredo anterior",
    !later.options.some((o) => o.key === "fireball"),
  );
  const context = {
    classKey: "bard",
    className: "Bardo",
    subclassId: "lore",
    classLevel: 10,
    preparedCount: null,
    classState: { choices: { "magical-secrets": ["fire-bolt", "fireball"] } },
  };
  const normal = SPELLS.filter(
    (s) =>
      s.classes.includes("bard") &&
      s.level > 0 &&
      s.level <= 5 &&
      !["fireball"].includes(s.id),
  )
    .slice(0, 13)
    .map((s) => ({ key: s.id, prepared: false }));
  check(
    "Segredos normais contam no teto mesmo escolhendo truque",
    !!validateSpellbook(context, normal).error,
  );
  check(
    "Doze comuns mais dois Segredos cabem",
    validateSpellbook(context, normal.slice(0, 12)).error === null,
  );
  check(
    "Adicionais não contam no teto",
    validateSpellbook(
      { ...context, classLevel: 6, classState: { choices } },
      normal
        .filter((s) => SPELLS.find((p) => p.id === s.key)!.level <= 3)
        .slice(0, 9),
    ).error === null,
  );
  check(
    "Segredo não abre toda a lista estrangeira",
    !!validateSpellbook(context, [{ key: "guiding-bolt", prepared: false }])
      .error,
  );
  const user = await prisma.user.create({
    data: {
      username: "segredos_" + randomUUID(),
      displayName: "Bardo Segredos Fixture",
      passwordHash: "fixture",
      role: "PLAYER",
    },
  });
  users.push(user.id);
  let c = await prisma.character.create({
    data: {
      userId: user.id,
      name: "Bardo Segredos Fixture",
      creationFinalized: true,
      hpCurrent: 30,
      hpMax: 30,
      charisma: 16,
      classes: [{ classKey: "bard", level: 5, subclass: lore }],
      classState: {
        active: [],
        used: { "bardic-inspiration": 1 },
        choices: {},
      },
      spells: { list: [], slotsUsed: { "1": 2 }, pactMagic: { used: 0 } },
    },
  });
  chars.push(c.id);
  const token = signToken({
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: "PLAYER",
  });
  const http = async (path: string, method = "GET", body?: unknown) => {
    const r = await fetch("http://127.0.0.1:3309/api" + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: (await r.json()) as any };
  };
  await prisma.gameConfig.upsert({
    where: { id: "main" },
    create: { id: "main", levelUpRelease: 1 },
    update: { levelUpRelease: { increment: 1 } },
  });
  const before = c.version;
  const incomplete = await http("/characters/me/level-up", "POST", {
    classKey: "bard",
    hp: "average",
    choices: {},
  });
  check("Level Up exige os dois Segredos", incomplete.status === 400);
  check(
    "Falha não altera versão",
    (await prisma.character.findUniqueOrThrow({ where: { id: c.id } }))
      .version === before,
  );
  const up = await http("/characters/me/level-up", "POST", {
    classKey: "bard",
    hp: "average",
    choices,
  });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  check("Level Up integra escolha pela rota existente", true);
  c = await prisma.character.findUniqueOrThrow({ where: { id: c.id } });
  const dto = toCharacterDto(c);
  check(
    "DTO mostra os dois Segredos",
    dto.spells.list.filter((s) => s.magicalSecret).length === 2,
  );
  check(
    "Só escolhas persistem; não duplica spells.list",
    (c.spells as any).list.length === 0,
  );
  check("Preserva gastos de espaço", (c.spells as any).slotsUsed["1"] === 2);
  let rep = await loadRepertoire({ kind: "character", id: c.id });
  check(
    "Fonte Bardo autoriza Fireball",
    rep.views.some(
      (v) =>
        v.source.id === "bard" &&
        v.rows.some(
          (r) => r.spellId === "fireball" && r.onSourceList && r.known,
        ),
    ),
  );
  const auth = await resolveSpellAuthorization(
    await loadEntity({ kind: "character", id: c.id }),
    "fireball",
    { kind: "class", id: "bard" },
  );
  check(
    "Execução usa Carisma do Bardo",
    auth.profile.ability === "charisma" && auth.profile.spellSaveDc === 14,
  );
  const raw = await http("/characters/me/spellbook", "PUT", {
    classKey: "bard",
    entries: [{ key: "guiding-bolt", prepared: false }],
  });
  check(
    "API não aceita outra magia clerical só por ter Segredos",
    raw.status === 400,
  );
  const accepted = await http("/characters/me/spellbook", "PUT", {
    classKey: "bard",
    entries: [{ key: "healing-word", prepared: false }],
  });
  check("Livro comum continua editável", accepted.status === 200);
  rep = await loadRepertoire({ kind: "character", id: c.id });
  check(
    "Salvar livro não apaga os Segredos",
    rep.views.some((v) =>
      v.rows.some((r) => r.spellId === "bless" && r.onSourceList),
    ),
  );
  await prisma.character.update({
    where: { id: c.id },
    data: {
      classes: [{ classKey: "bard", level: 5, subclass: lore }],
      version: { increment: 1 },
    },
  });
  rep = await loadRepertoire({ kind: "character", id: c.id });
  check(
    "Reduzir nível retira autorização estrangeira",
    !rep.views.some((v) => v.rows.some((r) => r.spellId === "fireball")),
  );
  const lowered=await prisma.character.findUniqueOrThrow({where:{id:c.id}});
  await prisma.character.update({where:{id:c.id},data:{spells:{...(lowered.spells as object),list:[{id:'fireball',name:'Clone derivado',level:3,school:'Evocação',prepared:true,classKey:'bard',magicalSecret:true}]}}});
  rep=await loadRepertoire({kind:'character',id:c.id});
  check('Clone de DTO não mantém Segredo após perder nível',!rep.views.some(v=>v.rows.some(r=>r.spellId==='fireball')));
  check('Clone derivado não aparece na ficha após perder nível',!toCharacterDto(await prisma.character.findUniqueOrThrow({where:{id:c.id}})).spells.list.some(s=>s.id==='fireball'));
  const comp = await http("/compendium");
  assert.equal(comp.status, 200);
  check(
    "Magia executável é identificada",
    comp.data.compendium.spells.find((s: any) => s.key === "burning-hands")
      .executionAvailable === true,
  );
  check(
    "Magia assistida continua no catálogo",
    comp.data.compendium.spells.some(
      (s: any) => s.key === "wish" && s.executionAvailable === false,
    ),
  );
  if (process.env.BARD_SECRETS_FIXTURE_OUTPUT)
    writeFileSync(
      process.env.BARD_SECRETS_FIXTURE_OUTPUT,
      JSON.stringify({
        info: featureChoiceInfo(bard, choices, lore, {}, 14).find(
          (f) => f.featureId === "magical-secrets-14",
        ),
        compendium: comp.data.compendium,
      }),
    );
  console.log(checks + " verificações de Segredos Mágicos aprovadas.");
} finally {
  await prisma.character.deleteMany({ where: { id: { in: chars } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

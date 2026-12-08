import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { setBroadcaster } from '../realtime/hub.js';
import { levelDownCharacter, levelUpDraft, useEldritchMaster } from '../modules/characters/characters.service.js';
import { levelDownSchema, levelUpSchema } from '../modules/characters/characters.schema.js';
import { loadEntity } from '../modules/mechanical/mechanical.service.js';
import { getClassDefinition, pendingFeatureChoices, resolveFeatureChoices } from '../modules/shared/classes.js';
import { resolveAttackDamageSpell } from '../modules/spells/execution/attack-damage-resolution.js';
import { ELDRITCH_BLAST_DEFINITION } from '../modules/spells/execution/damage-cantrips.js';
import { WARLOCK_PATRON_SPELLS, warlockSpellList } from '../modules/shared/spells/class-lists.js';
import { getSpell } from '../modules/shared/spells/index.js';
import { validateSpellbook } from '../modules/shared/spells/spellbook.js';
import { castOptionsFor } from '../modules/spells/execution/spell-cast-options.service.js';
import { castFingerprint, castProofSpell } from '../modules/spells/execution/spell-cast.service.js';
import { spellCastProofSchema } from '../modules/spells/execution/spell-cast.schema.js';
import { seedSpellRepertoire } from './spell-slot-fixtures.js';
import { opcoesTrocaInvocacao, trocarInvocacaoNoLevelUp } from '../modules/shared/warlock-invocations.js';
import { onTurnStart } from '../modules/shared/action-economy.js';
import { approveSpellCastIntent, castSpell } from '../modules/spells/execution/spell-intent.service.js';

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '55439');
assert.equal(url.searchParams.get('schema'), 'smoke_cure_wounds');
const [sentinela] = await prisma.$queryRaw<{ diretorio: string; esquema: string }[]>`
  SELECT current_setting('data_directory') AS diretorio, current_schema() AS esquema
`;
assert.deepEqual(sentinela, { diretorio: '/tmp/obsyrium-cura-pg', esquema: 'smoke_cure_wounds' });
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
setBroadcaster({
  toUser() {}, toPlayers() {}, toMasters() {}, toTable() {},
  presence() {}, disconnectUser() {},
});

for (const [patrono, magias] of Object.entries(WARLOCK_PATRON_SPELLS)) {
  assert.equal(magias.length, 10);
  for (const id of magias) {
    assert.ok(getSpell(id), id);
    assert.ok(warlockSpellList(patrono).includes(id), id);
    assert.ok(!warlockSpellList(null).includes(id), id);
    assert.equal(validateSpellbook({
      classKey: 'warlock', className: 'Bruxo', classLevel: 9, subclassId: patrono, preparedCount: null,
    }, [{ key: id, prepared: false }]).error, null, id);
  }
}
assert.match(validateSpellbook({
  classKey: 'warlock', className: 'Bruxo', classLevel: 9, subclassId: 'archfey', preparedCount: null,
}, [{ key: 'fireball', prepared: false }]).error ?? '', /lista de magias/);

const usuarios: string[] = [];
const fichas: string[] = [];
const combates: string[] = [];
try {
  async function criar(role: 'MASTER' | 'PLAYER') {
    const usuario = await prisma.user.create({ data: {
      username: 'rajada_' + randomUUID(), passwordHash: 'fixture', displayName: 'Rajada teste', role,
    } });
    usuarios.push(usuario.id);
    const ficha = await prisma.character.create({ data: {
      userId: usuario.id, name: usuario.username, hpCurrent: 200, hpMax: 200, charisma: 16,
      classes: [{ classKey: 'warlock', subclass: 'fiend', level: 1 }],
    } });
    fichas.push(ficha.id);
    return {
      ator: { userId: usuario.id, username: usuario.username, displayName: usuario.displayName, role },
      ref: { kind: 'character' as const, id: ficha.id },
    };
  }
  const mestre = await criar('MASTER');
  const bruxo = await criar('PLAYER');
  const primeiro = await criar('PLAYER');
  const segundo = await criar('PLAYER');
  const terceiro = await criar('PLAYER');
  const alvo = [primeiro.ref, segundo.ref, terceiro.ref, primeiro.ref];
  const classe = getClassDefinition('warlock')!;
  const invocacoes = { 'eldritch-invocations': ['eldritch-spear', 'agonizing-blast'] };
  const conhecido = { knownSpells: new Set(['eldritch-blast']) };
  assert.throws(() => resolveFeatureChoices(classe, 2, invocacoes, {}, '', { knownSpells: new Set() }), /Opção inválida/);
  assert.deepEqual(resolveFeatureChoices(classe, 2, invocacoes, {}, '', conhecido), invocacoes);
  assert.ok(!pendingFeatureChoices(classe, 5, invocacoes, '', conhecido)
    .some(escolha => escolha.options.some(opcao => opcao.key === 'agonizing-blast')));
  const opcoesDeTroca = opcoesTrocaInvocacao(3, invocacoes, conhecido.knownSpells);
  assert.ok(opcoesDeTroca?.pactos?.tome?.some(opcao => opcao.key === 'book-of-ancient-secrets'));
  assert.ok(!opcoesDeTroca?.pactos?.chain?.some(opcao => opcao.key === 'book-of-ancient-secrets'));
  const comPacto = { ...invocacoes, 'pact-boon': ['blade'], 'eldritch-invocations-5': ['thirsting-blade'] };
  const troca = { anterior: 'agonizing-blast', nova: 'repelling-blast' };
  assert.throws(() => trocarInvocacaoNoLevelUp('fighter', 5, invocacoes, comPacto, troca, conhecido.knownSpells),
    { code: 'INVALID_INVOCATION_REPLACEMENT' });
  assert.throws(() => trocarInvocacaoNoLevelUp('warlock', 5, invocacoes, comPacto, troca, new Set()),
    { code: 'INVALID_INVOCATION_REPLACEMENT' });
  assert.throws(() => trocarInvocacaoNoLevelUp('warlock', 5, invocacoes, comPacto,
    { ...troca, nova: 'thirsting-blade' }, conhecido.knownSpells), { code: 'INVALID_INVOCATION_REPLACEMENT' });
  const fichaDeTroca = await criar('PLAYER');
  await prisma.character.update({ where: { id: fichaDeTroca.ref.id }, data: {
    classes: [{ classKey: 'warlock', subclass: 'fiend', level: 2 }],
    classState: { choices: invocacoes },
    creationFinalized: false, charisma: 16,
  } });
  const nivel3 = levelUpSchema.parse({
    classKey: 'warlock', hp: 'average', choices: { 'pact-boon': ['tome'] },
    trocaInvocacao: { anterior: 'agonizing-blast', nova: 'book-of-ancient-secrets' },
  });
  const fichaSubiu = await levelUpDraft(fichaDeTroca.ator, nivel3, 3);
  assert.deepEqual(fichaSubiu.classState.choices['eldritch-invocations'], ['eldritch-spear', 'book-of-ancient-secrets']);
  assert.equal(fichaSubiu.levelHistory.at(-1)?.trocaInvocacao?.nova, 'book-of-ancient-secrets');
  const fichaDesceu = await levelDownCharacter(fichaDeTroca.ref.id, mestre.ator, levelDownSchema.parse({ classKey: 'warlock' }));
  assert.deepEqual(fichaDesceu.character.classState.choices['eldritch-invocations'], invocacoes['eldritch-invocations']);
  assert.equal(fichaDesceu.character.classState.choices['pact-boon'], undefined);
  await seedSpellRepertoire({ characterId: bruxo.ref.id, classKey: 'warlock', spellIds: ['eldritch-blast'] });
  for (const [nivel, quantidade] of [[1, 1], [4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4], [20, 4]]) {
    const classes = [{ classKey: 'warlock', subclass: 'fiend', level: 1 }];
    if (nivel > 1) classes.push({ classKey: 'fighter', subclass: 'champion', level: nivel - 1 });
    await prisma.character.update({ where: { id: bruxo.ref.id }, data: { classes } });
    const opcoes = await castOptionsFor(bruxo.ator, bruxo.ref.id, 'eldritch-blast');
    const selecao = opcoes.targeting[0];
    assert.ok(selecao?.kind === 'creatures');
    assert.equal(selecao.minTargets, quantidade);
    assert.equal(selecao.maxTargets, quantidade);
    assert.equal(selecao.allowRepeatedTarget, true);
    assert.equal(selecao.rangeFeet, 120);
    assert.deepEqual(opcoes.resources, []);
  }
  const pedido = spellCastProofSchema.parse({
    operationId: randomUUID(), spellId: 'eldritch-blast', caster: bruxo.ref, targets: alvo,
    spatialConfirmation: { withinRange: true, clearPath: true },
  });
  await assert.rejects(castProofSpell(mestre.ator, { ...pedido, targets: [alvo[0]] }), { code: 'SPELL_ATTACK_COUNT_INVALID' });
  await assert.rejects(castProofSpell(mestre.ator, { ...pedido, empurroesDaRajada: [10, 5, 0, 0] }),
    { code: 'SPELL_REPELLING_BLAST_INVALID' });
  assert.equal(await prisma.spellCast.count({ where: { casterEntityId: bruxo.ref.id } }), 0);
  const semRepeticao = { ...pedido, targets: alvo.slice(0, 3) };
  assert.notEqual(castFingerprint(mestre.ator, semRepeticao),
    castFingerprint(mestre.ator, { ...semRepeticao, targets: [...semRepeticao.targets].reverse() }));
  const primeira = await castProofSpell(mestre.ator, pedido);
  const resolucao = primeira.cast.resolution;
  assert.ok(resolucao?.kind === 'attack-damage');
  assert.deepEqual(resolucao.attacks.map(ataque => ataque.target.id), alvo.map(item => item.id));
  for (const ataque of resolucao.attacks) {
    if (!ataque.attack.hit) continue;
    assert.equal(ataque.damage?.components[0]?.type, 'Força');
    assert.equal(ataque.damage?.components[0]?.rolls.length, ataque.attack.critical ? 2 : 1);
  }
  assert.equal(primeira.cast.casting?.resourceKind, null);
  const repeticao = await castProofSpell(mestre.ator, pedido);
  assert.equal(repeticao.replayed, true);
  assert.deepEqual(repeticao.cast.resolution, resolucao);
  await assert.rejects(castProofSpell(mestre.ator, { ...pedido, targets: [...alvo].reverse() }),
    { code: 'IDEMPOTENCY_KEY_REUSED' });

  await prisma.character.update({ where: { id: bruxo.ref.id }, data: {
    classes: [{ classKey: 'warlock', subclass: 'fiend', level: 5 }],
    classState: { choices: invocacoes },
  } });
  const comInvocacoes = (await castOptionsFor(bruxo.ator, bruxo.ref.id, 'eldritch-blast')).targeting[0];
  assert.ok(comInvocacoes?.kind === 'creatures' && comInvocacoes.rangeFeet === 300);
  const comBonus = await castProofSpell(mestre.ator, { ...pedido, operationId: randomUUID(), targets: alvo.slice(0, 2) });
  const original = await prisma.spellCast.findUniqueOrThrow({ where: { id: comBonus.cast.id } });
  const snapshot = original.targetingSnapshot as { rangeFeet: number; attackDamageBonus: number };
  assert.equal(snapshot.rangeFeet, 300);
  assert.equal(snapshot.attackDamageBonus, 3);
  const castControlado = await prisma.spellCast.create({ data: {
    status: 'resolving', spellId: 'eldritch-blast', casterEntityKind: 'character',
    casterEntityId: bruxo.ref.id, operationId: randomUUID(), fingerprint: 'fixture',
    spellAttackBonus: 30, requiresConcentration: false, createdBy: mestre.ator.userId,
    targetingSnapshot: snapshot,
  } });
  await prisma.character.update({ where: { id: bruxo.ref.id }, data: { charisma: 20 } });
  const comCritico = await prisma.$transaction(async db => resolveAttackDamageSpell(db, castControlado, {
    caster: await loadEntity(bruxo.ref, db),
    assignments: await Promise.all(alvo.slice(0, 2).map(ref => loadEntity(ref, db))),
  }, ELDRITCH_BLAST_DEFINITION, { roll: lados => lados === 20 ? 20 : 4 }));
  assert.deepEqual(comCritico.snapshot.attacks.map(ataque => ataque.damage?.components[0]?.raw), [11, 11]);

  await prisma.character.update({ where: { id: bruxo.ref.id }, data: {
    classState: { choices: { ...invocacoes, 'eldritch-invocations-5': ['repelling-blast'] } },
  } });
  assert.equal((await castOptionsFor(bruxo.ator, bruxo.ref.id, 'eldritch-blast')).rajadaRepulsiva, true);
  await assert.rejects(castProofSpell(mestre.ator, { ...pedido, operationId: randomUUID(),
    targets: alvo.slice(0, 2), empurroesDaRajada: [10] }), { code: 'SPELL_REPELLING_BLAST_INVALID' });
  const intencao = await castSpell(bruxo.ator, {
    operationId: randomUUID(), spellId: 'eldritch-blast', caster: bruxo.ref,
    targets: alvo.slice(0, 2), empurroesDaRajada: [0, 7.5],
  });
  assert.equal(intencao.kind, 'intent');
  if (intencao.kind !== 'intent') throw new Error('Esperava aprovação espacial fora do grid.');
  const aprovada = await approveSpellCastIntent(mestre.ator, intencao.intent.id, {
    withinRange: true, clearPath: true,
  });
  assert.equal(aprovada.kind, 'cast');
  if (aprovada.kind !== 'cast') throw new Error('Esperava uma conjuração aprovada.');
  const registroAprovado = await prisma.spellCast.findUniqueOrThrow({ where: { id: aprovada.result.cast.id } });
  assert.deepEqual((registroAprovado.targetingSnapshot as {
    attackAssignments: { empurraoPes: number }[];
  }).attackAssignments.map(ataque => ataque.empurraoPes), [0, 7.5]);
  const tabuleiro = await prisma.combat.create({ data: {
    status: 'ACTIVE', turnSequence: 1, currentIndex: 0,
    spatialConfig: { mode: 'grid-2d', widthFeet: 30, heightFeet: 30, cellSizeFeet: 5 },
    combatants: { create: [
      { kind: 'CHARACTER', name: 'Bruxo', characterId: bruxo.ref.id, ownerUserId: bruxo.ator.userId, initiative: 20,
        spatialPosition: { xFeet: 5, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      { kind: 'CHARACTER', name: 'Alvo', characterId: primeiro.ref.id, ownerUserId: primeiro.ator.userId, initiative: 10,
        spatialPosition: { xFeet: 20, yFeet: 5 }, turnEconomy: onTurnStart(9) },
    ] },
  }, include: { combatants: true } });
  combates.push(tabuleiro.id);
  const repulsiva = await prisma.spellCast.create({ data: {
    status: 'resolving', spellId: 'eldritch-blast', casterEntityKind: 'character',
    casterEntityId: bruxo.ref.id, operationId: randomUUID(), fingerprint: 'fixture-repulsiva',
    spellAttackBonus: 30, requiresConcentration: false, createdBy: mestre.ator.userId,
    combatId: tabuleiro.id, turnSequence: 1, targetingSnapshot: {
      attackAssignments: [10, 5].map((empurraoPes, index) => ({
        index, empurraoPes, target: primeiro.ref,
      })),
    },
  } });
  const resolver = () => prisma.$transaction(async db => resolveAttackDamageSpell(db, repulsiva, {
    caster: await loadEntity(bruxo.ref, db),
    assignments: [await loadEntity(primeiro.ref, db), await loadEntity(primeiro.ref, db)],
  }, ELDRITCH_BLAST_DEFINITION, { roll: lados => lados === 20 ? 20 : 2 }));
  const repulsao = await resolver();
  assert.deepEqual(repulsao.snapshot.attacks.map(ataque => ataque.empurrao), [
    { status: 'movido', solicitadoPes: 10, movidoPes: 5 },
    { status: 'bloqueado', solicitadoPes: 5, movidoPes: 0 },
  ]);
  assert.equal((await resolver()).replayed, true);
  const alvoMovido = await prisma.combatant.findUniqueOrThrow({
    where: { id: tabuleiro.combatants.find(unidade => unidade.characterId === primeiro.ref.id)!.id },
  });
  assert.deepEqual(alvoMovido.spatialPosition, { xFeet: 25, yFeet: 5 });
  assert.deepEqual(alvoMovido.turnEconomy, onTurnStart(9));
  assert.equal(await prisma.reactionOpportunity.count({ where: { combatId: tabuleiro.id } }), 0);
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { status: 'ENDED' } });

  const abaixo = await prisma.character.update({ where: { id: bruxo.ref.id }, data: {
    classes: [{ classKey: 'warlock', subclass: 'fiend', level: 19 }, { classKey: 'wizard', level: 1 }],
  } });
  await assert.rejects(useEldritchMaster(bruxo.ator, { expectedVersion: abaixo.version, operationId: randomUUID() }),
    { code: 'ELDRITCH_MASTER_REQUIRES_20' });
  const nivel20 = await prisma.character.update({ where: { id: bruxo.ref.id }, data: {
    classes: [{ classKey: 'warlock', subclass: 'fiend', level: 20 }],
    spells: { list: [], slotsUsed: {}, pactMagic: { used: 3 } },
  } });
  const uso = { expectedVersion: nivel20.version, operationId: randomUUID() };
  const simultaneos = await Promise.all([useEldritchMaster(bruxo.ator, uso), useEldritchMaster(bruxo.ator, uso)]);
  assert.equal(simultaneos.filter(resultado => resultado.replayed).length, 1);
  assert.ok(simultaneos.every(resultado => resultado.restoredSlots === 3 &&
    resultado.character.spells.pactMagic?.used === 0 && resultado.version === nivel20.version + 1));
  assert.equal(await prisma.characterOperation.count({
    where: { characterId: bruxo.ref.id, operationId: uso.operationId },
  }), 1);
  await assert.rejects(useEldritchMaster(bruxo.ator, { expectedVersion: nivel20.version + 1, operationId: randomUUID() }),
    { code: 'ELDRITCH_MASTER_USED' });
  console.log('Rajada Mística, Repulsiva, invocações, listas expandidas e recibo do Mestre Místico aprovados.');
} finally {
  await prisma.spellCastIntent.deleteMany({ where: { casterEntityId: { in: fichas } } });
  await prisma.spellCast.deleteMany({ where: { casterEntityId: { in: fichas } } });
  await prisma.combat.deleteMany({ where: { id: { in: combates } } });
  await prisma.character.deleteMany({ where: { id: { in: fichas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

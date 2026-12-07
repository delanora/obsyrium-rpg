import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { executarArcanum, warlockArcanumSchema } from '../modules/characters/warlock-arcanum.service.js';
import {
  computeMulticlassAdjustments, getClassDefinition, normalizeClassState, pendingFeatureChoices,
  restoreLongRestResources, restoreShortRestResources,
} from '../modules/shared/classes.js';
import { mechanicalStateOf } from '../modules/shared/conditions.js';
import { getSpell } from '../modules/shared/spells/index.js';
import { setBroadcaster } from '../realtime/hub.js';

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
setBroadcaster({ toUser() {}, toPlayers() {}, toMasters() {}, toTable() {}, presence() {}, disconnectUser() {} });

const classe = getClassDefinition('warlock')!;
for (const [nivel, circulo] of [[11, 6], [13, 7], [15, 8], [17, 9]]) {
  const id = 'mystic-arcanum-' + circulo;
  const escolha = pendingFeatureChoices(classe, nivel).find(opcao => opcao.featureId === id);
  assert.ok(escolha && escolha.count === 1 && escolha.options.length > 1);
  assert.ok(escolha.options.every(opcao => getSpell(opcao.key)?.level === circulo));
}
const classes = [{ classKey: 'warlock', level: 11, subclass: 'fiend' }];
const recursos = computeMulticlassAdjustments(classes, normalizeClassState({})).resources;
const featureId = 'mystic-arcanum-6' as const;
const gasto = normalizeClassState({ used: { [featureId]: 1 } });
assert.equal(restoreShortRestResources(gasto, recursos).used[featureId], 1);
assert.equal(restoreLongRestResources(gasto, recursos).used[featureId] ?? 0, 0);

const usuarios: string[] = [];
let fichaId: string | undefined;
let combateId: string | undefined;
try {
  async function criar(role: 'PLAYER' | 'MASTER') {
    const usuario = await prisma.user.create({ data: {
      username: 'arcanum_' + randomUUID(), passwordHash: 'fixture', displayName: 'Arcanum teste', role,
    } });
    usuarios.push(usuario.id);
    return { userId: usuario.id, role };
  }
  const jogador = await criar('PLAYER');
  const mestre = await criar('MASTER');
  const espacos = { list: [], slotsUsed: {}, pactMagic: { used: 2 } };
  const ficha = await prisma.character.create({ data: {
    userId: jogador.userId, name: 'Bruxo de teste', classes, charisma: 18,
    hpCurrent: 20, hpMax: 20, spells: espacos,
  } });
  fichaId = ficha.id;
  const aprender = warlockArcanumSchema.parse({
    action: 'learn', featureId, spellId: 'eyebite', operationId: randomUUID(), expectedVersion: ficha.version,
  });
  await assert.rejects(executarArcanum(jogador, { ...aprender, action: 'learn', spellId: 'eldritch-blast' }), {
    code: 'INVALID_ARCANUM_SPELL',
  });
  await assert.rejects(executarArcanum(jogador, { ...aprender, featureId: 'mystic-arcanum-7' }), { code: 'FEATURE_NOT_AVAILABLE' });
  const aprendido = await executarArcanum(jogador, aprender);
  assert.equal(aprendido.spellId, 'eyebite');
  assert.equal((await executarArcanum(jogador, aprender)).replayed, true);
  const conjurar = warlockArcanumSchema.parse({
    action: 'cast', adjudicated: true, featureId, operationId: randomUUID(), expectedVersion: aprendido.version,
  });
  await assert.rejects(executarArcanum(jogador, conjurar), { code: 'FORBIDDEN' });
  const combate = await prisma.combat.create({ data: {
    status: 'ACTIVE', currentIndex: 0, round: 1, turnSequence: 1,
    combatants: { create: [{
      kind: 'CHARACTER', name: ficha.name, characterId: ficha.id, ownerUserId: jogador.userId,
      initiative: 20, dexterityMod: 0, turnEconomy: { actionsGranted: 1 },
    }] },
  } });
  combateId = combate.id;
  const resultados = await Promise.all([executarArcanum(mestre, conjurar, fichaId), executarArcanum(mestre, conjurar, fichaId)]);
  assert.equal(resultados.filter(resultado => resultado.replayed).length, 1);
  const atualizado = await prisma.character.findUniqueOrThrow({ where: { id: fichaId } });
  assert.deepEqual(atualizado.spells, espacos);
  assert.equal(normalizeClassState(atualizado.classState).used[featureId], 1);
  const [registro] = await prisma.spellCast.findMany({ where: { casterEntityId: fichaId } });
  assert.ok(registro?.castingResourceKind === 'mystic-arcanum' && registro.resolutionReason === 'master-adjudicated');
  assert.equal(registro.economyCostKind, 'action');
  assert.equal(registro.spellSaveDc, 16);
  assert.equal(mechanicalStateOf(atualizado.mechanicalState).concentration?.sourceId, registro.id);
  assert.equal(await prisma.spellCast.count({ where: { casterEntityId: fichaId } }), 1);
  await assert.rejects(executarArcanum(mestre, { ...conjurar, expectedVersion: atualizado.version, operationId: randomUUID() }, fichaId),
    { code: 'INSUFFICIENT_RESOURCE' });
  console.log('Arcanum Místico: quatro concessões, círculo, descanso, Ação, Concentração, permissão e replay aprovados.');
} finally {
  if (fichaId) await prisma.spellCast.deleteMany({ where: { casterEntityId: fichaId } });
  if (combateId) await prisma.combat.delete({ where: { id: combateId } });
  if (fichaId) await prisma.character.delete({ where: { id: fichaId } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  await prisma.$disconnect();
}

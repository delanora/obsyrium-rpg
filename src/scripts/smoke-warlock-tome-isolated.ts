import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { opcoesGrimorio, prepararGrimorio, warlockTomeSchema } from '../modules/characters/warlock-tome.service.js';
import { castOptionsFor } from '../modules/spells/execution/spell-cast-options.service.js';
import { setBroadcaster } from '../realtime/hub.js';
import { rituaisDoGrimorioOptions, useBardRitual } from '../modules/characters/bard-ritual.js';
import { overrideDeath } from '../modules/death/death.service.js';
import { deathMutationSchema } from '../modules/death/death.schema.js';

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

const usuarios: string[] = [];
let fichaId: string | undefined;
try {
  async function criar(role: 'PLAYER' | 'MASTER') {
    const usuario = await prisma.user.create({ data: {
      username: 'grimorio_' + randomUUID(), passwordHash: 'fixture', displayName: 'Grimório teste', role,
    } });
    usuarios.push(usuario.id);
    return { userId: usuario.id, username: usuario.username, role };
  }
  const jogador = await criar('PLAYER');
  const visitante = await criar('PLAYER');
  const mestre = await criar('MASTER');
  const ficha = await prisma.character.create({ data: {
    userId: jogador.userId, name: 'Bruxo de teste', hpCurrent: 20, hpMax: 20, charisma: 18, creationFinalized: true, coins: { gp: 120 },
    classes: [{ classKey: 'warlock', level: 3, subclass: 'archfey' }],
    classState: { choices: { 'pact-boon': ['tome'], 'eldritch-invocations': ['book-of-ancient-secrets'] } }, spells: { list: [], slotsUsed: {}, pactMagic: { used: 0 } },
  } });
  fichaId = ficha.id;
  const cantrips = ['fire-bolt', 'guidance', 'druidcraft'];
  const pedido = warlockTomeSchema.parse({
    action: 'open-book', cantrips, expectedVersion: ficha.version, operationId: randomUUID(),
  });
  await assert.rejects(opcoesGrimorio(visitante, ficha.id), { code: 'FORBIDDEN' });
  await assert.rejects(prepararGrimorio(jogador, { ...pedido, action: 'open-book', cantrips: ['fire-bolt', 'fire-bolt', 'guidance'] }),
    { code: 'INVALID_TOME_CANTRIPS' });
  const [livro, duplicado] = await Promise.all([prepararGrimorio(jogador, pedido), prepararGrimorio(jogador, pedido)]);
  assert.equal(livro.bookId, duplicado.bookId);
  assert.equal([livro, duplicado].filter(item => item.replayed).length, 1);
  const fichaComLivro = await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } });
  assert.equal((fichaComLivro.inventory as { id: string }[]).filter(item => item.id === livro.bookId).length, 1);
  assert.deepEqual(fichaComLivro.spells, ficha.spells);
  const raios = () => castOptionsFor(jogador, ficha.id, 'fire-bolt');
  assert.ok((await raios()).sources.some(fonte => fonte.id === 'warlock' && fonte.ability === 'charisma'));
  const iniciais = ['detect-magic', 'speak-with-animals'];
  const escolhas = { action: 'learn-rituals' as const, spellIds: iniciais, operationId: randomUUID(), expectedVersion: fichaComLivro.version };
  await assert.rejects(prepararGrimorio(jogador, { ...escolhas, spellIds: [iniciais[0]!, iniciais[0]!] }), { code: 'INVALID_TOME_RITUALS' });
  const aprendizado = await prepararGrimorio(jogador, escolhas);
  const copia = { action: 'copy-ritual' as const, spellId: 'magic-mouth', copyConfirmed: true as const,
    expectedVersion: aprendizado.version, operationId: randomUUID() };
  await assert.rejects(prepararGrimorio(jogador, copia), { code: 'FORBIDDEN' });
  await assert.rejects(prepararGrimorio(mestre, { ...copia, spellId: 'divination' }, ficha.id), { code: 'INVALID_TOME_RITUALS' });
  const [copiado, replay] = await Promise.all([
    prepararGrimorio(mestre, copia, ficha.id), prepararGrimorio(mestre, copia, ficha.id),
  ]);
  assert.equal([copiado, replay].filter(item => item.replayed).length, 1);
  const atual = await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } });
  assert.equal((atual.coins as { gp: number }).gp, 20);
  const inicio = { action: 'start' as const, spellId: 'detect-magic', expectedVersion: atual.version,
    expectedCombatVersion: null, operationId: randomUUID() };
  await useBardRitual(jogador, inicio, undefined, 'tome');
  const emCurso = await rituaisDoGrimorioOptions(jogador);
  assert.equal(emCurso.current?.name, 'Detectar Magia');
  const conclusao = { ...inicio, action: 'complete' as const, elapsedConfirmed: true,
    expectedVersion: emCurso.version, operationId: randomUUID() };
  await assert.rejects(useBardRitual(jogador, conclusao, undefined, 'tome'), { code: 'FORBIDDEN' });
  await useBardRitual(mestre, conclusao, ficha.id, 'tome');
  const concluido = await rituaisDoGrimorioOptions(jogador);
  assert.equal(concluido.current?.status, 'active');
  assert.deepEqual((await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } })).spells, ficha.spells);
  const substituir = warlockTomeSchema.parse({
    action: 'replace-book', ceremonyConfirmed: true, expectedVersion: concluido.version, operationId: randomUUID(),
  });
  await assert.rejects(prepararGrimorio(mestre, substituir, ficha.id), { code: 'TOME_NOT_LOST' });
  await prisma.character.update({ where: { id: ficha.id }, data: { inventory: [], version: { increment: 1 } } });
  assert.deepEqual((await raios()).sources, []);
  const perdido = await opcoesGrimorio(jogador);
  assert.equal(perdido.presente, false);
  assert.deepEqual((await rituaisDoGrimorioOptions(jogador)).known, []);
  await assert.rejects(prepararGrimorio(jogador, { ...substituir, expectedVersion: perdido.version }), { code: 'FORBIDDEN' });
  const novo = await prepararGrimorio(mestre, { ...substituir, expectedVersion: perdido.version }, ficha.id);
  assert.notEqual(novo.bookId, livro.bookId);
  assert.deepEqual(novo.cantrips, cantrips);
  assert.deepEqual((await rituaisDoGrimorioOptions(jogador)).known.map(magia => magia.id), [...iniciais, 'magic-mouth']);
  assert.equal(((await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } })).coins as { gp: number }).gp, 20);
  assert.ok((await raios()).sources.some(fonte => fonte.id === 'warlock'));
  const morte = deathMutationSchema.parse({ entity: { kind: 'character', id: ficha.id },
    action: 'confirm-death', operationId: randomUUID(), expectedVersion: novo.version });
  const morreu = await overrideDeath(mestre, morte);
  assert.equal(morreu.death.death.dead, true);
  assert.equal((await overrideDeath(mestre, morte)).replayed, true);
  const fichaMorta = await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } });
  assert.deepEqual(fichaMorta.inventory, []);
  assert.equal((await opcoesGrimorio(jogador)).presente, false);
  await assert.rejects(prepararGrimorio(mestre, {
    ...substituir, expectedVersion: fichaMorta.version, operationId: randomUUID(),
  }, ficha.id),
    { code: 'FEATURE_INCAPACITATED' });
  await overrideDeath(mestre, { ...morte, action: 'revive', operationId: randomUUID(), expectedVersion: fichaMorta.version });
  assert.deepEqual((await raios()).sources, []);
  assert.equal((await opcoesGrimorio(jogador)).escolhido, true);
  console.log('Livro das Sombras: posse, perda, substituição, fonte, morte, retorno, cópia, reposição de rituais, conjuração sem espaço e replay aprovados.');
} finally {
  if (fichaId) await prisma.deathOperation.deleteMany({ where: { entityKind: 'character', entityId: fichaId } });
  if (fichaId) await prisma.character.delete({ where: { id: fichaId } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  await prisma.$disconnect();
}

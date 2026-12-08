import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { normalizeClassState } from '../modules/shared/classes.js';
import { mechanicalStateOf } from '../modules/shared/conditions.js';
import { getSpell } from '../modules/shared/spells/index.js';
import { MAGIAS_DE_INVOCACAO } from '../modules/shared/warlock-invocation-spells.js';
import { grantCastingComponents } from './spell-slot-fixtures.js';

const url = new URL(process.env.DATABASE_URL!);
assert.deepEqual([url.hostname, url.port, url.searchParams.get('schema')], ['127.0.0.1', '55439', 'smoke_cure_wounds']);
const [sentinela] = await prisma.$queryRaw<{ diretorio: string; esquema: string }[]>`
  SELECT current_setting('data_directory') AS diretorio, current_schema() AS esquema
`;
assert.deepEqual(sentinela, { diretorio: '/tmp/obsyrium-cura-pg', esquema: 'smoke_cure_wounds' });
assert.equal(await prisma.user.count(), 0);
assert.equal(Object.keys(MAGIAS_DE_INVOCACAO).length, 19);
for (const { magiaId } of Object.values(MAGIAS_DE_INVOCACAO)) assert.ok(getSpell(magiaId), magiaId);

const usuarios: string[] = [];
const criaturas: string[] = [];
let fichaId: string | undefined;
try {
  async function conta(role: 'PLAYER' | 'MASTER') {
    const usuario = await prisma.user.create({ data: {
      username: 'invocacao_' + randomUUID(), passwordHash: 'fixture', displayName: 'Fixture', role,
    } });
    usuarios.push(usuario.id);
    return { usuario, token: signToken({ sub: usuario.id, username: usuario.username, displayName: 'Fixture', role }) };
  }
  const bruxo = await conta('PLAYER');
  const mestre = await conta('MASTER');
  const original = await prisma.character.create({ data: {
    userId: bruxo.usuario.id, name: 'Bruxo fixture', hpCurrent: 20, hpMax: 20, creationFinalized: true,
    classes: [{ classKey: 'warlock', level: 7, subclass: 'fiend' }, { classKey: 'wizard', level: 2 }],
    classState: { choices: {
      'eldritch-invocations': ['armor-of-shadows', 'eldritch-sight'],
      'eldritch-invocations-5': ['mire-the-mind'], 'eldritch-invocations-7': ['thief-of-five-fates'],
    } },
  } });
  fichaId = original.id;
  const ficha = () => prisma.character.findUniqueOrThrow({ where: { id: original.id } });
  const rota = (id: string) => '/api/characters/' + id + '/features/warlock/invocation-spells';
  async function http(token: string, id: string, body?: unknown) {
    const resposta = await fetch('http://127.0.0.1:3309' + rota(id), {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    });
    return { status: resposta.status, dados: await resposta.json() as {
      error?: string; spellCastId?: string; replayed?: boolean; magias?: { id: string; disponivel: boolean }[];
      alvosCarcere?: { id: string }[];
    } };
  }
  const pedido = async (invocacaoId: string) => ({
    invocacaoId, expectedVersion: (await ficha()).version, operationId: randomUUID(), confirmado: true,
  });
  const registrar = (body: unknown) => http(mestre.token, original.id, body);
  const armadura = await pedido('armor-of-shadows');
  assert.equal((await http(bruxo.token, original.id, armadura)).status, 403);
  const cast = await registrar(armadura);
  assert.equal(cast.status, 200, JSON.stringify(cast.dados));
  const registro = await prisma.spellCast.findUniqueOrThrow({ where: { id: cast.dados.spellCastId } });
  assert.equal(registro.spellId, 'mage-armor');
  assert.deepEqual(registro.targets, [{ kind: 'character', id: original.id }]);
  assert.equal(registro.castingResourceKind, null);
  assert.deepEqual((await ficha()).spells, original.spells);
  assert.equal((await registrar(armadura)).dados.replayed, true);
  assert.equal((await registrar(await pedido('mask-of-many-faces'))).status, 403);

  const deteccao = await registrar(await pedido('eldritch-sight'));
  assert.equal(deteccao.status, 200);
  assert.equal(mechanicalStateOf((await ficha()).mechanicalState).concentration?.sourceId, deteccao.dados.spellCastId);
  const antes = await ficha();
  assert.equal((await registrar(await pedido('mire-the-mind'))).status, 409);
  assert.equal((await ficha()).version, antes.version);
  await grantCastingComponents({ characters: [original.id] });
  const lenta = await pedido('mire-the-mind');
  const concorrentes = await Promise.all([registrar(lenta), registrar(lenta)]);
  assert.ok(concorrentes.every(item => item.status === 200));
  assert.equal(concorrentes.filter(item => item.dados.replayed).length, 1);
  const depois = await ficha();
  assert.equal(normalizeClassState(depois.classState).used['mire-the-mind'], 1);
  assert.equal((depois.spells as { pactMagic: { used: number } }).pactMagic.used, 1);
  assert.equal((await registrar(await pedido('mire-the-mind'))).dados.error, 'INSUFFICIENT_RESOURCE');
  assert.equal((await http(bruxo.token, 'me')).dados.magias?.find(item => item.id === 'mire-the-mind')?.disponivel, false);
  const estado = normalizeClassState(depois.classState);
  estado.choices['eldritch-invocations-15'] = ['chains-of-carceri'];
  estado.choices['pact-boon'] = ['chain'];
  await prisma.character.update({ where: { id: original.id }, data: {
    classes: [{ classKey: 'warlock', level: 15, subclass: 'fiend' }], classState: JSON.parse(JSON.stringify(estado)),
    version: { increment: 1 },
  } });
  async function criatura(type: string) {
    const alvo = await prisma.creature.create({ data: { name: 'Alvo ' + type, type, hpCurrent: 8, hpMax: 8 } });
    criaturas.push(alvo.id);
    return { kind: 'creature', id: alvo.id };
  }
  const celestial = await criatura('Celestial');
  const elemental = await criatura('Elemental');
  const humanoide = await criatura('Humanoide');
  assert.equal((await http(bruxo.token, 'me')).dados.alvosCarcere, undefined);
  assert.deepEqual(new Set((await http(mestre.token, original.id)).dados.alvosCarcere?.map(alvo => alvo.id)),
    new Set([celestial.id, elemental.id]));
  const corrente = async (alvo: { kind: string; id: string }) => ({ ...await pedido('chains-of-carceri'), alvo });
  assert.equal((await registrar(await corrente(humanoide))).dados.error, 'CARCERI_TARGET_TYPE');
  const carcere = await corrente(celestial);
  const preso = await registrar(carcere);
  assert.equal(preso.status, 200, JSON.stringify(preso.dados));
  assert.equal((await registrar(carcere)).dados.replayed, true);
  assert.equal((await registrar(await corrente(celestial))).dados.error, 'CARCERI_TARGET_SPENT');
  assert.equal((await registrar(await corrente(elemental))).status, 200);
  assert.equal(((await ficha()).spells as { pactMagic: { used: number } }).pactMagic.used, 1);
  await prisma.longRestSession.create({ data: { characterId: original.id, status: 'COMPLETED', completedAt: new Date() } });
  assert.equal((await registrar(await corrente(celestial))).status, 200);
  console.log('Invocações: catálogo, posse, autorização, exceção material, espaço de Pacto, Concentração e replay aprovados.');
} finally {
  if (fichaId) {
    await prisma.spellCast.deleteMany({ where: { casterEntityId: fichaId } });
    await prisma.character.delete({ where: { id: fichaId } });
  }
  await prisma.creature.deleteMany({ where: { id: { in: criaturas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  await prisma.$disconnect();
}

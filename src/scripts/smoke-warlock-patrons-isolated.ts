import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { resolveDamage } from '../modules/combat/damage-resolution.js';
import { damageTargetOf } from '../modules/combat/damage-target.js';
import { applyEffectConditions } from '../modules/effects/effect-conditions.js';
import { mechanicalStateOf } from '../modules/shared/conditions.js';

const url = new URL(process.env.DATABASE_URL!);
assert.deepEqual([url.hostname, url.port, url.searchParams.get('schema')], ['127.0.0.1', '55439', 'smoke_cure_wounds']);
const [sentinela] = await prisma.$queryRaw<{ diretorio: string; esquema: string }[]>`
  SELECT current_setting('data_directory') AS diretorio, current_schema() AS esquema
`;
assert.deepEqual(sentinela, { diretorio: '/tmp/obsyrium-cura-pg', esquema: 'smoke_cure_wounds' });
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);

const usuarios: string[] = [];
const fichas: string[] = [];
let combateId: string | undefined;
try {
  async function conta(role: 'PLAYER' | 'MASTER') {
    const usuario = await prisma.user.create({ data: {
      username: 'patrono_' + randomUUID(), passwordHash: 'fixture', displayName: 'Fixture', role,
    } });
    usuarios.push(usuario.id);
    return usuario;
  }
  const mestre = await conta('MASTER');
  const token = signToken({ sub: mestre.id, username: mestre.username, displayName: mestre.displayName, role: mestre.role });
  async function personagem(subclass: string, level: number, hpTemp = 0) {
    const dono = await conta('PLAYER');
    const ficha = await prisma.character.create({ data: {
      userId: dono.id, name: subclass, hpCurrent: 25, hpMax: 25, hpTemp, charisma: 18,
      classes: [{ classKey: 'warlock', level, subclass }],
    } });
    fichas.push(ficha.id);
    return ficha;
  }
  const corruptor = await personagem('fiend', 3, 2);
  const arquifada = await personagem('archfey', 10);
  const abaixoDoMinimo = await personagem('archfey', 9);
  const combate = await prisma.combat.create({ data: {
    status: 'ACTIVE', turnSequence: 1, currentIndex: 0,
    combatants: { create: [
      { kind: 'CHARACTER', characterId: corruptor.id, ownerUserId: corruptor.userId, name: 'Corruptor', sideKey: 'players', initiative: 20 },
      { kind: 'CREATURE', name: 'Inimigo', sideKey: 'enemies', initiative: 10, hpCurrent: 7, hpMax: 7 },
      { kind: 'CREATURE', name: 'Aliado', sideKey: 'players', initiative: 5, hpCurrent: 1, hpMax: 7 },
    ] },
  }, include: { combatants: true } });
  combateId = combate.id;
  const inimigo = combate.combatants.find(unidade => unidade.name === 'Inimigo')!;
  const aliado = combate.combatants.find(unidade => unidade.name === 'Aliado')!;
  const autor = { kind: 'character' as const, id: corruptor.id };
  const lerBruxo = () => prisma.character.findUniqueOrThrow({ where: { id: corruptor.id } });
  const publicacoes = new Set<string>();
  const ferir = (alvo: string, dano: number, fonte: 'spell' | 'weapon-attack' = 'spell') =>
    prisma.$transaction(async db => resolveDamage(db, {
      eventId: randomUUID(), source: { kind: fonte, entity: autor },
      target: await damageTargetOf(db, { kind: 'combatant', id: alvo }),
      components: [{ type: 'Fogo', rawAmount: dano }], publications: publicacoes,
    }));
  await ferir(aliado.id, 1);
  await ferir(inimigo.id, 6);
  assert.equal((await lerBruxo()).hpTemp, 2);
  await ferir(inimigo.id, 1);
  assert.equal((await lerBruxo()).hpTemp, 7);
  assert.ok(publicacoes.has(corruptor.id));
  await prisma.character.update({ where: { id: corruptor.id }, data: { hpTemp: 0 } });
  await ferir(inimigo.id, 5, 'weapon-attack');
  assert.equal((await lerBruxo()).hpTemp, 0, 'Um alvo já a 0 PV não concede nova Bênção');
  await prisma.combatant.update({ where: { id: inimigo.id }, data: { hpCurrent: 1 } });
  await prisma.character.update({ where: { id: corruptor.id }, data: { hpTemp: 11 } });
  await ferir(inimigo.id, 1, 'weapon-attack');
  assert.equal((await lerBruxo()).hpTemp, 11, 'Conserva o saldo maior de PV temporários');

  async function condicao(fichaId: string, nome: 'charmed' | 'frightened') {
    const ficha = await prisma.character.findUniqueOrThrow({ where: { id: fichaId } });
    const resposta = await fetch('http://127.0.0.1:3309/api/mechanical/mutate', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity: { kind: 'character', id: fichaId }, operationId: randomUUID(),
        expectedVersion: ficha.version, action: 'apply', condition: nome }),
    });
    return { status: resposta.status, dados: await resposta.json() as { error?: string } };
  }
  const bloqueio = await condicao(arquifada.id, 'charmed');
  assert.equal(bloqueio.status, 409);
  assert.equal(bloqueio.dados.error, 'CONDITION_IMMUNE');
  assert.equal((await condicao(arquifada.id, 'frightened')).status, 200);
  assert.equal((await condicao(abaixoDoMinimo.id, 'charmed')).status, 200);
  await assert.rejects(() => prisma.$transaction(db => applyEffectConditions({
    id: randomUUID(), label: 'Encanto de fixture', visibility: 'private', conditions: ['charmed'],
    createdBy: mestre.id, sourceEntityKind: 'character', sourceEntityId: corruptor.id,
  }, { kind: 'character', id: arquifada.id }, db)), /imune a Enfeitiçado/);
  const estado = mechanicalStateOf((await prisma.character.findUniqueOrThrow({ where: { id: arquifada.id } })).mechanicalState);
  assert.ok(estado.conditions.some(item => item.condition === 'frightened'));
  assert.ok(!estado.conditions.some(item => item.condition === 'charmed'));
  console.log('Patronos: Bênção num alvo hostil a 0 PV e imunidade a Enfeitiçado por rota manual e efeitos aprovadas.');
} finally {
  if (combateId) await prisma.combat.delete({ where: { id: combateId } });
  await prisma.character.deleteMany({ where: { id: { in: fichas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

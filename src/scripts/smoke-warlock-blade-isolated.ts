import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { characterDerivedAttacks } from '../modules/characters/characters.dto.js';
import { economyOf, onTurnStart } from '../modules/shared/action-economy.js';
import { mechanicalStateOf } from '../modules/shared/conditions.js';
import { deathStateOf } from '../modules/shared/death.js';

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
interface Resposta {
  error?: string;
  replayed?: boolean;
  arma?: { nome: string } | null;
  formas?: { id: string }[];
}
try {
  async function conta(role: 'PLAYER' | 'MASTER') {
    const user = await prisma.user.create({ data: {
      username: 'lamina_' + randomUUID(), passwordHash: 'fixture', displayName: 'Fixture', role,
    } });
    usuarios.push(user.id);
    return { user, token: signToken({ sub: user.id, username: user.username, displayName: 'Fixture', role }) };
  }
  const bruxo = await conta('PLAYER');
  const outro = await conta('PLAYER');
  const mestre = await conta('MASTER');
  const original = await prisma.character.create({ data: {
    userId: bruxo.user.id, name: 'Bruxo', strength: 16, hpCurrent: 20, hpMax: 20, creationFinalized: true,
    classes: [{ classKey: 'warlock', level: 3, subclass: 'fiend' }],
    classState: { choices: { 'pact-boon': ['blade'] } },
    inventory: [{ id: 'escudo', name: 'Escudo', category: 'Escudo', slot: 'hand2' },
      { id: 'corda', name: 'Corda', category: 'Equipamento', slot: null }],
  } });
  fichas.push(original.id);
  const ficha = () => prisma.character.findUniqueOrThrow({ where: { id: original.id } });
  const alvo = await prisma.character.create({ data: {
    userId: outro.user.id, name: 'Alvo', hpCurrent: 50, hpMax: 50, creationFinalized: true,
  } });
  fichas.push(alvo.id);
  async function requisicao(token: string, rota: string, corpo?: unknown) {
    const resposta = await fetch('http://127.0.0.1:3309/api' + rota, {
      method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(corpo) : undefined,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    });
    return { status: resposta.status, dados: await resposta.json() as Resposta };
  }
  const rota = '/characters/me/features/warlock/blade';
  const versoes = async () => ({
    expectedVersion: (await ficha()).version,
    expectedCombatVersion: combateId ? (await prisma.combat.findUniqueOrThrow({ where: { id: combateId } })).version : null,
    operationId: randomUUID(),
  });
  const manifestar = async () => ({ ...await versoes(), acao: 'manifestar', forma: 'longsword', mao: 'hand1' });
  const opcoes = await requisicao(bruxo.token, rota);
  assert.ok(opcoes.dados.formas?.some(forma => forma.id === 'longsword'));
  assert.ok(!opcoes.dados.formas?.some(forma => forma.id === 'longbow'));
  assert.equal((await requisicao(outro.token, rota)).status, 403);
  assert.equal((await requisicao(outro.token, `/characters/${original.id}/features/warlock/blade`)).status, 403);
  const pedido = await manifestar();
  assert.equal((await requisicao(bruxo.token, rota, { ...pedido, forma: 'longbow' })).status, 400);
  assert.equal((await requisicao(bruxo.token, rota, { ...pedido, mao: 'hand2' })).dados.error, 'PACT_BLADE_HAND_OCCUPIED');
  const manifestada = await requisicao(bruxo.token, rota, pedido);
  assert.equal(manifestada.status, 200, JSON.stringify(manifestada.dados));
  assert.equal((await requisicao(bruxo.token, rota, pedido)).dados.replayed, true);
  assert.equal((await requisicao(bruxo.token, rota, { ...pedido, forma: 'dagger' })).dados.error, 'IDEMPOTENCY_KEY_REUSED');
  assert.deepEqual((await ficha()).inventory, original.inventory);
  const ataque = characterDerivedAttacks(await ficha()).find(item => item.armaPactuada);
  assert.equal(ataque?.attackBonus, 5);
  assert.equal(ataque?.damage.sides, 8);
  assert.equal((await requisicao(bruxo.token, '/characters/me/inventory/move', {
    itemInventoryId: 'corda', targetSlot: 'hand1',
  })).dados.error, 'PACT_BLADE_HAND_OCCUPIED');
  assert.equal((await requisicao(bruxo.token, rota, { ...await versoes(), acao: 'dispensar' })).status, 200);
  assert.ok(!characterDerivedAttacks(await ficha()).some(item => item.armaPactuada));

  await prisma.character.update({ where: { id: original.id }, data: {
    charisma: 8,
    classes: [{ classKey: 'warlock', level: 12, subclass: 'fiend' }],
    classState: { choices: {
      'pact-boon': ['blade'], 'eldritch-invocations-5': ['thirsting-blade'], 'eldritch-invocations-12': ['lifedrinker'],
    } },
    version: { increment: 1 },
  } });
  const combate = await prisma.combat.create({ data: {
    status: 'ACTIVE', turnSequence: 1, currentIndex: 1,
    spatialConfig: { mode: 'grid-2d', widthFeet: 40, heightFeet: 30, cellSizeFeet: 5 },
    combatants: { create: [
      { kind: 'CHARACTER', characterId: original.id, ownerUserId: bruxo.user.id, name: 'Bruxo', initiative: 20,
        spatialPosition: { xFeet: 5, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      { kind: 'CHARACTER', characterId: alvo.id, ownerUserId: outro.user.id, name: 'Alvo', initiative: 10,
        spatialPosition: { xFeet: 10, yFeet: 5 }, turnEconomy: onTurnStart(9) },
    ] },
  }, include: { combatants: true } });
  combateId = combate.id;
  const unidade = combate.combatants.find(item => item.characterId === original.id)!;
  const destino = combate.combatants.find(item => item.characterId === alvo.id)!;
  const operacao = async () => ({ combatId: combate.id,
    expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: combate.id } })).version, operationId: randomUUID(),
  });
  const economia = async () => economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: unidade.id } })).turnEconomy);
  assert.equal((await requisicao(bruxo.token, rota, await manifestar())).dados.error, 'FEATURE_OUT_OF_TURN');
  assert.equal((await requisicao(outro.token, '/combat/next-turn', await operacao())).status, 200);
  assert.equal((await requisicao(bruxo.token, rota, await manifestar())).status, 200);
  assert.equal((await economia()).actionsUsed, 1);
  const primeira = mechanicalStateOf((await ficha()).mechanicalState).armaDoPacto?.id;
  assert.equal((await requisicao(bruxo.token, rota, { ...await manifestar(), forma: 'dagger' })).status, 409);
  assert.equal(mechanicalStateOf((await ficha()).mechanicalState).armaDoPacto?.id, primeira);
  assert.equal((await requisicao(bruxo.token, '/combat/next-turn', await operacao())).status, 200);
  assert.equal((await requisicao(outro.token, '/combat/next-turn', await operacao())).status, 200);
  const ataques = characterDerivedAttacks(await ficha());
  assert.deepEqual(ataques.find(item => item.armaPactuada)?.extraDamages, [
    { count: 0, sides: 0, bonus: 1, type: 'Necrótico' },
  ]);
  assert.ok(!ataques.find(item => item.id === 'unarmed')?.extraDamages?.length);
  const resultado = await requisicao(bruxo.token, '/combat/attack', {
    ...await operacao(), attackerCombatantId: unidade.id, targetCombatantId: destino.id, attackId: `weapon:pacto:${primeira}`,
  });
  assert.equal(resultado.status, 200, JSON.stringify(resultado.dados));
  const acao = (await economia()).attackAction;
  assert.equal(acao?.attacksAllowed, 2);
  assert.equal(acao?.laminaSedenta, true);
  const continuacao = async (attackId: string) => requisicao(bruxo.token, '/combat/attack', {
    ...await operacao(), attackerCombatantId: unidade.id, targetCombatantId: destino.id, attackId,
    attackActionId: acao?.attackActionId,
  });
  assert.equal((await continuacao('unarmed')).dados.error, 'THIRSTING_BLADE_REQUIRED');
  assert.equal((await continuacao(`weapon:pacto:${primeira}`)).status, 200);
  assert.equal((await economia()).attackAction?.attacksMade, 2);
  assert.equal((await economia()).actionsUsed, 1);
  assert.equal((await continuacao(`weapon:pacto:${primeira}`)).status, 409);
  assert.equal((await requisicao(mestre.token, '/combat/hp', {
    combatantId: unidade.id, mode: 'damage', amount: 100,
  })).status, 200);
  const aguardando = await ficha();
  assert.equal(deathStateOf(aguardando.deathState).pending?.kind, 'instant-death');
  const confirmada = await requisicao(mestre.token, '/death/resolve', {
    entity: { kind: 'character', id: original.id }, decision: 'confirm-death',
    expectedVersion: aguardando.version, operationId: randomUUID(),
  });
  assert.equal(confirmada.status, 200, JSON.stringify(confirmada.dados));
  const morto = await ficha();
  assert.equal(deathStateOf(morto.deathState).dead, true);
  assert.equal(mechanicalStateOf(morto.mechanicalState).armaDoPacto, undefined);
  assert.deepEqual(morto.inventory, original.inventory);
  console.log('Pacto da Lâmina: permissões, forma, mão, proficiência, Ação, ataque, replay e desaparecimento na morte aprovados.');
} finally {
  if (combateId) await prisma.combat.delete({ where: { id: combateId } });
  await prisma.character.deleteMany({ where: { id: { in: fichas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

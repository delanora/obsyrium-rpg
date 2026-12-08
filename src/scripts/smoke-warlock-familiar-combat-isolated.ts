import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { economyOf, onTurnStart } from '../modules/shared/action-economy.js';
import { mechanicalStateOf } from '../modules/shared/conditions.js';
import { deathStateOf } from '../modules/shared/death.js';
import { FORMAS_NO_COMBATE } from '../modules/combat/familiar-statblocks.js';
import { FORMAS_FAMILIAR } from '../modules/shared/warlock-familiar.js';

const url = new URL(process.env.DATABASE_URL!);
assert.deepEqual([url.hostname, url.port, url.searchParams.get('schema')], ['127.0.0.1', '55439', 'smoke_cure_wounds']);
const [sentinela] = await prisma.$queryRaw<{ diretorio: string; esquema: string }[]>`
  SELECT current_setting('data_directory') AS diretorio, current_schema() AS esquema
`;
assert.deepEqual(sentinela, { diretorio: '/tmp/obsyrium-cura-pg', esquema: 'smoke_cure_wounds' });
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
assert.deepEqual(Object.keys(FORMAS_NO_COMBATE).sort(), Object.keys(FORMAS_FAMILIAR).sort());

const usuarios: string[] = [];
const fichas: string[] = [];
let combateId: string | undefined;

try {
  async function conta(role: 'PLAYER' | 'MASTER', displayName: string) {
    const usuario = await prisma.user.create({ data: {
      username: 'familiar_' + randomUUID(), passwordHash: 'fixture', displayName, role,
    } });
    usuarios.push(usuario.id);
    return { usuario, token: signToken({ sub: usuario.id, username: usuario.username, displayName, role }) };
  }
  const bruxo = await conta('PLAYER', 'Bruxo');
  const outro = await conta('PLAYER', 'Outro jogador');
  const mestre = await conta('MASTER', 'Mestre');
  const vinculo = { id: randomUUID(), manifestacao: randomUUID(), forma: 'pseudodragon', natureza: 'fey' };
  const ficha = await prisma.character.create({ data: {
    userId: bruxo.usuario.id, name: 'Bruxo teste', hpCurrent: 25, hpMax: 25, charisma: 18,
    classes: [{ classKey: 'warlock', level: 3, subclass: 'archfey' }],
    classState: { choices: { 'pact-boon': ['chain'] } },
    mechanicalState: { familiarDoBruxo: vinculo },
  } });
  fichas.push(ficha.id);
  const alvo = await prisma.character.create({ data: {
    userId: outro.usuario.id, name: 'Alvo teste', hpCurrent: 50, hpMax: 50,
  } });
  fichas.push(alvo.id);
  const combate = await prisma.combat.create({ data: {
    status: 'ACTIVE', turnSequence: 1, currentIndex: 0,
    spatialConfig: { mode: 'grid-2d', widthFeet: 60, heightFeet: 35, cellSizeFeet: 5 },
    combatants: { create: [
      { kind: 'CHARACTER', name: ficha.name, characterId: ficha.id, ownerUserId: bruxo.usuario.id,
        initiative: 30, spatialPosition: { xFeet: 5, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      { kind: 'CHARACTER', name: alvo.name, characterId: alvo.id, ownerUserId: outro.usuario.id,
        initiative: 1, spatialPosition: { xFeet: 15, yFeet: 5 }, turnEconomy: onTurnStart(9) },
    ] },
  }, include: { combatants: true } });
  combateId = combate.id;
  const unidadeBruxo = combate.combatants.find(unidade => unidade.characterId === ficha.id)!;
  const unidadeAlvo = combate.combatants.find(unidade => unidade.characterId === alvo.id)!;
  const baseline = () => prisma.combat.findUniqueOrThrow({ where: { id: combate.id } });
  const operacao = async () => ({ combatId: combate.id, expectedVersion: (await baseline()).version, operationId: randomUUID() });
  const http = async (token: string, path: string, body: unknown = {}) => {
    const rota = path.startsWith('/characters/') ? path : '/combat' + path;
    const resposta = await fetch('http://127.0.0.1:3309/api' + rota, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: resposta.status, data: await resposta.json() as Record<string, unknown> };
  };
  const entrada = { ...await operacao(), familiar: { fichaId: ficha.id, position: { xFeet: 10, yFeet: 5 } } };
  assert.equal((await http(bruxo.token, '/participants/add', entrada)).status, 403);
  const bloqueado = await http(mestre.token, '/participants/add', {
    ...entrada, familiar: { fichaId: ficha.id, position: { xFeet: 5, yFeet: 5 } },
  });
  assert.equal(bloqueado.data.error, 'SPATIAL_POSITION_OCCUPIED');
  const adicionado = await http(mestre.token, '/participants/add', entrada);
  assert.equal(adicionado.status, 200, JSON.stringify(adicionado.data));
  assert.equal((await http(mestre.token, '/participants/add', entrada)).status, 200);
  assert.equal((await http(mestre.token, '/participants/add', { ...entrada, ...await operacao() })).status, 409);
  const familiar = await prisma.combatant.findFirstOrThrow({
    where: { combatId: combate.id, ownerUserId: bruxo.usuario.id, kind: 'CREATURE' },
  });
  assert.equal(familiar.hpMax, 7);
  assert.equal(familiar.armorClass, 13);
  assert.equal(familiar.initiative, null);
  assert.equal((await http(outro.token, `/familiar/${familiar.id}/initiative`)).status, 403);
  assert.equal((await http(bruxo.token, `/familiar/${unidadeBruxo.id}/initiative`)).status, 403);
  assert.equal((await http(bruxo.token, `/initiative/${familiar.id}`)).status, 403);
  assert.equal((await http(bruxo.token, `/familiar/${familiar.id}/initiative`)).status, 200);
  assert.equal((await http(bruxo.token, `/familiar/${familiar.id}/initiative`)).status, 409);

  const ataque = { ...await operacao(), attackId: 'bite', targetCombatantId: unidadeAlvo.id };
  const ler = (id: string) => prisma.combatant.findUniqueOrThrow({ where: { id } });
  assert.equal((await http(bruxo.token, '/attack', { ...ataque, attackerCombatantId: familiar.id })).status, 404);
  const concedido = { ...ataque, familiarId: familiar.id, bruxoId: unidadeBruxo.id };
  assert.equal((await http(outro.token, '/familiar/attack', concedido)).status, 403);
  assert.equal((await http(bruxo.token, '/familiar/attack', { ...concedido, attackId: 'desconhecido' })).status, 404);
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 0);
  const rolagem = await http(bruxo.token, '/familiar/attack', concedido);
  assert.equal(rolagem.status, 200, JSON.stringify(rolagem.data));
  const replay = await http(bruxo.token, '/familiar/attack', concedido);
  assert.equal(replay.data.replayed, true);
  assert.deepEqual(replay.data.result, rolagem.data.result);
  const economia = economyOf((await ler(unidadeBruxo.id)).turnEconomy);
  assert.equal(economia.actionsUsed, 1);
  assert.equal(economia.bonusActionUsed, false);
  assert.equal(economia.attackAction?.attacksMade, 1);
  assert.equal(economyOf((await ler(familiar.id)).turnEconomy).reactionAvailable, false);
  assert.equal((await http(mestre.token, '/familiar/attack', { ...concedido, ...await operacao() })).status, 409);
  assert.equal((await http(bruxo.token, '/next-turn', await operacao())).status, 200);
  const { combatId: _combatId, ...chaveMovimento } = await operacao();
  const mover = { ...chaveMovimento, combatantId: familiar.id, path: [{ xFeet: 10, yFeet: 7.5 }] };
  assert.equal((await http(outro.token, `/${combate.id}/spatial/movement`, mover)).status, 403);
  const movimento = await http(bruxo.token, `/${combate.id}/spatial/movement`, mover);
  assert.equal(movimento.status, 200, JSON.stringify(movimento.data));
  assert.deepEqual((await ler(familiar.id)).spatialPosition, { xFeet: 10, yFeet: 7.5 });
  assert.equal((await http(mestre.token, '/hp', { combatantId: familiar.id, mode: 'damage', amount: 2 })).status, 200);
  const vinculoAtual = async () => mechanicalStateOf((await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } })).mechanicalState).familiarDoBruxo;
  assert.equal((await vinculoAtual())?.pv, 5);
  const presenca = async (acao: 'recolher' | 'trazer' | 'dispensar', posicao?: { xFeet: number; yFeet: number }) =>
    ({ ...await operacao(), bruxoId: unidadeBruxo.id, acao, posicao });
  assert.equal((await http(bruxo.token, '/familiar/presence', await presenca('recolher'))).data.error, 'FEATURE_OUT_OF_TURN');
  assert.equal((await http(bruxo.token, '/next-turn', await operacao())).status, 200);
  assert.equal((await http(outro.token, '/next-turn', await operacao())).status, 200);
  const recolher = await presenca('recolher');
  assert.equal((await http(outro.token, '/familiar/presence', recolher)).status, 403);
  assert.equal((await http(bruxo.token, '/familiar/presence', recolher)).status, 200);
  assert.equal((await http(bruxo.token, '/familiar/presence', recolher)).data.replayed, true);
  const guardado = await ler(familiar.id);
  assert.equal(guardado.spatialPosition, null);
  assert.equal((await vinculoAtual())?.recolhido, true);
  assert.equal(deathStateOf(guardado.deathState).dead, false);
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 1);
  assert.equal((await http(mestre.token, '/participants/add', { ...entrada, ...await operacao() })).status, 409);
  assert.equal((await http(bruxo.token, '/next-turn', await operacao())).status, 200);
  assert.equal((await http(outro.token, '/next-turn', await operacao())).status, 200);
  assert.equal((await http(bruxo.token, '/familiar/presence', await presenca('trazer', { xFeet: 50, yFeet: 5 }))).data.error, 'TARGET_OUT_OF_RANGE');
  assert.equal((await http(bruxo.token, '/familiar/presence', await presenca('trazer', { xFeet: 5, yFeet: 5 }))).data.error, 'SPATIAL_POSITION_OCCUPIED');
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 0);
  const retorno = await http(bruxo.token, '/familiar/presence', await presenca('trazer', { xFeet: 10, yFeet: 5 }));
  assert.equal(retorno.status, 200, JSON.stringify(retorno.data));
  const retornou = await ler(familiar.id);
  assert.equal(retornou.initiative, guardado.initiative);
  assert.deepEqual(retornou.turnEconomy, guardado.turnEconomy);
  assert.equal(retornou.hpCurrent, 5);
  assert.equal((await vinculoAtual())?.recolhido, undefined);
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 1);
  assert.equal((await http(mestre.token, '/hp', { combatantId: familiar.id, mode: 'damage', amount: 5 })).status, 200);
  const dissipado = await ler(familiar.id);
  assert.equal(deathStateOf(dissipado.deathState).dead, true);
  assert.equal(dissipado.spatialPosition, null);
  assert.equal((await vinculoAtual())?.perdido, true);
  assert.equal((await http(mestre.token, '/participants/add', { ...entrada, ...await operacao() })).status, 409);
  await prisma.character.update({ where: { id: ficha.id }, data: {
    mechanicalState: { familiarDoBruxo: { ...vinculo, manifestacao: randomUUID(), pv: 5 } },
    version: { increment: 1 },
  } });
  assert.equal((await http(mestre.token, '/participants/add', { ...entrada, ...await operacao() })).status, 200);
  const segundaUnidade = await prisma.combatant.findFirstOrThrow({
    where: { combatId: combate.id, ownerUserId: bruxo.usuario.id, kind: 'CREATURE', id: { not: familiar.id } },
  });
  const dispensar = { ...await presenca('dispensar'), confirmarDispensa: true };
  assert.equal((await http(bruxo.token, '/familiar/presence', dispensar)).status, 409);
  assert.ok(await vinculoAtual());
  assert.equal((await http(bruxo.token, '/next-turn', await operacao())).status, 200);
  assert.equal((await http(outro.token, '/next-turn', await operacao())).status, 200);
  const semConfirmacao = await presenca('dispensar');
  assert.equal((await http(bruxo.token, '/familiar/presence', semConfirmacao)).status, 400);
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 0);
  const confirmada = { ...semConfirmacao, confirmarDispensa: true };
  assert.equal((await http(outro.token, '/familiar/presence', confirmada)).status, 403);
  const liberado = await http(bruxo.token, '/familiar/presence', confirmada);
  assert.equal(liberado.status, 200, JSON.stringify(liberado.data));
  assert.equal((await http(bruxo.token, '/familiar/presence', confirmada)).data.replayed, true);
  assert.equal(await vinculoAtual(), undefined);
  assert.equal(economyOf((await ler(unidadeBruxo.id)).turnEconomy).actionsUsed, 1);
  const registroLiberado = await ler(segundaUnidade.id);
  assert.equal(registroLiberado.spatialPosition, null);
  assert.equal(mechanicalStateOf(registroLiberado.mechanicalState).familiarNoCombate?.recolhido, true);
  assert.equal((await http(mestre.token, '/participants/add', { ...entrada, ...await operacao() })).status, 409);
  await prisma.combat.update({ where: { id: combate.id }, data: { status: 'ENDED' } });
  const novaFicha = await prisma.character.update({ where: { id: ficha.id }, data: {
    mechanicalState: { familiarDoBruxo: { ...vinculo, id: randomUUID(), manifestacao: randomUUID(), pv: 5 } },
    version: { increment: 1 },
  } });
  const rota = '/features/warlock/familiar/presence';
  const naFicha = { expectedVersion: novaFicha.version, operationId: randomUUID(), acao: 'recolher' };
  const recolhidoNaFicha = await http(bruxo.token, '/characters/me' + rota, naFicha);
  assert.equal(recolhidoNaFicha.status, 200, JSON.stringify(recolhidoNaFicha.data));
  assert.equal((await http(bruxo.token, '/characters/me' + rota, naFicha)).data.replayed, true);
  const naExploracao = { expectedVersion: novaFicha.version + 1, operationId: randomUUID(), acao: 'trazer', localConfirmado: true };
  assert.equal((await http(bruxo.token, '/characters/me' + rota, naExploracao)).status, 403);
  assert.equal((await http(mestre.token, '/characters/' + ficha.id + rota, naExploracao)).status, 200);
  assert.equal((await vinculoAtual())?.pv, 5);
  assert.equal((await vinculoAtual())?.recolhido, undefined);
  const recolherNovamente = { ...naFicha, expectedVersion: novaFicha.version + 2, operationId: randomUUID() };
  assert.equal((await http(bruxo.token, '/characters/me' + rota, recolherNovamente)).status, 200);
  const naDimensao = { expectedVersion: novaFicha.version + 3, operationId: randomUUID(), acao: 'dispensar' };
  assert.equal((await http(bruxo.token, '/characters/me' + rota, naDimensao)).status, 400);
  const dispensaExploracao = { ...naDimensao, confirmarDispensa: true };
  const dispensado = await http(bruxo.token, '/characters/me' + rota, dispensaExploracao);
  assert.equal(dispensado.status, 200, JSON.stringify(dispensado.data));
  assert.equal(dispensado.data.dispensado, true);
  assert.equal((await http(bruxo.token, '/characters/me' + rota, dispensaExploracao)).data.replayed, true);
  assert.equal(await vinculoAtual(), undefined);
  assert.equal((await http(mestre.token, '/characters/' + ficha.id + rota, {
    ...naExploracao, expectedVersion: novaFicha.version + 4, operationId: randomUUID(),
  })).data.error, 'CHAIN_FAMILIAR_UNAVAILABLE');
  console.log('Familiar da Corrente: iniciativa, controle, Reação, presença, dispensa definitiva, PV e replay aprovados.');
} finally {
  if (combateId) await prisma.combat.delete({ where: { id: combateId } });
  await prisma.character.deleteMany({ where: { id: { in: fichas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

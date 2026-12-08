import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { economyOf, onTurnStart } from '../modules/shared/action-economy.js';
import { seedSpellRepertoire } from './spell-slot-fixtures.js';

interface RespostaDeProva {
  error?: string;
  replayed?: boolean;
  familiarParaToque?: { id: string };
  cast?: { id: string; resolution: { abilityModifier: number } };
  intent?: { id: string; viaFamiliar?: boolean; requiredConfirmations: string[] };
}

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
      username: 'toque_familiar_' + randomUUID(), passwordHash: 'fixture', displayName: 'Fixture', role,
    } });
    usuarios.push(usuario.id);
    return { usuario, token: signToken({ sub: usuario.id, username: usuario.username, displayName: 'Fixture', role }) };
  }

  const dono = await conta('PLAYER');
  const outro = await conta('PLAYER');
  const mestre = await conta('MASTER');
  const vinculo = { id: randomUUID(), manifestacao: randomUUID(), forma: 'pseudodragon', natureza: 'fey' };
  const bruxo = await prisma.character.create({ data: {
    userId: dono.usuario.id, name: 'Bruxo fixture', hpCurrent: 20, hpMax: 20, charisma: 18, wisdom: 16,
    classes: [{ classKey: 'warlock', level: 3, subclass: 'archfey' }, { classKey: 'cleric', level: 3 }],
    classState: { choices: { 'pact-boon': ['chain'] } }, mechanicalState: { familiarDoBruxo: vinculo },
  } });
  fichas.push(bruxo.id);
  const alvo = await prisma.character.create({ data: {
    userId: outro.usuario.id, name: 'Alvo fixture', hpCurrent: 1, hpMax: 100,
  } });
  fichas.push(alvo.id);
  await seedSpellRepertoire({ characterId: bruxo.id, classKey: 'cleric', spellIds: ['cure-wounds', 'healing-word'] });
  const grid = { mode: 'grid-2d', widthFeet: 135, heightFeet: 35, cellSizeFeet: 5 };
  const combate = await prisma.combat.create({ data: {
    status: 'ACTIVE', turnSequence: 1, currentIndex: 0, spatialConfig: grid,
    combatants: { create: [
      { kind: 'CHARACTER', characterId: bruxo.id, ownerUserId: dono.usuario.id, name: bruxo.name, initiative: 20,
        spatialPosition: { xFeet: 5, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      { kind: 'CHARACTER', characterId: alvo.id, ownerUserId: outro.usuario.id, name: alvo.name, initiative: 10,
        spatialPosition: { xFeet: 105, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      { kind: 'CREATURE', ownerUserId: dono.usuario.id, name: 'Familiar fixture', initiative: 3,
        spatialPosition: { xFeet: 110, yFeet: 5 }, hpCurrent: 7, hpMax: 7, turnEconomy: onTurnStart(4.5),
        mechanicalState: { familiarNoCombate: { ...vinculo, fichaId: bruxo.id } } },
    ] },
  }, include: { combatants: true } });
  combateId = combate.id;
  const familiar = combate.combatants.find(unidade => unidade.kind === 'CREATURE')!;
  const unidadeBruxo = combate.combatants.find(unidade => unidade.characterId === bruxo.id)!;
  async function requisicao(token: string, rota: string, corpo?: unknown) {
    const resposta = await fetch('http://127.0.0.1:3309/api/spells' + rota, {
      method: corpo ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: resposta.status, dados: await resposta.json() as RespostaDeProva };
  }
  const pedido = () => ({
    operationId: randomUUID(), spellId: 'cure-wounds', caster: { kind: 'character', id: bruxo.id },
    targets: [{ kind: 'character', id: alvo.id }], castingResource: { kind: 'spell-slot', level: 1 },
    familiarId: familiar.id,
  });
  const lancar = (corpo: ReturnType<typeof pedido>, token = dono.token) => requisicao(token, '/cast', corpo);
  const lerEconomia = async (id: string) => economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id } })).turnEconomy);
  const colocar = (xFeet: number, yFeet: number) => prisma.combatant.update({
    where: { id: familiar.id }, data: { spatialPosition: { xFeet, yFeet } },
  });
  const ficha = () => prisma.character.findUniqueOrThrow({ where: { id: bruxo.id } });
  const antes = await ficha();
  const remoto = pedido();
  assert.equal((await lancar(remoto, outro.token)).status, 403);
  assert.equal((await lancar(remoto)).dados.error, 'SPELL_FAMILIAR_OUT_OF_RANGE');
  assert.equal((await lancar({ ...pedido(), familiarId: randomUUID() })).dados.error, 'SPELL_FAMILIAR_UNAVAILABLE');
  assert.equal((await lancar({ ...pedido(), spellId: 'healing-word' })).dados.error, 'SPELL_FAMILIAR_UNAVAILABLE');
  await colocar(95, 5);
  assert.equal((await lancar(pedido())).dados.error, 'SPELL_TARGET_OUT_OF_RANGE');
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, true);
  assert.equal((await ficha()).version, antes.version);
  await colocar(105, 10);
  const opcoes = await requisicao(dono.token, `/cast-options/${bruxo.id}/cure-wounds`);
  assert.equal(opcoes.dados.familiarParaToque?.id, familiar.id);
  const conjuracao = pedido();
  const resultado = await lancar(conjuracao);
  assert.equal(resultado.status, 201, JSON.stringify(resultado.dados));
  assert.ok(resultado.dados.cast);
  assert.equal(resultado.dados.cast.resolution.abilityModifier, 3);
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, false);
  assert.equal((await lerEconomia(unidadeBruxo.id)).actionsUsed, 1);
  assert.equal((await lancar(conjuracao)).dados.replayed, true);
  const salvo = await prisma.spellCast.findUniqueOrThrow({ where: { id: resultado.dados.cast.id } });
  assert.equal((salvo.targetingSnapshot as { familiarId: string }).familiarId, familiar.id);
  const usos = (await ficha()).spells as { slotsUsed: Record<string, number>; pactMagic: { used: number } };
  assert.deepEqual(usos.slotsUsed, { '1': 1 });
  assert.equal(usos.pactMagic.used, 0);
  assert.equal((await lancar(pedido())).dados.error, 'SPELL_FAMILIAR_UNAVAILABLE');

  await prisma.combat.update({ where: { id: combate.id }, data: { turnSequence: 2, spatialConfig: { mode: 'assisted' } } });
  await prisma.combatant.updateMany({ where: { id: { in: [unidadeBruxo.id, familiar.id] } }, data: { turnEconomy: onTurnStart(9) } });
  const assistida = await lancar(pedido());
  assert.equal(assistida.status, 202, JSON.stringify(assistida.dados));
  assert.ok(assistida.dados.intent);
  assert.equal(assistida.dados.intent.viaFamiliar, true);
  assert.deepEqual(new Set(assistida.dados.intent.requiredConfirmations), new Set(['range', 'clearPath', 'familiarRange']));
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, true);
  const rota = `/intents/${assistida.dados.intent.id}/approve`;
  const confirmacao = { withinRange: true, clearPath: true };
  assert.equal((await requisicao(mestre.token, rota, { spatialConfirmation: confirmacao })).status, 400);
  const confirmacaoCompleta = { spatialConfirmation: { ...confirmacao, familiarRange: true } };
  await prisma.combat.update({ where: { id: combate.id }, data: { turnSequence: 3 } });
  assert.equal((await requisicao(mestre.token, rota, confirmacaoCompleta)).dados.error, 'SPELL_CAST_OUT_OF_TURN');
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, true);
  const paraCancelar = await lancar(pedido());
  assert.equal(paraCancelar.status, 202);
  assert.ok(paraCancelar.dados.intent);
  const rotaCancelada = `/intents/${paraCancelar.dados.intent.id}`;
  assert.equal((await requisicao(dono.token, rotaCancelada + '/cancel', {})).status, 200);
  assert.equal((await requisicao(mestre.token, rotaCancelada + '/approve', confirmacaoCompleta)).dados.cast, undefined);
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, true);
  const novoPedido = await lancar(pedido());
  assert.equal(novoPedido.status, 202, JSON.stringify(novoPedido.dados));
  assert.ok(novoPedido.dados.intent);
  const aprovar = () => requisicao(mestre.token, `/intents/${novoPedido.dados.intent!.id}/approve`, confirmacaoCompleta);
  const aprovacoes = await Promise.all([aprovar(), aprovar()]);
  assert.deepEqual(aprovacoes.map(aprovacao => aprovacao.status).sort(), [200, 201]);
  assert.equal(aprovacoes[0].dados.cast?.id, aprovacoes[1].dados.cast?.id);
  assert.equal(await prisma.spellCast.count({ where: { casterEntityId: bruxo.id } }), 2);
  assert.equal((await lerEconomia(familiar.id)).reactionAvailable, false);
  console.log('Toque via familiar: autoridade, alcance, fonte multiclasse, Reação, adjudicação, cancelamento e concorrência aprovados.');
} finally {
  await prisma.spellCastIntent.deleteMany({ where: { casterEntityId: { in: fichas } } });
  await prisma.spellCast.deleteMany({ where: { casterEntityId: { in: fichas } } });
  if (combateId) await prisma.combat.delete({ where: { id: combateId } });
  await prisma.character.deleteMany({ where: { id: { in: fichas } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  assert.equal(await prisma.user.count(), 0);
  assert.equal(await prisma.combat.count(), 0);
  await prisma.$disconnect();
}

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { createApp } from '../http/app.js';
import { signToken } from '../lib/jwt.js';
import { finalizeInitiative, loadCombatById, nextTurn, resolveAttack, rollInitiative } from '../modules/combat/combat.service.js';
import { aplicarSobrevivente } from '../modules/combat/fighter-turn.js';
import { deriveAttackActionLimit, economyOf, grantActionSurge, onTurnStart, recordAttack } from '../modules/shared/action-economy.js';
import { asiLevelsFor, computeMulticlassAdjustments, featureChoiceInfo, findSubclass, getClassDefinition, normalizeClassState, pendingFeatureChoices, restoreLongRestResources, restoreShortRestResources } from '../modules/shared/classes.js';
import { halfProficiencyForAbility } from '../modules/shared/dnd5e.js';
import { rollDice } from '../modules/shared/dice.js';
import { deriveWeaponAttacks, type WeaponInventoryItem } from '../modules/shared/weapon-attacks.js';
import { itemDetailsSchema } from '../modules/shared/item-details.js';
import { setBroadcaster } from '../realtime/hub.js';
import { ferramentaEstudanteDaGuerra, perfilSuperioridade } from '../modules/shared/battle-master.js';
import { validateSpellbook } from '../modules/shared/spells/spellbook.js';
import { eldritchKnightUnrestrictedLimit } from '../modules/shared/spells/class-lists.js';
import { thirdCasterSpellcastingLimits } from '../modules/shared/spells/class-tables.js';
import { alvosDeObservacao, conhecerInimigo, conhecerInimigoSchema } from '../modules/characters/know-your-enemy.service.js';
import { levelDownSchema, levelUpSchema } from '../modules/characters/characters.schema.js';
import { levelDownCharacter, levelUpDraft, setClassSpellbook } from '../modules/characters/characters.service.js';
import { usarCargaArcana } from '../modules/combat/arcane-charge.service.js';
import { fintar, reunir } from '../modules/combat/battle-master-maneuvers.service.js';
import { useActionSurge } from '../modules/characters/action-surge.service.js';
import { executarVinculo, opcoesVinculo } from '../modules/characters/weapon-bond.service.js';
import { rollTableDice } from '../modules/dice/dice.service.js';
import { attackSchema } from '../modules/combat/combat.schema.js';
import { resolvePendingEffectSave } from '../modules/effects/hold-person.service.js';
import { endEffectsSourcedByEntity } from '../modules/effects/effect-lifecycle.js';
import { decideEffectSaveInspiration } from '../modules/effects/save-inspiration.js';
import { concessoesArcanas } from '../modules/shared/spells/eldritch-knight-repertoire.js';
import { cardsProtecao, decidirProtecao } from '../modules/combat/protection.service.js';
import { resolveAttackDamageSpell } from '../modules/spells/execution/attack-damage-resolution.js';
import { SPELL_EXECUTION_DEFINITIONS } from '../modules/spells/execution/spell-execution-registry.js';
import { FIRE_BOLT_DEFINITION } from '../modules/spells/execution/damage-cantrips.js';
import { magicProtectionCheckpoint } from '../modules/spells/execution/magic-inspiration-checkpoint.js';
import { abrirSalvaguardaDeManobra, ataqueProvocado } from '../modules/combat/manobra-save.js';
import { loadEntity, mutateMechanicalState } from '../modules/mechanical/mechanical.service.js';
import { parseSpellResolutionSnapshot } from '../modules/spells/execution/spell-resolution-snapshot.js';
import { bonusCaPassosEvasivos } from '../modules/combat/spatial/evasive-footwork.js';
import { commitVoluntaryMovement } from '../modules/combat/spatial/spatial-movement.service.js';
import { declineOpportunity, reactionOpportunitiesForCombat, resolveOpportunityAttack } from '../modules/combat/spatial/opportunity-attack.service.js';
import { legendaryUseSchema } from '../modules/combat/combat.schema.js';
import { useLegendaryAction } from '../modules/combat/legendary.service.js';
import { decideWeaponInspiration } from '../modules/combat/weapon-inspiration.service.js';
import { armaVinculadaNoChao, objetosDoCombate, recuperarObjetoDerrubado } from '../modules/combat/disarming-attack.js';
import { comandar } from '../modules/combat/commanders-strike.js';
import { distribuirAparar } from '../modules/combat/parry.js';
import { decideValor } from '../modules/combat/valor-inspiration.js';
import { resolutionRequestsForCombat } from '../modules/combat/resolution-requests.js';
import { pendingWeaponOperation, weaponCheckpoint } from '../modules/combat/weapon-inspiration.js';

const repertorioArcano = (classLevel: number, magias: string[]) => validateSpellbook({
  classKey: 'fighter',
  className: 'Cavaleiro Arcano',
  subclassId: 'eldritch-knight',
  classLevel,
  preparedCount: null,
}, magias.map(key => ({ key, prepared: false }))).error;
const repertorioInicial = ['mage-hand', 'minor-illusion', 'shield', 'magic-missile', 'find-familiar'];
assert.equal(repertorioArcano(3, repertorioInicial), null);
assert.match(repertorioArcano(3, [...repertorioInicial.slice(0, -2), 'disguise-self', 'find-familiar'])!, /outras escolas/);
assert.match(repertorioArcano(3, ['healing-word'])!, /lista de magias de Mago/);
assert.match(repertorioArcano(3, ['fireball'])!, /acima do máximo/);
assert.match(repertorioArcano(9, ['mage-hand', 'minor-illusion', 'message'])!, /2 truque/);
assert.equal(repertorioArcano(10, ['mage-hand', 'minor-illusion', 'message']), null);
for (const [nivel, livres] of [[2,0],[3,1],[7,1],[8,2],[9,2],[14,3],[15,3],[19,3],[20,4]]) {
  assert.equal(eldritchKnightUnrestrictedLimit(nivel), livres);
}
const livres = ['find-familiar', 'disguise-self', 'silent-image', 'feather-fall'];
assert.equal(repertorioArcano(9, livres.slice(0, 2)), null);
assert.match(repertorioArcano(13, livres.slice(0, 3))!, /outras escolas/);
assert.equal(repertorioArcano(15, livres.slice(0, 3)), null);
assert.match(repertorioArcano(19, livres)!, /outras escolas/);
assert.equal(repertorioArcano(20, livres), null);
assert.equal(thirdCasterSpellcastingLimits('eldritch-knight', 3).spellsKnown, 3);
assert.equal(thirdCasterSpellcastingLimits('eldritch-knight', 20).spellsKnown, 13);
assert.deepEqual(concessoesArcanas(20).filter(concessao => concessao.livre).map(concessao => concessao.nivel), [3, 8, 14, 20]);

const campeao = (level: number) => ({ classKey: 'fighter', subclass: 'champion', level });
const mestreDaBatalha = (level: number) => ({ classKey: 'fighter', subclass: 'battle-master', level });
const guerreiro = getClassDefinition('fighter')!;
assert.deepEqual(asiLevelsFor('fighter'), [4, 6, 8, 12, 14, 16, 19]);
for (const id of ['champion', 'battle-master', 'eldritch-knight'])
  assert.equal(findSubclass(guerreiro, id)?.id, id);
const magiasPorNivel = [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13];
for (let nivel = 1; nivel <= 20; nivel += 1) {
  const ataques = nivel >= 20 ? 4 : nivel >= 11 ? 3 : nivel >= 5 ? 2 : 1;
  const indomavel = nivel >= 17 ? 3 : nivel >= 13 ? 2 : nivel >= 9 ? 1 : 0;
  const dados = nivel >= 15 ? 6 : nivel >= 7 ? 5 : nivel >= 3 ? 4 : 0;
  const faces = nivel >= 18 ? 12 : nivel >= 10 ? 10 : nivel >= 3 ? 8 : 0;
  const conhecidas = nivel >= 15 ? 9 : nivel >= 10 ? 7 : nivel >= 7 ? 5 : nivel >= 3 ? 3 : 0;
  for (const subclass of ['champion', 'battle-master', 'eldritch-knight']) {
    const classes = [{ classKey: 'fighter', subclass, level: nivel }];
    const { resources, critThreshold } = computeMulticlassAdjustments(classes, normalizeClassState({}));
    const maximo = (id: string) => resources.find(recurso => recurso.id === id)?.max ?? 0;
    assert.equal(deriveAttackActionLimit(classes), ataques);
    assert.equal(maximo('indomitable'), indomavel);
    assert.equal(maximo('action-surge'), nivel >= 17 ? 2 : nivel >= 2 ? 1 : 0);
    assert.equal(maximo('second-wind'), 1);
    assert.equal(critThreshold, subclass === 'champion' && nivel >= 3 ? (nivel >= 15 ? 18 : 19) : null);
    assert.equal(maximo('superiority-dice'), subclass === 'battle-master' ? dados : 0);
    assert.equal(perfilSuperioridade(classes, { strength: 16, dexterity: 14 }, nivel)?.faces ?? 0,
      subclass === 'battle-master' ? faces : 0);
  }
  const escolhas = featureChoiceInfo(guerreiro, {}, 'battle-master')
    .filter(escolha => escolha.level <= nivel &&
      (escolha.featureId === 'maneuvers' || escolha.featureId.startsWith('maneuvers-')));
  assert.equal(escolhas.reduce((total, escolha) => total + escolha.count, 0), conhecidas);
  const arcano = thirdCasterSpellcastingLimits('eldritch-knight', nivel);
  assert.equal(arcano.cantripsKnown, nivel >= 10 ? 3 : nivel >= 3 ? 2 : 0);
  assert.equal(arcano.spellsKnown, magiasPorNivel[nivel - 1]);
}
console.log('Progressão do Guerreiro: 20 níveis, três arquétipos e sete incrementos de atributo aprovados.');
for (const [nivel, faces, maximo] of [[3, 8, 4], [7, 8, 5], [10, 10, 5], [15, 10, 6], [18, 12, 6]]) {
  const classes = [mestreDaBatalha(nivel)];
  assert.equal(perfilSuperioridade(classes, { strength: 16, dexterity: 14 }, nivel)?.faces, faces);
  assert.equal(computeMulticlassAdjustments(classes, normalizeClassState({})).resources.find(r => r.id === 'superiority-dice')?.max, maximo);
}
assert.equal(perfilSuperioridade([mestreDaBatalha(3)], { strength: 16, dexterity: 14 }, 5, 'dexterity')?.cd, 13);
assert.equal(ferramentaEstudanteDaGuerra([mestreDaBatalha(3)], { choices: { 'student-of-war': ['carpenter'] } }), 'carpenter-tools');
assert.equal(ferramentaEstudanteDaGuerra([campeao(3)], { choices: { 'student-of-war': ['carpenter'] } }), null);
const novasManobras = pendingFeatureChoices(getClassDefinition('fighter')!, 7,
  { maneuvers: ['rally', 'parry', 'trip-attack'] }, 'battle-master').find(item => item.featureId === 'maneuvers-7');
assert.ok(novasManobras && novasManobras.options.every(opcao => !['rally', 'parry', 'trip-attack'].includes(opcao.key)));
const ajustes = (nivel: number) => computeMulticlassAdjustments([campeao(nivel)], normalizeClassState({}));
for (const [nivel, limite] of [[4, 1], [5, 2], [11, 3], [20, 4]]) {
  assert.equal(deriveAttackActionLimit([campeao(nivel)]), limite);
}
assert.equal(deriveAttackActionLimit([campeao(5), { classKey: 'barbarian', subclass: '', level: 5 }]), 2);
const economia = onTurnStart(9);
for (const id of ['ataque', 'surto']) {
  if (id === 'surto') grantActionSurge(economia);
  recordAttack(economia, 3, id);
  recordAttack(economia, 3, id, id);
  recordAttack(economia, 3, id, id);
  assert.throws(() => recordAttack(economia, 3, id, id));
}
assert.throws(() => grantActionSurge(economia));
assert.equal(ajustes(2).critThreshold, null);
assert.equal(ajustes(3).critThreshold, 19);
assert.equal(ajustes(14).critThreshold, 19);
assert.equal(ajustes(15).critThreshold, 18);
const multiclasse = computeMulticlassAdjustments(
  [campeao(7), { classKey: 'bard', subclass: '', level: 2 }], normalizeClassState({}),
);
for (const atributo of ['strength', 'dexterity', 'constitution'] as const)
  assert.equal(halfProficiencyForAbility(multiclasse.halfProficiency, 3, atributo), 2);
assert.equal(halfProficiencyForAbility(multiclasse.halfProficiency, 3, 'wisdom'), 1);
const estilos = pendingFeatureChoices(getClassDefinition('fighter')!, 10, {
  'fighter-fighting-style': ['archery'], 'paladin-fighting-style': ['defense'],
}, 'champion').find((item) => item.featureId === 'champion-fighting-style');
assert.ok(estilos && estilos.options.every((opcao) => !['archery', 'defense'].includes(opcao.key)));
for (const [nivel, maximo] of [[9, 1], [12, 1], [13, 2], [16, 2], [17, 3], [20, 3]])
  assert.equal(ajustes(nivel).resources.find((item) => item.id === 'indomitable')?.max, maximo);
assert.equal(ajustes(17).resources.find((item) => item.id === 'action-surge')?.max, 2);
const gasto = normalizeClassState({ used: { 'second-wind': 1, 'action-surge': 2, indomitable: 3 } });
const breve = restoreShortRestResources(gasto, ajustes(17).resources);
assert.equal(breve.used.indomitable, 3);
assert.equal(breve.used['second-wind'] ?? 0, 0);
assert.equal(breve.used['action-surge'] ?? 0, 0);
assert.equal(restoreLongRestResources(gasto, ajustes(17).resources).used.indomitable ?? 0, 0);

const dados = [1, 2, 2, 1, 3, 6];
const critico = rollDice('2d6+3', { crit: true, rerollOnesAndTwos: true }, () => dados.shift()!);
assert.deepEqual(critico?.rolls, [2, 1, 3, 6]);
assert.deepEqual(critico?.rerolls, [
  { index: 0, original: 1, replacement: 2 }, { index: 1, original: 2, replacement: 1 },
]);
assert.equal(critico?.total, 15);
assert.equal(dados.length, 0);

const espada: WeaponInventoryItem = {
  id: 'lanca', name: 'Lança', slot: 'hand1', category: 'Arma',
  details: itemDetailsSchema.parse({
    weaponType: 'melee', properties: ['versatile', 'thrown'], damageDie: 6, versatileDie: 8,
    rangeNormal: 6, rangeLong: 18,
  }),
};
const escudo: WeaponInventoryItem = {
  id: 'escudo', name: 'Escudo', slot: 'hand2', category: 'Escudo', details: itemDetailsSchema.parse({}),
};
const armas = (inventario: WeaponInventoryItem[], classe: 'fighter' | 'paladin') => deriveWeaponAttacks({
  inventory: inventario, level: 2, weaponProficiencies: [],
  abilities: { strength: 16, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  weaponAttackModifiers: computeMulticlassAdjustments(
    [{ classKey: classe, level: 2, subclass: '' }],
    normalizeClassState({ choices: { [`${classe}-fighting-style`]: ['great-weapon-fighting'] } }),
  ).weaponAttackModifiers,
});
for (const classe of ['fighter', 'paladin'] as const) {
  const ataques = armas([espada], classe);
  assert.equal(ataques.find(a => a.id === 'weapon:lanca')?.greatWeaponReroll, true);
  assert.equal(ataques.find(a => a.id === 'thrown:lanca')?.greatWeaponReroll, undefined);
  assert.equal(ataques.find(a => a.id === 'unarmed')?.greatWeaponReroll, undefined);
  assert.equal(armas([espada, escudo], classe)[0].greatWeaponReroll, undefined);
}
const duasMaos = { ...espada, details: itemDetailsSchema.parse({ weaponType: 'melee', properties: ['two-handed'], damageDie: 6 }) };
assert.equal(armas([duasMaos], 'fighter')[0].greatWeaponReroll, true);
assert.equal(armas([duasMaos, escudo], 'fighter')[0].greatWeaponReroll, undefined);

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port, '55439');
assert.equal(url.searchParams.get('schema'), 'smoke_cure_wounds');
const [sentinela] = await prisma.$queryRaw<{ diretorio: string; esquema: string }[]>`
  SELECT current_setting('data_directory') AS diretorio, current_schema() AS esquema
`;
assert.deepEqual(sentinela, { diretorio: '/tmp/obsyrium-cura-pg', esquema: 'smoke_cure_wounds' });
assert.equal(await prisma.user.count(), 0);
assert.equal(await prisma.combat.count(), 0);
setBroadcaster({
  toUser() {},
  toPlayers() {},
  toMasters() {},
  toTable() {},
  presence() {},
  disconnectUser() {},
});
const usuarios: string[] = [];
const combates: string[] = [];
const conjuracoes: string[] = [];
const fontesDeGolpe: string[] = [];
const outrosEfeitos: string[] = [];
const fixture = randomUUID();
const magiaDeFixture = 'fixture.warrior.protection';
const regiao = await prisma.region.create({ data: { name: fixture } });
let npcId: string | undefined;
let localidadeId: string | undefined;
try {
  const criar = async (role: 'MASTER' | 'PLAYER', nivel: number) => {
    const usuario = await prisma.user.create({
      data: { username: randomUUID(), passwordHash: 'fixture', displayName: 'Fixture Guerreiro', role },
    });
    usuarios.push(usuario.id);
    const ficha = await prisma.character.create({
      data: { userId: usuario.id, name: 'Campeão fixture', classes: [campeao(nivel)], hpCurrent: 50, hpMax: 100, constitution: 16 },
    });
    return { usuario, ficha };
  };
  const { usuario: mestre, ficha: fichaMestre } = await criar('MASTER', 1);
  const { usuario, ficha } = await criar('PLAYER', 18);
  const outro = await criar('PLAYER', 17);
  const combate = await prisma.combat.create({
    data: { status: 'PENDING_INITIATIVE', combatants: { create: [
      { kind: 'CHARACTER', name: ficha.name, characterId: ficha.id, ownerUserId: usuario.id, initiative: 20, initiativeRoll: 20, dexterityMod: 0 },
      { kind: 'CHARACTER', name: outro.ficha.name, characterId: outro.ficha.id, ownerUserId: outro.usuario.id, initiative: 10, initiativeRoll: 10, dexterityMod: 0 },
    ] } },
  });
  combates.push(combate.id);
  const atual = () => prisma.character.findUniqueOrThrow({ where: { id: ficha.id } });
  await Promise.all([finalizeInitiative(combate.id, 'MASTER'), finalizeInitiative(combate.id, 'MASTER')]);
  assert.equal((await atual()).hpCurrent, 58);
  const ator = { userId: mestre.id, username: mestre.username, role: 'MASTER' as const };
  const avancar = async () => {
    const estado = await prisma.combat.findUniqueOrThrow({ where: { id: combate.id } });
    const pedido = { combatId: combate.id, operationId: randomUUID(), expectedVersion: estado.version };
    await nextTurn(ator, pedido);
    await nextTurn(ator, pedido);
  };
  await avancar();
  assert.equal((await prisma.character.findUniqueOrThrow({ where: { id: outro.ficha.id } })).hpCurrent, 50);
  await prisma.character.update({ where: { id: ficha.id }, data: { hpCurrent: 1, hpMax: 3 } });
  await avancar();
  assert.equal((await atual()).hpCurrent, 3);
  const registro = await prisma.combat.findUniqueOrThrow({ where: { id: combate.id } });
  assert.equal((registro.economyLog as { action?: string }[]).filter((item) => item.action === 'survivor').length, 2);
  await prisma.character.update({ where: { id: ficha.id }, data: { hpCurrent: 0 } });
  assert.equal(await prisma.$transaction(db => aplicarSobrevivente(db, ficha.id)), 0);
  assert.equal((await atual()).hpCurrent, 0);
  await prisma.combat.update({ where: { id: combate.id }, data: { status: 'ENDED' } });
  await prisma.character.update({
    where: { id: ficha.id },
    data: { hpCurrent: 3, classes: [mestreDaBatalha(15)], classState: { used: { 'superiority-dice': 6 } } },
  });
  const localidade = await prisma.locality.create({ data: { name: fixture, regionId: regiao.id } });
  localidadeId = localidade.id;
  const npc = await prisma.creature.create({
    data: { name: fixture, kind: 'NPC', localities: { connect: { id: localidade.id } }, strength: 22, constitution: 12 },
  });
  npcId = npc.id;
  const observacao = { alvo: { kind: 'creature' as const, id: npc.id }, criterios: ['strength', 'constitution'] as const, minutoConfirmado: true };
  const pedido = conhecerInimigoSchema.parse(observacao);
  assert.equal(conhecerInimigoSchema.safeParse({ ...observacao, minutoConfirmado: false }).success, false);
  assert.equal(conhecerInimigoSchema.safeParse({ ...observacao, criterios: ['strength', 'strength'] }).success, false);
  assert.ok((await alvosDeObservacao(ficha.id)).alvos.some(alvo => alvo.id === npc.id));
  assert.deepEqual(await conhecerInimigo(ficha.id, pedido), {
    resultados: [
      { criterio: 'strength', comparacao: 'superior' },
      { criterio: 'constitution', comparacao: 'inferior' },
    ],
  });
  await assert.rejects(conhecerInimigo(outro.ficha.id, pedido), /nível 7/);
  const servidor = createApp().listen(0, '127.0.0.1');
  try {
    await once(servidor, 'listening');
    const endereco = servidor.address();
    assert.ok(endereco && typeof endereco !== 'string');
    const endpoint = `http://127.0.0.1:${endereco.port}/api/characters/${ficha.id}/features/know-your-enemy`;
    const cabecalho = (autor: typeof usuario) => ({
      authorization: `Bearer ${signToken({ sub: autor.id, role: autor.role, username: autor.username, displayName: autor.displayName })}`,
      'content-type': 'application/json',
    });
    assert.equal((await fetch(`${endpoint}/options`)).status, 401);
    assert.equal((await fetch(`${endpoint}/options`, { headers: cabecalho(usuario) })).status, 403);
    const enviar = (autor: typeof usuario) => fetch(endpoint, {
      method: 'POST', headers: cabecalho(autor), body: JSON.stringify(pedido),
    });
    assert.equal((await enviar(usuario)).status, 403);
    const resposta = await enviar(mestre);
    assert.equal(resposta.status, 200);
    assert.deepEqual(await resposta.json(), await conhecerInimigo(ficha.id, pedido));
  } finally {
    servidor.close();
    await once(servidor, 'close');
  }
  const novoCombate = await prisma.combat.create({ data: {
    status: 'PENDING_INITIATIVE',
    combatants: { create: { kind: 'CHARACTER', name: ficha.name, characterId: ficha.id, ownerUserId: usuario.id, dexterityMod: 0 } },
  } });
  combates.push(novoCombate.id);
  await assert.rejects(conhecerInimigo(ficha.id, pedido), /fora de combate/);
  const iniciativas = await Promise.allSettled([
    rollInitiative({ userId: usuario.id, role: 'PLAYER', username: usuario.username }),
    rollInitiative({ userId: usuario.id, role: 'PLAYER', username: usuario.username }),
  ]);
  assert.equal(iniciativas.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 5);
  const manobras = ['rally', 'parry', 'trip-attack'];
  await prisma.character.update({
    where: { id: outro.ficha.id },
    data: {
      classes: [mestreDaBatalha(6)],
      classState: { choices: { maneuvers: manobras } },
      creationFinalized: false,
    },
  });
  const atorGuerreiro = { userId: outro.usuario.id, username: outro.usuario.username, displayName: outro.usuario.displayName };
  const levelUp = levelUpSchema.parse({
    classKey: 'fighter', hp: 'average',
    choices: { 'maneuvers-7': ['riposte', 'precision-attack'] },
    trocaManobra: { anterior: 'rally', nova: 'menacing-attack' },
  });
  const fichaAtualizada = () => prisma.character.findUniqueOrThrow({ where: { id: outro.ficha.id } });
  const antes = await fichaAtualizada();
  await assert.rejects(levelUpDraft(atorGuerreiro, {
    ...levelUp, trocaManobra: { anterior: 'rally', nova: 'riposte' },
  }, 7), /diferente das já escolhidas/);
  assert.equal((await fichaAtualizada()).version, antes.version);
  await levelUpDraft(atorGuerreiro, levelUp, 7);
  const escolhas = normalizeClassState((await fichaAtualizada()).classState).choices;
  assert.deepEqual(escolhas.maneuvers, ['menacing-attack', 'parry', 'trip-attack']);
  assert.deepEqual(escolhas['maneuvers-7'], ['riposte', 'precision-attack']);
  await assert.rejects(levelUpDraft(atorGuerreiro, levelUp, 7), /não há mais níveis/);
  await levelDownCharacter(outro.ficha.id, { ...ator, displayName: mestre.displayName }, levelDownSchema.parse({ classKey: 'fighter' }));
  assert.deepEqual(normalizeClassState((await fichaAtualizada()).classState).choices, { maneuvers: manobras });
  await prisma.combat.update({ where: { id: novoCombate.id }, data: { status: 'ENDED' } });
  const cavaleiro = await prisma.character.update({
    where: { id: ficha.id },
    data: { classes: [{ classKey: 'fighter', level: 15, subclass: 'eldritch-knight' }], classState: {}, hpCurrent: 3 },
  });
  const tabuleiro = await prisma.combat.create({
    data: {
      status: 'ACTIVE', turnSequence: 1, currentIndex: 0,
      spatialConfig: { mode: 'grid-2d', widthFeet: 60, heightFeet: 60, cellSizeFeet: 5 },
      combatants: { create: [
        { kind: 'CHARACTER', name: ficha.name, characterId: ficha.id, ownerUserId: usuario.id, initiative: 20,
          spatialPosition: { xFeet: 5, yFeet: 5 }, turnEconomy: onTurnStart(9) },
        { kind: 'CHARACTER', name: outro.ficha.name, characterId: outro.ficha.id, ownerUserId: outro.usuario.id, initiative: 10,
          spatialPosition: { xFeet: 10, yFeet: 5 }, turnEconomy: onTurnStart(9) },
      ] },
    },
    include: { combatants: true },
  });
  combates.push(tabuleiro.id);
  const corpo = tabuleiro.combatants.find(item => item.characterId === ficha.id)!;
  const jogador = { userId: usuario.id, role: 'PLAYER' as const, username: usuario.username };
  const pedidoCarga = async (xFeet: number, yFeet: number) => ({
    combatId: tabuleiro.id, combatantId: corpo.id, destino: { xFeet, yFeet }, operationId: randomUUID(),
    expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
  });
  await assert.rejects(usarCargaArcana(jogador, await pedidoCarga(15, 5)), /ativou Surto de Ação/);
  await useActionSurge(jogador, { expectedVersion: cavaleiro.version, operationId: randomUUID() });
  await assert.rejects(usarCargaArcana(jogador, await pedidoCarga(40, 5)), /até 9 m/);
  await assert.rejects(usarCargaArcana(jogador, await pedidoCarga(10, 5)), /destino desocupado/);
  await assert.rejects(usarCargaArcana({ ...jogador, userId: outro.usuario.id }, await pedidoCarga(20, 5)), /indisponível/);
  await assert.rejects(usarCargaArcana(jogador, { ...await pedidoCarga(20, 5), visibilidadeConfirmada: true }), /Somente o Mestre/);
  const carga = await pedidoCarga(35, 35);
  await Promise.all([usarCargaArcana(jogador, carga), usarCargaArcana(jogador, carga)]);
  assert.equal((await usarCargaArcana(jogador, carga)).replayed, true);
  const deslocado = await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } });
  assert.deepEqual(deslocado.spatialPosition, carga.destino);
  assert.equal(economyOf(deslocado.turnEconomy).movementUsed, 0);
  assert.equal(economyOf(deslocado.turnEconomy).actionsGranted, 2);
  assert.equal(economyOf(deslocado.turnEconomy).bonusActionUsed, false);
  assert.equal(economyOf(deslocado.turnEconomy).reactionAvailable, true);
  assert.equal(await prisma.reactionOpportunity.count({ where: { combatId: tabuleiro.id } }), 0);
  await assert.rejects(usarCargaArcana(jogador, await pedidoCarga(25, 25)), /uma vez por Surto/);
  console.log('Carga Arcana: economia, alcance, ocupação, permissões e replay aprovados.');
  const aliado = tabuleiro.combatants.find(item => item.characterId === outro.ficha.id)!;
  const pedidoReunir = async () => ({
    combatId: tabuleiro.id, combatantId: corpo.id, targetCombatantId: aliado.id,
    operationId: randomUUID(),
    expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
  });
  await assert.rejects(reunir(jogador, await pedidoReunir()), /não está disponível no repertório/);
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [mestreDaBatalha(3)], charisma: 16, classState: { choices: { maneuvers: ['rally'] } },
  } });
  await assert.rejects(reunir(jogador, { ...await pedidoReunir(), confirmar: true }), /Somente o Mestre/);
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { hpTemp: 25 } });
  const reunirAliado = await pedidoReunir();
  const resultados = await Promise.all([reunir(jogador, reunirAliado), reunir(jogador, reunirAliado)]);
  assert.equal(resultados.filter(item => item.replayed).length, 1);
  assert.ok(resultados.every(item => !item.assistido && item.pontos >= 4 && item.pontos <= 11));
  const fonteReunir = await atual();
  assert.equal(normalizeClassState(fonteReunir.classState).used['superiority-dice'], 1);
  const economiaReunir = (await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy;
  assert.equal(economyOf(economiaReunir).bonusActionUsed, true);
  assert.equal(economyOf(economiaReunir).reactionAvailable, true);
  assert.equal((await fichaAtualizada()).hpTemp, 25);
  await assert.rejects(reunir(jogador, await pedidoReunir()), /Ação Bônus/);
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { hpTemp: 0 } });
  const segunda = await reunir(jogador, await pedidoReunir());
  assert.equal((await fichaAtualizada()).hpTemp, segunda.pontos);
  const npcAliado = await prisma.combatant.create({ data: {
    combatId: tabuleiro.id, creatureId: npc.id, kind: 'NPC', name: npc.name,
    sideKey: 'mesa', spatialVisibility: 'master-only',
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9), sideKey: 'mesa' } });
  const reunirNpc = { ...await pedidoReunir(), targetCombatantId: npcAliado.id };
  await assert.rejects(reunir(jogador, reunirNpc), /Alvo indisponível/);
  await assert.rejects(reunir(ator, reunirNpc), /precisa confirmar/);
  const narrado = await reunir(ator, { ...reunirNpc, confirmar: true });
  assert.equal(narrado.assistido, true);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 3);
  console.log('Reunir: elegibilidade, uso único, bônus de Carisma e reserva de PV temporários aprovados.');
  const armas = ['lanca-fixture', 'adaga-fixture', 'espada-fixture'].map((id, indice) => ({
    id, name: id, category: 'Arma', pair: indice, rarity: indice === 2 ? 'rare' : null,
    slot: null, quantity: 1, details: { weaponType: 'melee' },
  }));
  await prisma.character.update({
    where: { id: ficha.id },
    data: { classes: [{ classKey: 'fighter', level: 3, subclass: 'eldritch-knight' }], classState: {}, inventory: armas },
  });
  const pedidoVinculo = async (armaId: string) => ({
    armaId, operationId: randomUUID(), expectedVersion: (await atual()).version,
  });
  await executarVinculo(jogador, { ...await pedidoVinculo('lanca-fixture'), action: 'start' });
  const confirmacao = { ...await pedidoVinculo('lanca-fixture'), action: 'confirm' as const, ritualConfirmado: true as const };
  await assert.rejects(executarVinculo(jogador, confirmacao), /Somente o Mestre confirma/);
  await executarVinculo(ator, confirmacao, ficha.id);
  assert.equal((await executarVinculo(ator, confirmacao, ficha.id)).replayed, true);
  await executarVinculo(jogador, { ...await pedidoVinculo('adaga-fixture'), action: 'start' });
  await executarVinculo(ator, { ...await pedidoVinculo('adaga-fixture'), action: 'confirm', ritualConfirmado: true }, ficha.id);
  await executarVinculo(jogador, { ...await pedidoVinculo('espada-fixture'), action: 'start' });
  const terceira = { ...await pedidoVinculo('espada-fixture'), action: 'confirm' as const, ritualConfirmado: true as const };
  await assert.rejects(executarVinculo(ator, terceira, ficha.id), /qual dos dois vínculos/);
  await executarVinculo(ator, { ...terceira, substituirId: 'lanca-fixture' }, ficha.id);
  assert.deepEqual((await opcoesVinculo(jogador)).vinculos.map(item => item.id), ['adaga-fixture', 'espada-fixture']);
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  const invocar = {
    ...await pedidoVinculo('espada-fixture'), action: 'summon' as const, mao: 'hand1' as const,
    expectedCombatVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
  };
  await Promise.all([executarVinculo(jogador, invocar), executarVinculo(jogador, invocar)]);
  const equipado = (await opcoesVinculo(jogador)).armas.find(arma => arma.id === 'espada-fixture');
  assert.equal(equipado?.slot, 'hand1');
  assert.equal((await opcoesVinculo(jogador)).armas.length, 3);
  const aposInvocacao = await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } });
  assert.equal(economyOf(aposInvocacao.turnEconomy).bonusActionUsed, true);
  assert.equal(economyOf(aposInvocacao.turnEconomy).actionsUsed, 0);
  console.log('Vínculo com Arma: ritual, arma mágica, substituição, invocação e replay aprovados.');
  fontesDeGolpe.push(ficha.id);
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { classState: {} } });
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [{ classKey: 'fighter', level: 10, subclass: 'eldritch-knight' }], hpCurrent: 3,
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: {
    turnEconomy: onTurnStart(9), spatialPosition: { xFeet: 5, yFeet: 5 },
  } });
  const atacar = async () => {
    const input = attackSchema.parse({
      combatId: tabuleiro.id, attackerCombatantId: corpo.id, targetCombatantId: aliado.id, attackId: 'unarmed',
      operationId: randomUUID(),
      expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
    });
    const executado = await resolveAttack(jogador, input, { roll: () => 20 });
    assert.ok(executado.result?.hit);
  };
  const marcas = () => prisma.effectInstance.count({ where: { sourceEntityId: ficha.id,
    targetEntityId: outro.ficha.id, definitionId: 'feature.eldritch-strike', status: 'active' } });
  await atacar();
  assert.equal(await marcas(), 1);
  const salvaguarda = async (casterEntityId: string, cd = 1) => {
    const cast = await prisma.spellCast.create({ data: {
      spellId: 'hold-person', casterEntityKind: 'character', casterEntityId, combatId: tabuleiro.id,
      targets: [{ kind: 'character', id: outro.ficha.id }], operationId: randomUUID(),
      fingerprint: fixture, status: 'resolving',
    } });
    conjuracoes.push(cast.id);
    const pendente = await prisma.pendingEffectSave.create({ data: {
      definitionId: 'spell.hold-person', spellCastId: cast.id, casterEntityKind: 'character', casterEntityId,
      targetEntityKind: 'character', targetEntityId: outro.ficha.id, ability: 'wisdom', dc: cd,
      operationId: randomUUID(), fingerprint: fixture, createdBy: mestre.id,
    } });
    const rolagem = await rollTableDice(
      { userId: outro.usuario.id, role: 'PLAYER', username: outro.usuario.username, displayName: outro.usuario.displayName },
      { kind: 'save', dice: [{ sides: 20 }], pendingEffectSaveId: pendente.id, clientId: randomUUID() },
    );
    return { pendente, rolagem };
  };
  assert.equal((await salvaguarda(fichaMestre.id)).rolagem.disadvantage, false);
  assert.equal(await marcas(), 1);
  const { rolagem: afetada } = await salvaguarda(ficha.id);
  assert.equal(afetada.disadvantage, true);
  assert.equal(afetada.dice.length, 2);
  assert.equal(await marcas(), 0);
  assert.equal((await salvaguarda(ficha.id)).rolagem.disadvantage, false);
  const passarTurno = async () => nextTurn(ator, {
    combatId: tabuleiro.id, operationId: randomUUID(),
    expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
  });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  await atacar();
  await passarTurno();
  await passarTurno();
  assert.equal(await marcas(), 1);
  await passarTurno();
  assert.equal(await marcas(), 0);
  await passarTurno();
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { classes: [campeao(9)], classState: {} } });
  await atacar();
  const { pendente: falha, rolagem: provisoria } = await salvaguarda(ficha.id, 25);
  assert.equal(provisoria.disadvantage, true);
  assert.equal(provisoria.inspirationPending, true);
  const veredito = await decideEffectSaveInspiration(
    { userId: outro.usuario.id, role: 'PLAYER', username: outro.usuario.username, displayName: outro.usuario.displayName },
    falha.id,
    { expectedVersion: (await fichaAtualizada()).version, expectedTestVersion: 2, operationId: randomUUID(), useInspiration: true },
  );
  assert.equal(veredito.roll.disadvantage, true);
  assert.equal(veredito.roll.dice.length, 2);
  assert.equal(normalizeClassState((await fichaAtualizada()).classState).used.indomitable, 1);
  console.log('Golpe Místico: acerto, fonte, consumo único e fim do turno seguinte aprovados.');
  const salvoArcano = (ids: string[]) => setClassSpellbook({ ...jogador, displayName: usuario.displayName }, {
    classKey: 'fighter', entries: ids.map(key => ({ key, prepared: false })),
  });
  const nivelArcano = (level: number) => prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [{ classKey: 'fighter', level, subclass: 'eldritch-knight' }, { classKey: 'wizard', level: 5, subclass: '' }],
  } });
  await nivelArcano(3);
  const grimorio = await salvoArcano(repertorioInicial);
  assert.equal(grimorio.spells.list.find(item => item.id === 'find-familiar')?.fighterGrant?.indice, 2);
  await assert.rejects(salvoArcano(['fireball']), /acima do máximo/);
  await nivelArcano(4);
  const trocada = [...repertorioInicial.slice(0,-1), 'burning-hands'];
  const aposTroca = await salvoArcano(trocada);
  assert.deepEqual(aposTroca.spells.list.find(item => item.id === 'burning-hands')?.fighterGrant, {
    indice: 2, substituidaNoNivel: 4,
  });
  await assert.rejects(salvoArcano(trocada.map(id => id === 'shield' ? 'mage-armor' : id)), /somente uma magia/);
  await nivelArcano(5);
  await assert.rejects(salvoArcano(trocada.map(id => id === 'shield' ? 'disguise-self' : id)), /concessão original/);
  const novamente = await salvoArcano(trocada.map(id => id === 'burning-hands' ? 'disguise-self' : id));
  assert.equal(novamente.spells.list.find(item => item.id === 'disguise-self')?.fighterGrant?.indice, 2);
  await assert.rejects(salvoArcano(novamente.spells.list.map(item => item.id).filter(id => id !== 'mage-hand')), /truques já conhecidos/);
  console.log('Repertório do Cavaleiro Arcano: concessão original, troca única e limite por classe aprovados.');
  const protetor = await criar('PLAYER', 2);
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { mechanicalState: {} } });
  await prisma.character.update({ where: { id: protetor.ficha.id }, data: {
    classes: [{ classKey: 'paladin', level: 2, subclass: '' }],
    classState: { choices: { 'paladin-fighting-style': ['protection'] } },
    inventory: [{ id: 'escudo-fixture', name: 'Escudo', category: 'Escudo', quantity: 1, slot: 'hand2', details: {} }],
  } });
  const defensor = await prisma.combatant.create({ data: {
    combatId: tabuleiro.id, characterId: protetor.ficha.id, ownerUserId: protetor.usuario.id,
    kind: 'CHARACTER', name: 'Protetor', initiative: 5, spatialPosition: { xFeet: 10, yFeet: 10 },
    turnEconomy: onTurnStart(9),
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0 } });
  const atacando = async (advantage = false) => attackSchema.parse({
    combatId: tabuleiro.id, attackerCombatantId: corpo.id, targetCombatantId: aliado.id,
    attackId: 'unarmed', advantage, operationId: randomUUID(),
    expectedVersion: (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version,
  });
  const defensorAtor = { userId: protetor.usuario.id, role: 'PLAYER' as const, username: protetor.usuario.username };
  const golpe = await atacando();
  let dadosRolados = 0;
  assert.equal((await resolveAttack(jogador, golpe, { roll: () => { dadosRolados++; return 20; } })).protectionPending, true);
  assert.equal(dadosRolados, 0);
  const economiaAntes = await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } });
  assert.equal(economyOf(economiaAntes.turnEconomy).actionsUsed, 0);
  const versionProtecao = (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version;
  assert.equal((await cardsProtecao(jogador, tabuleiro.id, versionProtecao)).length, 0);
  const [card] = await cardsProtecao(defensorAtor, tabuleiro.id, versionProtecao);
  assert.ok(card.canUse);
  const respostaProtecao = {
    combatId: tabuleiro.id, expectedVersion: versionProtecao,
    operationId: randomUUID(), opportunityId: card.id, action: 'use' as const,
  };
  await assert.rejects(decidirProtecao(jogador, respostaProtecao), /Oportunidade indisponível/);
  await Promise.all([decidirProtecao(defensorAtor, respostaProtecao), decidirProtecao(defensorAtor, respostaProtecao)]);
  assert.equal((await resolveAttack(jogador, golpe)).result?.disadvantage, true);
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: defensor.id } })).turnEconomy).reactionAvailable, false);
  await prisma.combatant.update({ where: { id: defensor.id }, data: { turnEconomy: onTurnStart(9) } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  const recusado = await atacando(true);
  assert.equal((await resolveAttack(jogador, recusado)).protectionPending, true);
  const vrecusado = (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version;
  const [recusa] = await cardsProtecao(defensorAtor, tabuleiro.id, vrecusado);
  await decidirProtecao(defensorAtor, { ...respostaProtecao, action: 'decline', operationId: randomUUID(),
    expectedVersion: vrecusado, opportunityId: recusa.id });
  assert.equal((await resolveAttack(jogador, recusado)).result?.advantage, true);
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: defensor.id } })).turnEconomy).reactionAvailable, true);
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
    initiative: 40, spatialPosition: { xFeet: 15, yFeet: 5 }, hpCurrent: 10, hpMax: 10, turnEconomy: onTurnStart(9),
  } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0 } });
  const oculto = { ...await atacando(true), attackerCombatantId: npcAliado.id };
  assert.equal((await resolveAttack(ator, oculto)).protectionPending, true);
  const vOculto = (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version;
  assert.equal((await cardsProtecao(defensorAtor, tabuleiro.id, vOculto)).length, 0);
  const [privado] = await cardsProtecao(ator, tabuleiro.id, vOculto);
  assert.ok(privado.canConfirm);
  await decidirProtecao(ator, { ...respostaProtecao, action: 'confirm', opportunityId: privado.id,
    expectedVersion: vOculto, operationId: randomUUID() });
  const vConfirmado = (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version;
  const [confirmado] = await cardsProtecao(defensorAtor, tabuleiro.id, vConfirmado);
  assert.ok(confirmado.canUse);
  assert.equal('atacante' in confirmado || 'moverCombatantId' in confirmado, false);
  await decidirProtecao(defensorAtor, { ...respostaProtecao, opportunityId: confirmado.id,
    expectedVersion: vConfirmado, operationId: randomUUID() });
  const cancelamento = (await resolveAttack(ator, oculto)).result;
  assert.equal(cancelamento?.advantage, false);
  assert.equal(cancelamento?.disadvantage, false);
  console.log('Proteção: abertura antes do d20, escudo, dono da Reação, recusa e replay aprovados.');
  await prisma.combatant.update({ where: { id: defensor.id }, data: { turnEconomy: onTurnStart(9) } });
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { hpCurrent: 100, hpMax: 100 } });
  const alvoMagico = { kind: 'character' as const, id: outro.ficha.id };
  const fonteMagica = { kind: 'character' as const, id: ficha.id };
  const definicaoDeFixture = {
    ...FIRE_BOLT_DEFINITION, spellId: magiaDeFixture,
    resolution: { ...FIRE_BOLT_DEFINITION.resolution, attacks: { count: { kind: 'fixed', count: 3 } } },
  } as typeof FIRE_BOLT_DEFINITION;
  SPELL_EXECUTION_DEFINITIONS[magiaDeFixture] = definicaoDeFixture;
  const magia = await prisma.spellCast.create({ data: {
    spellId: magiaDeFixture, casterEntityKind: 'character', casterEntityId: ficha.id,
    targets: [alvoMagico, alvoMagico, alvoMagico], combatId: tabuleiro.id, combatantId: corpo.id,
    spellAttackBonus: 5, spellLevel: 2, castAtLevel: 2, castingTimeKind: 'action',
    fingerprint: fixture, operationId: randomUUID(), status: 'resolving',
  } });
  conjuracoes.push(magia.id);
  let d20DaMagia = 0;
  const pausaMagica = await prisma.$transaction(async db => {
    const fonte = await loadEntity(fonteMagica, db);
    const alvo = await loadEntity(alvoMagico, db);
    return resolveAttackDamageSpell(db, magia, { caster: fonte, assignments: [alvo, alvo, alvo] },
      definicaoDeFixture, { roll: () => { d20DaMagia++; return 10; } });
  });
  assert.ok(magicProtectionCheckpoint(pausaMagica.cast.resolutionSnapshot));
  assert.equal(d20DaMagia, 0);
  const versaoMagica = async () => (await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } })).version;
  const [primeiroRaio] = await cardsProtecao(defensorAtor, tabuleiro.id, await versaoMagica());
  await decidirProtecao(defensorAtor, { ...respostaProtecao, action: 'decline', opportunityId: primeiroRaio.id,
    expectedVersion: await versaoMagica(), operationId: randomUUID() });
  const noSegundoRaio = await prisma.spellCast.findUniqueOrThrow({ where: { id: magia.id } });
  const checkpointMagico = magicProtectionCheckpoint(noSegundoRaio.resolutionSnapshot)!;
  assert.equal(checkpointMagico.index, 1);
  assert.equal(checkpointMagico.completed.length, 1);
  const [segundoRaio] = await cardsProtecao(defensorAtor, tabuleiro.id, await versaoMagica());
  const decisaoMagica = { ...respostaProtecao, opportunityId: segundoRaio.id,
    expectedVersion: await versaoMagica(), operationId: randomUUID() };
  await Promise.all([decidirProtecao(defensorAtor, decisaoMagica), decidirProtecao(defensorAtor, decisaoMagica)]);
  const magiaConcluida = await prisma.spellCast.findUniqueOrThrow({ where: { id: magia.id } });
  const resMagico = parseSpellResolutionSnapshot(magiaConcluida.resolutionSnapshot);
  assert.equal(magiaConcluida.status, 'resolved');
  assert.ok(resMagico?.kind === 'attack-damage');
  assert.deepEqual(resMagico.attacks[0], checkpointMagico.completed[0]);
  assert.equal(resMagico.attacks[1].attack.mode, 'disadvantage');
  assert.equal(resMagico.attacks[2].attack.mode, 'normal');
  console.log('Proteção mágica: três raios, decisão anterior ao d20, continuação e replay aprovados.');
  await prisma.combatant.update({ where: { id: defensor.id }, data: { turnEconomy: onTurnStart(9) } });
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
    spatialVisibility: 'public', sideKey: 'inimigos', turnEconomy: onTurnStart(9),
  } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { sideKey: 'mesa', turnEconomy: onTurnStart(9) } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 2 } });
  const movimento = await prisma.movementIntent.create({ data: {
    combatId: tabuleiro.id, combatantId: aliado.id, checkpoint: { xFeet: 10, yFeet: 5 },
    remainingPath: [{ xFeet: 5, yFeet: 10 }], operationId: randomUUID(), fingerprint: fixture,
  } });
  const oa = await prisma.reactionOpportunity.create({ data: {
    combatId: tabuleiro.id, movementIntentId: movimento.id, moverCombatantId: aliado.id, reactorCombatantId: npcAliado.id,
    reachFeet: 5, options: [{ id: 'unarmed', attackId: 'unarmed', label: 'Desarmado', description: '', reachFeet: 5 }],
    visibilityStatus: 'known-visible',
  } });
  const entradaOA = { expectedVersion: await versaoMagica(), operationId: randomUUID(), attackId: 'unarmed' };
  assert.equal((await resolveOpportunityAttack(ator, tabuleiro.id, oa.id, entradaOA)).protectionPending, true);
  assert.equal((await prisma.movementIntent.findUniqueOrThrow({ where: { id: movimento.id } })).status, 'pending-reaction');
  const [oitava] = await cardsProtecao(defensorAtor, tabuleiro.id, await versaoMagica());
  await decidirProtecao(defensorAtor, { ...respostaProtecao, opportunityId: oitava.id,
    expectedVersion: await versaoMagica(), operationId: randomUUID() });
  const resultadoOA = await resolveOpportunityAttack(ator, tabuleiro.id, oa.id, entradaOA);
  assert.equal(resultadoOA.result?.disadvantage, true);
  assert.equal(resultadoOA.reaction?.opportunityId, oa.id);
  assert.equal((await prisma.movementIntent.findUniqueOrThrow({ where: { id: movimento.id } })).status, 'committed');

  await prisma.creature.update({ where: { id: npc.id }, data: {
    legendaryActionsMax: 2, abilities: [{ id: 'golpe-lendario', name: 'Golpe lendário',
      cost: 'legendary', execution: 'legendary-attack', legendaryCost: 1, legendaryAttackId: 'golpe' }],
    attacks: [{ id: 'golpe', name: 'Golpe NPC', attackBonus: 5, reachFeet: 10,
      damage: { count: 1, sides: 4, bonus: 0, type: 'Concussão' } }],
  } });
  await prisma.combatant.update({ where: { id: defensor.id }, data: { turnEconomy: onTurnStart(9) } });
  const janelaId = randomUUID();
  const ultimoTabuleiro = await prisma.combat.findUniqueOrThrow({ where: { id: tabuleiro.id } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { legendaryWindow: {
    id: janelaId, turnSequence: ultimoTabuleiro.turnSequence, outgoingId: aliado.id,
    candidateIds: [npcAliado.id], decidedIds: [],
  } } });
  const ataqueLendario = legendaryUseSchema.parse({ combatId: tabuleiro.id, expectedVersion: await versaoMagica(),
    operationId: randomUUID(), windowId: janelaId, combatantId: npcAliado.id, abilityId: 'golpe-lendario',
    targetCombatantId: aliado.id });
  const pendenteLendario = await useLegendaryAction(ator, ataqueLendario);
  assert.ok('protectionPending' in pendenteLendario && pendenteLendario.protectionPending);
  const gastoLendario = async () => ((await prisma.combatant.findUniqueOrThrow({ where: { id: npcAliado.id } }))
    .legendaryState as { used?: number }).used ?? 0;
  assert.equal(await gastoLendario(), 0);
  const [cardLendario] = await cardsProtecao(defensorAtor, tabuleiro.id, await versaoMagica());
  await decidirProtecao(defensorAtor, { ...respostaProtecao, opportunityId: cardLendario.id,
    expectedVersion: await versaoMagica(), operationId: randomUUID() });
  assert.equal(await gastoLendario(), 1);
  assert.ok('result' in (await useLegendaryAction(ator, ataqueLendario)));
  console.log('Proteção especial: retomada de movimento e custo de ataque lendário aprovados.');
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: { initiative: null } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0, legendaryWindow: Prisma.DbNull } });
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [mestreDaBatalha(3)], classState: { choices: { maneuvers: ['lunging-attack', 'precision-attack'] } },
  } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 15, yFeet: 5 } } });
  const rearmarAtaque = () => prisma.combatant.update({ where: { id: corpo.id }, data: { turnEconomy: onTurnStart(9) } });
  await rearmarAtaque();
  await assert.rejects(resolveAttack(jogador, await atacando(), { roll: () => 20 }), /fora do alcance/);
  const estender = { ...await atacando(), fighterManeuver: 'lunging-attack' as const };
  const estendido = await resolveAttack(jogador, estender, { roll: () => 20 });
  assert.ok(estendido.result?.critical && estendido.result.range?.reachFeet === 10);
  assert.equal(estendido.result.components[0]?.breakdown.parts.find(parte => parte.label === 'Ataque Estendido')?.rolls.length, 2);
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 10, yFeet: 5 } } });
  await rearmarAtaque();
  const precisoAntes = await resolveAttack(jogador, { ...await atacando(), fighterManeuver: 'precision-attack' }, { roll: () => 1 });
  assert.equal(precisoAntes.result?.hit, false);
  assert.ok(precisoAntes.result!.attackTotal > 1 + precisoAntes.result!.attackBonus);
  await rearmarAtaque();
  const inspiracao = await prisma.effectInstance.create({ data: {
    definitionId: 'feature.bardic-inspiration.d6', sourceType: 'feature', label: 'Inspiração fixture',
    sourceEntityKind: 'character', sourceEntityId: fichaMestre.id, targetEntityKind: 'character', targetEntityId: ficha.id,
    modifiers: [], conditions: [],
  } });
  outrosEfeitos.push(inspiracao.id);
  const testeManobra = await atacando();
  assert.equal((await resolveAttack(jogador, testeManobra, { roll: () => 12 })).inspirationPending, true);
  const usarDepois = async (id: string) => decideWeaponInspiration(jogador, tabuleiro.id, id, {
    expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
    expectedTestVersion: 1, operationId: randomUUID(), useInspiration: true,
  });
  const preBardo = await pendingWeaponOperation(prisma, tabuleiro.id);
  assert.equal(weaponCheckpoint(preBardo?.snapshot)?.effectId, inspiracao.id);
  await usarDepois(preBardo!.operationId);
  const prePreciso = await pendingWeaponOperation(prisma, tabuleiro.id);
  assert.equal(weaponCheckpoint(prePreciso?.snapshot)?.decisao, 'precision');
  const astuto = await usarDepois(prePreciso!.operationId);
  assert.equal(astuto.result?.attackRoll, 12);
  const totalComDoisDados = astuto.result!.attackTotal - astuto.result!.attackBonus - 12;
  assert.ok(totalComDoisDados >= 2 && totalComDoisDados <= 14);
  assert.equal((await resolveAttack(jogador, testeManobra)).result?.attackTotal, astuto.result!.attackTotal);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 3);
  console.log('Ataque Estendido e Preciso: alcance, crítico, natural, Inspiração e recibo aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    inventory: [{ ...espada, quantity: 1 }], classState: { choices: { maneuvers: ['distracting-strike'] } },
  } });
  await prisma.character.update({ where: { id: protetor.ficha.id }, data: { classState: {} } });
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { hpCurrent: 100, hpMax: 100 } });
  const manobrar = async (manobra: 'distracting-strike' | 'goading-attack' | 'menacing-attack' | 'trip-attack') => {
    await rearmarAtaque();
    const pedido = { ...await atacando(), attackId: 'weapon:lanca' };
    const hpAntes = (await prisma.character.findUniqueOrThrow({ where: { id: outro.ficha.id } })).hpCurrent;
    const preparo = await resolveAttack(jogador, pedido, { roll: () => 20 });
    assert.equal(preparo.inspirationPending, true);
    assert.equal((await prisma.character.findUniqueOrThrow({ where: { id: outro.ficha.id } })).hpCurrent, hpAntes);
    const privada = await resolutionRequestsForCombat(defensorAtor, tabuleiro.id);
    assert.ok(!privada.requests.some(card => card.inspirationDecision?.manobras?.some(item => item.id === manobra)));
    const dono = await resolutionRequestsForCombat(jogador, tabuleiro.id);
    assert.ok(dono.requests.some(card => card.inspirationDecision?.manobras?.some(item => item.id === manobra) && card.inspirationDecision.canDecide));
    const resposta = {
      expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
      expectedTestVersion: 1 as const, operationId: randomUUID(), useInspiration: true,
      manobra, atributoDaCd: 'dexterity' as const,
    };
    await assert.rejects(decideWeaponInspiration(defensorAtor, tabuleiro.id, pedido.operationId, resposta), /Somente o dono/);
    await assert.rejects(decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, {
      ...resposta, manobra: manobra === 'distracting-strike' ? 'trip-attack' : 'distracting-strike',
    }), /uma das manobras/);
    const [resolvido, repetido] = await Promise.all([
      decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, resposta),
      decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, resposta),
    ]);
    assert.equal(resolvido.result?.damageRolled, repetido.result?.damageRolled);
    assert.equal(resolvido.result?.components[0]?.breakdown.parts.find(parte => parte.dice === '2d8' && parte.source === 'extra')?.rolls.length, 2);
    return pedido.operationId;
  };
  const distrair = async () => {
    const operacao = await manobrar('distracting-strike');
    const marca = await prisma.effectInstance.findFirstOrThrow({ where: { sourceId: operacao, definitionId: 'feature.distracting-strike' } });
    outrosEfeitos.push(marca.id);
    return marca;
  };
  const primeiraDistracao = await distrair();
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  await rearmarAtaque();
  assert.equal((await resolveAttack(jogador, await atacando(), { roll: () => 1 })).result?.advantage, false);
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: primeiraDistracao.id } })).status, 'active');
  const fonteDaDistracao = { kind: 'character' as const, id: protetor.ficha.id };
  const raios = await prisma.spellCast.create({ data: {
    spellId: magiaDeFixture, casterEntityKind: 'character', casterEntityId: protetor.ficha.id,
    targets: [alvoMagico, alvoMagico, alvoMagico], combatId: tabuleiro.id, combatantId: defensor.id,
    spellAttackBonus: 5, spellLevel: 2, castAtLevel: 2, castingTimeKind: 'action',
    fingerprint: fixture, operationId: randomUUID(), status: 'resolving',
  } });
  conjuracoes.push(raios.id);
  const sequencia = await prisma.$transaction(async db => {
    const fonte = await loadEntity(fonteDaDistracao, db);
    const alvo = await loadEntity(alvoMagico, db);
    return resolveAttackDamageSpell(db, raios, { caster: fonte, assignments: [alvo, alvo, alvo] },
      definicaoDeFixture, { roll: () => 1 });
  });
  assert.deepEqual(sequencia.snapshot.attacks.map(ocorrencia => ocorrencia.attack.mode), ['advantage', 'normal', 'normal']);
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: primeiraDistracao.id } })).endReason, 'consumed');
  const segundaDistracao = await distrair();
  await passarTurno();
  await passarTurno();
  await prisma.combatant.update({ where: { id: defensor.id }, data: { turnEconomy: onTurnStart(9) } });
  const entradaAliado = {
    ...await atacando(), attackerCombatantId: defensor.id, disadvantage: true,
  };
  const aliadoAtaca = await resolveAttack(defensorAtor, entradaAliado, { roll: () => 1 });
  assert.ok(aliadoAtaca.result && !aliadoAtaca.result.advantage && !aliadoAtaca.result.disadvantage);
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: segundaDistracao.id } })).endReason, 'consumed');
  await passarTurno();
  const terceiraDistracao = await distrair();
  await passarTurno();
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: terceiraDistracao.id } })).status, 'active');
  await passarTurno();
  await passarTurno();
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: terceiraDistracao.id } })).endReason, 'duration-expired');
  console.log('Ataque Distrativo: decisão privada, gasto único, crítico, próximo raio e expiração aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [mestreDaBatalha(7)], strength: 18, dexterity: 10,
    classState: { choices: { maneuvers: ['goading-attack', 'menacing-attack', 'trip-attack'] } },
  } });
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { hpCurrent: 350, hpMax: 350 } });
  const resolverManobra = async (manobra: 'goading-attack' | 'menacing-attack' | 'trip-attack', total: number) => {
    const operacao = await manobrar(manobra);
    const pendencia = await prisma.pendingEffectSave.findUniqueOrThrow({ where: { operationId: `maneuver:${operacao}` } });
    assert.equal(pendencia.dc, 11);
    assert.equal(pendencia.ability, manobra === 'trip-attack' ? 'strength' : 'wisdom');
    const resolucao = await resolvePendingEffectSave(pendencia.id, total);
    if (resolucao.effect) outrosEfeitos.push(resolucao.effect.id);
    assert.ok((await resolvePendingEffectSave(pendencia.id, total)).replayed);
    return resolucao;
  };
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { mechanicalState: { fearImmunity: 'immune' } } });
  assert.equal((await resolverManobra('menacing-attack', 1)).effect, null);
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { mechanicalState: {} } });
  const combateDoTamanho = await loadCombatById(tabuleiro.id);
  const atacanteDoTamanho = combateDoTamanho.combatants.find(unit => unit.id === corpo.id)!;
  const alvoEnorme = { ...combateDoTamanho.combatants.find(unit => unit.id === aliado.id)!, baseSize: 'huge' as const };
  const testeTamanho = await prisma.$transaction(db =>
    abrirSalvaguardaDeManobra(db, combateDoTamanho, atacanteDoTamanho, alvoEnorme, 'trip-attack', 10, randomUUID(), jogador.userId),
  );
  assert.equal(testeTamanho, null);
  assert.equal((await resolverManobra('trip-attack', 30)).effect, null);
  const derrubado = await resolverManobra('trip-attack', 1);
  assert.ok(derrubado.effect?.conditions.includes('prone'));
  const ameacado = await resolverManobra('menacing-attack', 1);
  assert.ok(ameacado.effect?.conditions.includes('frightened'));
  const provocado = await resolverManobra('goading-attack', 1);
  assert.deepEqual(provocado.effect?.conditions, []);
  const combateProvocado = await loadCombatById(tabuleiro.id);
  const unidadesProvocadas = [aliado.id, corpo.id, defensor.id].map(id => combateProvocado.combatants.find(item => item.id === id)!);
  assert.equal(await ataqueProvocado(prisma, tabuleiro.id, unidadesProvocadas[0]!, unidadesProvocadas[1]!), false);
  assert.equal(await ataqueProvocado(prisma, tabuleiro.id, unidadesProvocadas[0]!, unidadesProvocadas[2]!), true);
  await passarTurno();
  await passarTurno();
  await passarTurno();
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: ameacado.effect!.id } })).status, 'active');
  await passarTurno();
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: ameacado.effect!.id } })).endReason, 'duration-expired');
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: provocado.effect!.id } })).endReason, 'duration-expired');
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: derrubado.effect!.id } })).status, 'active');
  const emPe = await loadEntity(alvoMagico);
  await mutateMechanicalState(ator, {
    entity: alvoMagico, action: 'stand', expectedVersion: emPe.version,
    expectedCombatVersion: await versaoMagica(), operationId: randomUUID(),
  });
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: derrubado.effect!.id } })).endReason, 'manual');
  console.log('Manobras com salvaguarda: escolha da CD, sucesso, condições e expiração aprovados.');
  await passarTurno();
  await passarTurno();
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classState: { choices: { maneuvers: ['feinting-attack', 'precision-attack'] } },
  } });
  await rearmarAtaque();
  const pedidoDeFinta = async () => ({
    combatId: tabuleiro.id, combatantId: corpo.id, targetCombatantId: aliado.id,
    expectedVersion: await versaoMagica(), operationId: randomUUID(),
  });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 25, yFeet: 5 } } });
  await assert.rejects(fintar(jogador, await pedidoDeFinta()), /até 1,5 m/);
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 10, yFeet: 5 } } });
  const finta = async () => {
    const pedido = await pedidoDeFinta();
    await assert.rejects(fintar(defensorAtor, pedido), /seu combatente/);
    await Promise.all([fintar(jogador, pedido), fintar(jogador, pedido)]);
    const marca = await prisma.effectInstance.findFirstOrThrow({ where: { sourceId: pedido.operationId } });
    outrosEfeitos.push(marca.id);
    return marca;
  };
  const fintaDeArma = await finta();
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  const bonusGasto = await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } });
  assert.equal(economyOf(bonusGasto.turnEconomy).bonusActionUsed, true);
  await assert.rejects(resolveAttack(jogador, { ...await atacando(), fighterManeuver: 'precision-attack' }, { roll: () => 20 }), /já usa Ataque de Finta/);
  const ataqueDaFinta = await resolveAttack(jogador, { ...await atacando(), attackId: 'weapon:lanca' }, { roll: () => 20 });
  assert.ok(ataqueDaFinta.result?.advantage && ataqueDaFinta.result.critical);
  assert.equal(ataqueDaFinta.result.components[0]?.breakdown.parts.find(parte => parte.label === 'Ataque de Finta')?.rolls.length, 2);
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: fintaDeArma.id } })).endReason, 'consumed');
  await rearmarAtaque();
  const fintaMagica = await finta();
  const conjuracaoFintada = await prisma.spellCast.create({ data: {
    spellId: magiaDeFixture, casterEntityKind: 'character', casterEntityId: ficha.id,
    targets: [alvoMagico, alvoMagico, alvoMagico], combatId: tabuleiro.id, combatantId: corpo.id,
    spellAttackBonus: 5, spellLevel: 2, castAtLevel: 2, castingTimeKind: 'action',
    fingerprint: fixture, operationId: randomUUID(), status: 'resolving',
  } });
  conjuracoes.push(conjuracaoFintada.id);
  const ataquesFintados = await prisma.$transaction(async db => {
    const fonte = await loadEntity(fonteMagica, db);
    const alvo = await loadEntity(alvoMagico, db);
    return resolveAttackDamageSpell(db, conjuracaoFintada, { caster: fonte, assignments: [alvo, alvo, alvo] },
      definicaoDeFixture, { roll: sides => sides === 20 ? 20 : 1 });
  });
  const ataques = ataquesFintados.snapshot.attacks;
  assert.deepEqual(ataques.map(ocorrencia => ocorrencia.attack.mode), ['advantage', 'normal', 'normal']);
  assert.equal(ataques[0]!.damage?.components[0]?.finta?.dados.length, 2);
  assert.equal(ataques[1]!.damage?.components[0]?.finta, undefined);
  const magiaFintada = parseSpellResolutionSnapshot(ataquesFintados.cast.resolutionSnapshot);
  assert.ok(magiaFintada?.kind === 'attack-damage' && magiaFintada.attacks[0]?.damage?.components[0]?.finta);
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: fintaMagica.id } })).endReason, 'consumed');
  await rearmarAtaque();
  const fintaSemAtaque = await finta();
  await passarTurno();
  assert.equal((await prisma.effectInstance.findUniqueOrThrow({ where: { id: fintaSemAtaque.id } })).endReason, 'duration-expired');
  console.log('Ataque de Finta: alcance, gasto único, crítico, ataque mágico e expiração aprovados.');
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0, legendaryWindow: Prisma.DbNull } });
  await prisma.character.update({ where: { id: ficha.id }, data: {
    armorClass: 14, hpCurrent: 100, classState: { choices: { maneuvers: ['evasive-footwork'] } },
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: {
    sideKey: 'mesa', turnEconomy: onTurnStart(9), spatialPosition: { xFeet: 10, yFeet: 5 },
  } });
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
    sideKey: 'inimigos', turnEconomy: onTurnStart(9), spatialPosition: { xFeet: 15, yFeet: 5 },
  } });
  await prisma.combatant.updateMany({ where: { id: { in: [aliado.id, defensor.id] } }, data: {
    spatialPosition: { xFeet: 30, yFeet: 25 },
  } });
  const pedidoEvasivo = {
    combatId: tabuleiro.id, combatantId: corpo.id, expectedVersion: await versaoMagica(), operationId: randomUUID(),
    path: [{ xFeet: 5, yFeet: 5 }, { xFeet: 0, yFeet: 5 }], passosEvasivos: true as const,
  };
  await assert.rejects(commitVoluntaryMovement(defensorAtor, pedidoEvasivo), /seu|dono/);
  assert.equal(await bonusCaPassosEvasivos(prisma, tabuleiro.id, corpo.id), 0);
  const [recebido, repetido] = await Promise.all([
    commitVoluntaryMovement(jogador, pedidoEvasivo), commitVoluntaryMovement(jogador, pedidoEvasivo),
  ]);
  assert.deepEqual(recebido.movement.passosEvasivos, repetido.movement.passosEvasivos);
  assert.ok(recebido.pending && recebido.movement.passosEvasivos);
  const dadoEvasivo = recebido.movement.passosEvasivos.dado;
  assert.equal(await bonusCaPassosEvasivos(prisma, tabuleiro.id, corpo.id), dadoEvasivo);
  const oaEvasiva = await prisma.reactionOpportunity.findFirstOrThrow({ where: {
    combatId: tabuleiro.id, moverCombatantId: corpo.id, reactorCombatantId: npcAliado.id, status: 'pending',
  } });
  const opcoesEvasivas = oaEvasiva.options as { attackId: string }[];
  const respostaEvasiva = await resolveOpportunityAttack(ator, tabuleiro.id, oaEvasiva.id, {
    expectedVersion: await versaoMagica(), operationId: randomUUID(), attackId: opcoesEvasivas[0]!.attackId,
  });
  assert.equal(respostaEvasiva.result?.targetArmorClass, 14 + dadoEvasivo);
  assert.equal(await bonusCaPassosEvasivos(prisma, tabuleiro.id, corpo.id), 0);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  assert.equal((await prisma.character.findUniqueOrThrow({ where: { id: ficha.id } })).armorClass, 14);
  console.log('Trabalho de Pés Evasivo: gasto único, CA durante ataque de oportunidade e encerramento aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classState: { choices: { maneuvers: ['parry'] } }, dexterity: 18, hpCurrent: 100, hpMax: 100,
  } });
  const prepararAparar = async () => {
    await prisma.combatant.update({ where: { id: corpo.id }, data: {
      turnEconomy: onTurnStart(9), spatialPosition: { xFeet: 10, yFeet: 5 },
    } });
    await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
      initiative: 99, turnEconomy: onTurnStart(9), spatialPosition: { xFeet: 15, yFeet: 5 }, spatialVisibility: 'master-only',
    } });
    await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0, legendaryWindow: Prisma.DbNull } });
  };
  await prepararAparar();
  assert.deepEqual(distribuirAparar([{ rawAmount: 4 }, { rawAmount: 2 }], 1, 5), [
    { indice: 1, abatido: 2 }, { indice: 0, abatido: 3 },
  ]);
  const ataqueAparado = attackSchema.parse({
    combatId: tabuleiro.id, attackerCombatantId: npcAliado.id, targetCombatantId: corpo.id,
    attackId: 'golpe', expectedVersion: await versaoMagica(), operationId: randomUUID(),
  });
  assert.equal((await resolveAttack(ator, ataqueAparado, { roll: () => 20 })).result, null);
  assert.equal((await atual()).hpCurrent, 100);
  const cartaDeAparar = async () => (await resolutionRequestsForCombat(jogador, tabuleiro.id)).requests
    .find(card => card.combatInspiration?.kind === 'parry')?.combatInspiration;
  const carta = await cartaDeAparar();
  assert.ok(carta && carta.canDecide);
  assert.equal(carta.label, 'Ataque corpo a corpo');
  assert.equal(carta.natural, 0);
  assert.ok(!(await resolutionRequestsForCombat(defensorAtor, tabuleiro.id)).requests.some(item => item.combatInspiration?.kind === 'parry'));
  const decisaoAparar = async () => ({
    expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
    operationId: randomUUID(), action: 'use' as const,
  });
  const respostaAparar = await decisaoAparar();
  await assert.rejects(decideValor(ator, tabuleiro.id, ataqueAparado.operationId, respostaAparar), /beneficiário/);
  const [aparado, replayAparado] = await Promise.all([
    decideValor(jogador, tabuleiro.id, ataqueAparado.operationId, respostaAparar),
    decideValor(jogador, tabuleiro.id, ataqueAparado.operationId, respostaAparar),
  ]);
  assert.equal(aparado.result, null);
  assert.equal(replayAparado.result, null);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  assert.ok(100 - (await atual()).hpCurrent <= Math.max(0, carta.total - 5));
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy).reactionAvailable, false);
  await prepararAparar();
  assert.ok(definicaoDeFixture.resolution.kind === 'attack-damage');
  const magiaCorpoACorpo = {
    ...definicaoDeFixture, resolution: {
      ...definicaoDeFixture.resolution,
      attacks: { count: { kind: 'fixed', count: 1 } },
      attack: { ...definicaoDeFixture.resolution.attack, kind: 'melee' },
      damage: { ...definicaoDeFixture.resolution.damage, components: definicaoDeFixture.resolution.damage.components.map(
        ({ scaling: _escala, ...componente }) => componente,
      ) },
    },
  } as typeof definicaoDeFixture;
  SPELL_EXECUTION_DEFINITIONS[magiaDeFixture] = magiaCorpoACorpo;
  const fonteDoAparar = { kind: 'combatant' as const, id: npcAliado.id };
  const magiaAparada = await prisma.spellCast.create({ data: {
    spellId: magiaDeFixture, casterEntityKind: 'combatant', casterEntityId: npcAliado.id,
    targets: [fonteMagica], combatId: tabuleiro.id, combatantId: npcAliado.id,
    spellAttackBonus: 5, spellLevel: 2, castAtLevel: 2, castingTimeKind: 'action',
    fingerprint: fixture, operationId: randomUUID(), status: 'resolving',
  } });
  conjuracoes.push(magiaAparada.id);
  const magicoPendente = await prisma.$transaction(async db => {
    const fonte = await loadEntity(fonteDoAparar, db);
    const alvo = await loadEntity(fonteMagica, db);
    return resolveAttackDamageSpell(db, magiaAparada, { caster: fonte, assignments: [alvo] },
      magiaCorpoACorpo, { roll: sides => sides === 20 ? 20 : 1 });
  });
  assert.equal(magicoPendente.cast.status, 'resolving');
  const cartaMagica = await cartaDeAparar();
  assert.equal(cartaMagica?.label, 'Ataque corpo a corpo');
  assert.equal(cartaMagica?.operationId, magiaAparada.id);
  const segredo = await decideValor(jogador, tabuleiro.id, magiaAparada.id, await decisaoAparar());
  assert.equal(segredo.cast, undefined);
  const magiaResolvida = parseSpellResolutionSnapshot((await prisma.spellCast.findUniqueOrThrow({ where: { id: magiaAparada.id } })).resolutionSnapshot);
  assert.ok(magiaResolvida?.kind === 'attack-damage');
  assert.equal(magiaResolvida.attacks[0]?.damage?.finalDamage, 0);
  assert.equal(magiaResolvida.attacks[0]?.damage?.components[0]?.aparar?.abatido, cartaMagica!.total);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 2);
  console.log('Aparar: decisões privadas, redução por parcela, arma e magia corpo a corpo aprovadas.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classState: { choices: { maneuvers: ['riposte'] } },
  } });
  const erroEmArma = async () => {
    await prepararAparar();
    await prisma.combatant.update({ where: { id: npcAliado.id }, data: { spatialVisibility: 'public' } });
    const tentativa = { ...ataqueAparado, expectedVersion: await versaoMagica(), operationId: randomUUID() };
    const resultado = await resolveAttack(ator, tentativa, { roll: () => 1 });
    assert.equal(resultado.result?.hit, false);
    const oferta = (await reactionOpportunitiesForCombat(jogador, tabuleiro.id)).opportunities.find(card => card.kind === 'fighter-riposte');
    assert.ok(oferta?.actionable);
    assert.ok(!(await reactionOpportunitiesForCombat(defensorAtor, tabuleiro.id)).opportunities.some(card => card.kind === 'fighter-riposte'));
    assert.ok(oferta.options.some(opcao => opcao.attackId === 'weapon:lanca'));
    return oferta;
  };
  const recusaDoContraAtaque = await erroEmArma();
  await declineOpportunity(jogador, tabuleiro.id, recusaDoContraAtaque.id, { expectedVersion: await versaoMagica(), operationId: randomUUID() });
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'] ?? 0, 0);
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy).reactionAvailable, true);
  const revidar = await erroEmArma();
  const respostaContraAtaque = { expectedVersion: await versaoMagica(), attackId: 'weapon:lanca', operationId: randomUUID() };
  await assert.rejects(resolveOpportunityAttack(ator, tabuleiro.id, revidar.id, respostaContraAtaque), /Somente o proprietário/);
  const contraAtaques = await Promise.all([
    resolveOpportunityAttack(jogador, tabuleiro.id, revidar.id, respostaContraAtaque, { roll: () => 20 }),
    resolveOpportunityAttack(jogador, tabuleiro.id, revidar.id, respostaContraAtaque, { roll: () => 20 }),
  ]);
  assert.equal(contraAtaques[0]!.result?.damageRolled, contraAtaques[1]!.result?.damageRolled);
  assert.ok(contraAtaques[0]!.result?.components[0]?.breakdown.parts.some(parte => parte.label === 'Contra-ataque'));
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  const economiaContraAtaque = economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy);
  assert.equal(economiaContraAtaque.reactionAvailable, false);
  assert.equal(economiaContraAtaque.actionsUsed, 0);
  assert.equal(economiaContraAtaque.bonusActionUsed, false);
  await prepararAparar();
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: { spatialVisibility: 'public' } });
  const magiaErrada = await prisma.spellCast.create({ data: {
    spellId: magiaDeFixture, casterEntityKind: 'combatant', casterEntityId: npcAliado.id,
    targets: [fonteMagica], combatId: tabuleiro.id, combatantId: npcAliado.id,
    spellAttackBonus: 5, spellLevel: 2, castAtLevel: 2, castingTimeKind: 'action',
    fingerprint: fixture, operationId: randomUUID(), status: 'resolving',
  } });
  conjuracoes.push(magiaErrada.id);
  await prisma.$transaction(async db => {
    const fonte = await loadEntity(fonteDoAparar, db);
    const alvo = await loadEntity(fonteMagica, db);
    return resolveAttackDamageSpell(db, magiaErrada, { caster: fonte, assignments: [alvo] }, magiaCorpoACorpo, { roll: () => 1 });
  });
  const magicoErrado = (await reactionOpportunitiesForCombat(jogador, tabuleiro.id)).opportunities.find(card => card.kind === 'fighter-riposte');
  assert.ok(magicoErrado?.actionable);
  await declineOpportunity(jogador, tabuleiro.id, magicoErrado.id,
    { expectedVersion: await versaoMagica(), operationId: randomUUID() });
  console.log('Contra-ataque: erro de arma ou magia corpo a corpo, privacidade, recusa, gasto único e dano de arma aprovados.');
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
    initiative: null, spatialVisibility: 'master-only', spatialPosition: { xFeet: 10, yFeet: 0 },
  } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0, legendaryWindow: Prisma.DbNull } });
  await prisma.character.update({ where: { id: ficha.id }, data: { classState: { choices: { maneuvers: ['sweeping-attack'] } } } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { spatialPosition: { xFeet: 5, yFeet: 5 } } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 10, yFeet: 5 } } });
  await prisma.combatant.update({ where: { id: defensor.id }, data: { spatialPosition: { xFeet: 10, yFeet: 10 } } });
  const amplo = async (ca: number) => {
    await prisma.character.update({ where: { id: protetor.ficha.id }, data: { hpCurrent: 100, hpMax: 100, armorClass: ca } });
    await rearmarAtaque();
    const pedido = { ...await atacando(), attackId: 'weapon:lanca' };
    let d20s = 0;
    assert.equal((await resolveAttack(jogador, pedido, { roll: () => { d20s++; return 20; } })).inspirationPending, true);
    assert.equal(d20s, 1);
    const janela = (await resolutionRequestsForCombat(jogador, tabuleiro.id)).requests
      .flatMap(card => card.inspirationDecision?.manobras ?? []).find(opcao => opcao.id === 'sweeping-attack');
    assert.deepEqual(janela?.alvos?.map(alvo => alvo.id), [defensor.id]);
    const decisao = {
      expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
      expectedTestVersion: 1 as const, operationId: randomUUID(), useInspiration: true,
      manobra: 'sweeping-attack' as const,
    };
    await assert.rejects(decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, { ...decisao, alvoSecundarioId: npcAliado.id }), /segundo alvo/);
    const executado = await decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, { ...decisao, alvoSecundarioId: defensor.id });
    const habilidade = await prisma.character.findUniqueOrThrow({ where: { id: protetor.ficha.id } });
    assert.equal(executado.result?.attackRoll, 20);
    assert.ok(!executado.result?.components.some(parcela => parcela.breakdown.parts.some(parte => parte.label === 'Ataque Amplo')));
    await decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, { ...decisao, alvoSecundarioId: defensor.id });
    assert.equal((await prisma.character.findUniqueOrThrow({ where: { id: protetor.ficha.id } })).hpCurrent, habilidade.hpCurrent);
    return 100 - habilidade.hpCurrent;
  };
  const danoAmplo = await amplo(10);
  assert.ok(danoAmplo >= 1 && danoAmplo <= 8);
  assert.equal(await amplo(50), 0);
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 2);
  console.log('Ataque Amplo: seleção espacial, CA secundária, dano isolado, privacidade e replay aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: { classState: { choices: { maneuvers: ['pushing-attack'] } } } });
  const empurrar = async (pes: 0 | 5 | 10 | 15, total: number) => {
    await prisma.combatant.update({ where: { id: aliado.id }, data: {
      spatialPosition: { xFeet: 10, yFeet: 5 }, turnEconomy: { ...onTurnStart(9), movementUsed: 3 },
    } });
    await rearmarAtaque();
    const pedido = { ...await atacando(), attackId: 'weapon:lanca' };
    assert.equal((await resolveAttack(jogador, pedido, { roll: () => 20 })).inspirationPending, true);
    const d = await decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, {
      expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
      expectedTestVersion: 1, operationId: randomUUID(), useInspiration: true,
      manobra: 'pushing-attack', empurrarPes: pes,
    });
    assert.ok(d.result?.components[0]?.breakdown.parts.some(parte => parte.label === 'Ataque de Empurrão'));
    const pendencia = await prisma.pendingEffectSave.findUnique({ where: { operationId: `maneuver:${pedido.operationId}` } });
    if (!pes) { assert.equal(pendencia, null); return null; }
    assert.equal(pendencia?.ability, 'strength');
    const resolucao = await resolvePendingEffectSave(pendencia!.id, total);
    assert.equal((await resolvePendingEffectSave(pendencia!.id, total)).replayed, true);
    return resolucao;
  };
  const antesEmpurrao = await prisma.reactionOpportunity.count({ where: { combatId: tabuleiro.id } });
  assert.equal((await empurrar(15, 30))?.empurrao, undefined);
  const forcado = await empurrar(15, 0);
  assert.deepEqual(forcado?.empurrao?.trecho.to, { xFeet: 25, yFeet: 5 });
  assert.deepEqual((await prisma.combatant.findUniqueOrThrow({ where: { id: aliado.id } })).spatialPosition, { xFeet: 25, yFeet: 5 });
  await prisma.combatant.update({ where: { id: defensor.id }, data: { spatialPosition: { xFeet: 20, yFeet: 5 } } });
  assert.deepEqual((await empurrar(15, 0))?.empurrao?.trecho.to, { xFeet: 15, yFeet: 5 });
  assert.equal(await empurrar(0, 0), null);
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: aliado.id } })).turnEconomy).movementUsed, 3);
  assert.equal(await prisma.reactionOpportunity.count({ where: { combatId: tabuleiro.id } }), antesEmpurrao);
  console.log('Ataque de Empurrão: distância escolhida, salvaguarda, obstrução, zero gasto e ausência de reação aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classes: [mestreDaBatalha(11)], classState: { choices: { maneuvers: ['commanders-strike'] } },
  } });
  await prisma.character.update({ where: { id: protetor.ficha.id }, data: {
    inventory: [{
      id: 'arco-comando', name: 'Arco fixture', slot: 'hand1', category: 'Arma', quantity: 1,
      details: { weaponType: 'ranged', damageDie: 6, rangeNormal: 24, rangeLong: 96 },
    }],
  } });
  await prisma.combatant.update({ where: { id: defensor.id }, data: {
    spatialPosition: { xFeet: 10, yFeet: 10 }, turnEconomy: onTurnStart(9), sideKey: 'mesa',
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: { sideKey: 'mesa' } });
  await rearmarAtaque();
  const abertura = { ...await atacando(), attackId: 'weapon:lanca' };
  const inicioDaAcao = await resolveAttack(jogador, abertura, { roll: () => 1 });
  assert.ok(inicioDaAcao.result);
  const acaoEscolhida = economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy).attackAction;
  assert.ok(acaoEscolhida);
  const ordem = {
    combatId: tabuleiro.id, combatantId: corpo.id, targetCombatantId: defensor.id,
    operationId: randomUUID(), expectedVersion: await versaoMagica(),
  };
  const ordens = await Promise.all([comandar(jogador, ordem), comandar(jogador, ordem)]);
  assert.equal(ordens.filter(item => item.replayed).length, 1);
  const economiaComando = economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: corpo.id } })).turnEconomy);
  assert.equal(economiaComando.actionsUsed, 1);
  assert.equal(economiaComando.bonusActionUsed, true);
  assert.deepEqual(economiaComando.attackAction, { attackActionId: acaoEscolhida.attackActionId, attacksMade: 2, attacksAllowed: 3 });
  assert.equal(normalizeClassState((await atual()).classState).used['superiority-dice'], 1);
  const cartaComando = (await reactionOpportunitiesForCombat(defensorAtor, tabuleiro.id)).opportunities.find(card => card.kind === 'fighter-commanders-strike');
  assert.ok(cartaComando?.actionable && cartaComando.options.some(item => item.attackId === 'weapon:arco-comando' && item.targetCombatantId === aliado.id));
  assert.ok(!cartaComando.options.some(item => item.targetCombatantId === npcAliado.id));
  const disparo = {
    expectedVersion: await versaoMagica(), attackId: 'weapon:arco-comando',
    targetCombatantId: aliado.id, operationId: randomUUID(),
  };
  await assert.rejects(resolveOpportunityAttack(jogador, tabuleiro.id, cartaComando.id, disparo), /seu personagem/);
  const tiro = await resolveOpportunityAttack(defensorAtor, tabuleiro.id, cartaComando.id, disparo, { roll: () => 20 });
  assert.ok(tiro.result);
  assert.ok(tiro.result.components[0]?.breakdown.parts.some(parte => parte.label === 'Ataque de Comando'));
  assert.equal((await resolveOpportunityAttack(defensorAtor, tabuleiro.id, cartaComando.id, disparo)).result?.damageRolled, tiro.result.damageRolled);
  const economiaDoAliado = economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: defensor.id } })).turnEconomy);
  assert.equal(economiaDoAliado.reactionAvailable, false);
  assert.equal(economiaDoAliado.actionsUsed, 0);
  assert.equal(economiaDoAliado.attackAction, null);
  console.log('Ataque de Comando: renúncia ao ataque, gasto único, arma à distância, escolha e economia do aliado aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classState: { choices: { maneuvers: ['maneuvering-attack'] } },
  } });
  await prisma.combatant.update({ where: { id: defensor.id }, data: {
    spatialPosition: { xFeet: 10, yFeet: 10 }, turnEconomy: { ...onTurnStart(9), movementUsed: 6 },
  } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: {
    spatialPosition: { xFeet: 30, yFeet: 30 }, sideKey: 'mesa', turnEconomy: onTurnStart(9),
  } });
  await prisma.combatant.update({ where: { id: corpo.id }, data: {
    spatialPosition: { xFeet: 10, yFeet: 5 },
  } });
  await prisma.combatant.update({ where: { id: npcAliado.id }, data: {
    spatialPosition: { xFeet: 15, yFeet: 5 }, spatialVisibility: 'public', sideKey: 'inimigos', turnEconomy: onTurnStart(9),
  } });
  const outroInimigo = await prisma.combatant.create({ data: {
    combatId: tabuleiro.id, creatureId: npc.id, kind: 'NPC', name: 'Outro inimigo manobrado',
    sideKey: 'inimigos', hpCurrent: 20, spatialPosition: { xFeet: 15, yFeet: 10 },
    turnEconomy: onTurnStart(9),
  } });
  await rearmarAtaque();
  const golpeManobrado = { ...await atacando(), targetCombatantId: npcAliado.id, attackId: 'weapon:lanca' };
  assert.equal((await resolveAttack(jogador, golpeManobrado, { roll: () => 20 })).inspirationPending, true);
  const aliadosManobra = (await resolutionRequestsForCombat(jogador, tabuleiro.id)).requests
    .flatMap(card => card.inspirationDecision?.manobras ?? []).find(opcao => opcao.id === 'maneuvering-attack')?.alvos;
  assert.ok(aliadosManobra?.some(alvo => alvo.id === defensor.id) && !aliadosManobra.some(alvo => alvo.id === npcAliado.id));
  const ofertaManobrada = await decideWeaponInspiration(jogador, tabuleiro.id, golpeManobrado.operationId, {
    expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
    expectedTestVersion: 1, operationId: randomUUID(), useInspiration: true,
    manobra: 'maneuvering-attack', alvoSecundarioId: defensor.id,
  });
  assert.ok(ofertaManobrada.result?.components[0]?.breakdown.parts.some(parte => parte.label === 'Ataque Manobrado'));
  const caminhoConcedido = (await reactionOpportunitiesForCombat(defensorAtor, tabuleiro.id)).opportunities.find(card => card.kind === 'fighter-maneuvering-attack');
  assert.ok(caminhoConcedido?.actionable);
  const pedidoManobrado = {
    combatId: tabuleiro.id, combatantId: defensor.id, expectedVersion: await versaoMagica(), operationId: randomUUID(),
    manobraMovimentoId: caminhoConcedido.id,
    path: [{ xFeet: 5, yFeet: 10 }, { xFeet: 0, yFeet: 10 }],
  };
  await assert.rejects(commitVoluntaryMovement(jogador, pedidoManobrado), /seu personagem/);
  const alargado = { ...pedidoManobrado, path: [...pedidoManobrado.path, { xFeet: 0, yFeet: 15 }, { xFeet: 0, yFeet: 20 }] };
  await assert.rejects(commitVoluntaryMovement(defensorAtor, alargado), /Movimento insuficiente/);
  const [manobrado, manobradoReplay] = await Promise.all([
    commitVoluntaryMovement(defensorAtor, pedidoManobrado), commitVoluntaryMovement(defensorAtor, pedidoManobrado),
  ]);
  assert.ok(manobrado.pending && manobradoReplay.pending);
  assert.equal(manobrado.movement.concedido?.limitePes, 15);
  const atacamNaPausa = await prisma.reactionOpportunity.findMany({ where: {
    combatId: tabuleiro.id, moverCombatantId: defensor.id, kind: 'opportunity-attack', status: 'pending',
  } });
  assert.deepEqual(atacamNaPausa.map(janela => janela.reactorCombatantId), [outroInimigo.id]);
  await declineOpportunity(ator, tabuleiro.id, atacamNaPausa[0]!.id, { expectedVersion: await versaoMagica(), operationId: randomUUID() });
  const aliadoMovido = await prisma.combatant.findUniqueOrThrow({ where: { id: defensor.id } });
  assert.deepEqual(aliadoMovido.spatialPosition, { xFeet: 0, yFeet: 10 });
  assert.equal(economyOf(aliadoMovido.turnEconomy).movementUsed, 6);
  assert.equal(economyOf(aliadoMovido.turnEconomy).reactionAvailable, false);
  console.log('Ataque Manobrado: Reação isolada, metade do deslocamento, exceção do alvo e retomada aprovados.');
  await prisma.character.update({ where: { id: ficha.id }, data: {
    classState: { choices: { maneuvers: ['disarming-attack'] } },
  } });
  const atorDoCavaleiro = { userId: outro.usuario.id, username: outro.usuario.username, role: 'PLAYER' as const };
  await prisma.character.update({ where: { id: outro.ficha.id }, data: {
    classes: [{ classKey: 'fighter', level: 10, subclass: 'eldritch-knight' }],
    inventory: [{ ...espada, id: 'arma-objetivo', quantity: 1 }, { ...escudo, id: 'escudo-objetivo', quantity: 1 }],
    classState: { choices: { 'weapon-bond-items': ['arma-objetivo'] } }, hpCurrent: 300, hpMax: 300,
  } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { spatialPosition: { xFeet: 10, yFeet: 0 }, turnEconomy: onTurnStart(9) } });
  const desarmar = async (itemDesarmeId: string | undefined, total: number, targetCombatantId = aliado.id) => {
    await rearmarAtaque();
    const pedido = { ...await atacando(), attackId: 'weapon:lanca', targetCombatantId };
    assert.equal((await resolveAttack(jogador, pedido, { roll: () => 20 })).inspirationPending, true);
    const resposta = {
      expectedCombatVersion: await versaoMagica(), expectedVersion: (await atual()).version,
      expectedTestVersion: 1 as const, operationId: randomUUID(), useInspiration: true,
      manobra: 'disarming-attack' as const,
    };
    const opcoes = (await resolutionRequestsForCombat(jogador, tabuleiro.id)).requests
      .flatMap(card => card.inspirationDecision?.manobras ?? []).find(opcao => opcao.id === 'disarming-attack');
    if (itemDesarmeId) assert.ok(opcoes?.alvos?.some(item => item.id === itemDesarmeId));
    else assert.equal(opcoes?.alvos, undefined);
    await assert.rejects(decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, { ...resposta, itemDesarmeId: 'adulterado' }), /objetos empunhados/);
    const ataque = await decideWeaponInspiration(jogador, tabuleiro.id, pedido.operationId, { ...resposta, ...(itemDesarmeId ? { itemDesarmeId } : {}) });
    assert.ok(ataque.result?.components[0]?.breakdown.parts.some(parte => parte.label === 'Ataque Desarmante'));
    const pendencia = await prisma.pendingEffectSave.findUniqueOrThrow({ where: { operationId: `maneuver:${pedido.operationId}` } });
    assert.equal(pendencia.ability, 'strength');
    const final = await resolvePendingEffectSave(pendencia.id, total);
    assert.ok((await resolvePendingEffectSave(pendencia.id, total)).replayed);
    return final;
  };
  assert.equal((await desarmar('arma-objetivo', 1)).desarme, undefined);
  assert.equal(await armaVinculadaNoChao(prisma, outro.ficha.id, 'arma-objetivo'), null);
  const protegido = await loadEntity(alvoMagico);
  await mutateMechanicalState(ator, {
    entity: alvoMagico, action: 'apply', condition: 'incapacitated', operationId: randomUUID(),
    expectedVersion: protegido.version, expectedCombatVersion: await versaoMagica(),
  });
  assert.ok((await desarmar('arma-objetivo', 1)).desarme);
  const armaDerrubada = await armaVinculadaNoChao(prisma, outro.ficha.id, 'arma-objetivo');
  assert.ok(armaDerrubada?.posicao && armaDerrubada.item.id === 'arma-objetivo');
  outrosEfeitos.push(armaDerrubada.efeitoId);
  assert.equal((await opcoesVinculo(atorDoCavaleiro)).vinculos.find(item => item.id === 'arma-objetivo')?.name, espada.name);
  assert.ok((await resolutionRequestsForCombat(atorDoCavaleiro, tabuleiro.id)).requests.some(card => card.groundItem?.id === armaDerrubada.efeitoId));
  assert.ok(!(await resolutionRequestsForCombat(defensorAtor, tabuleiro.id)).requests.some(card => card.groundItem?.id === armaDerrubada.efeitoId));
  await prisma.character.update({ where: { id: outro.ficha.id }, data: { mechanicalState: {} } });
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 1 } });
  await prisma.combatant.update({ where: { id: aliado.id }, data: { turnEconomy: onTurnStart(9) } });
  const invocacaoDoChao = {
    action: 'summon' as const, armaId: 'arma-objetivo', mao: 'hand1' as const,
    expectedVersion: (await fichaAtualizada()).version, expectedCombatVersion: await versaoMagica(), operationId: randomUUID(),
  };
  await Promise.all([executarVinculo(atorDoCavaleiro, invocacaoDoChao), executarVinculo(atorDoCavaleiro, invocacaoDoChao)]);
  assert.equal(await armaVinculadaNoChao(prisma, outro.ficha.id, 'arma-objetivo'), null);
  assert.equal((await opcoesVinculo(atorDoCavaleiro)).armas.filter(item => item.id === 'arma-objetivo' && item.slot === 'hand1').length, 1);
  assert.equal(economyOf((await prisma.combatant.findUniqueOrThrow({ where: { id: aliado.id } })).turnEconomy).bonusActionUsed, true);
  await prisma.combat.update({ where: { id: tabuleiro.id }, data: { currentIndex: 0 } });
  assert.ok((await desarmar('escudo-objetivo', 1)).desarme);
  const objetoComum = (await objetosDoCombate(prisma, tabuleiro.id)).find(objeto => objeto.fichaId === outro.ficha.id);
  assert.ok(objetoComum);
  outrosEfeitos.push(objetoComum.id);
  await endEffectsSourcedByEntity({ kind: 'character', id: ficha.id });
  assert.ok((await objetosDoCombate(prisma, tabuleiro.id)).some(objeto => objeto.id === objetoComum.id));
  const recuperar = { combatId: tabuleiro.id, itemId: objetoComum.id, expectedVersion: await versaoMagica(), operationId: randomUUID() };
  await assert.rejects(recuperarObjetoDerrubado(atorDoCavaleiro, recuperar), /Mestre confirma/);
  await recuperarObjetoDerrubado(ator, recuperar);
  assert.equal((await recuperarObjetoDerrubado(ator, recuperar)).replayed, true);
  assert.equal(((await fichaAtualizada()).inventory as { id: string; slot: string | null }[])
    .find(item => item.id === 'escudo-objetivo')?.slot, null);
  console.log('Ataque Desarmante: escolha, sigilo, proteção do Vínculo, objeto único no chão e recuperação aprovados.');
  console.log('Regressões da classe base, Campeão, Armas Grandes e início de turno aprovadas.');
} finally {
  await prisma.effectInstance.deleteMany({ where: { OR: [
    { id: { in: outrosEfeitos } }, { groupId: { in: combates.map(id => `dropped:${id}`) } },
  ] } });
  await prisma.pendingEffectSave.deleteMany({ where: {
    groupId: { in: combates.map(id => `fighter-maneuver:${id}`) },
    operationId: { startsWith: 'maneuver:' },
  } });
  delete SPELL_EXECUTION_DEFINITIONS[magiaDeFixture];
  const gruposDeMagia = await prisma.spellCast.findMany({
    where: { id: { in: conjuracoes }, effectGroupId: { not: null } },
    select: { effectGroupId: true },
  });
  await prisma.pendingEffectSave.deleteMany({ where: { spellCastId: { in: conjuracoes } } });
  await prisma.spellCast.deleteMany({ where: { id: { in: conjuracoes } } });
  await prisma.effectInstance.deleteMany({ where: { groupId: { in: gruposDeMagia.flatMap(item => item.effectGroupId ? [item.effectGroupId] : []) } } });
  await prisma.effectInstance.deleteMany({ where: { sourceEntityId: { in: fontesDeGolpe }, definitionId: 'feature.eldritch-strike' } });
  await prisma.combat.deleteMany({ where: { id: { in: combates } } });
  if (npcId) await prisma.creature.delete({ where: { id: npcId } });
  if (localidadeId) await prisma.locality.delete({ where: { id: localidadeId } });
  await prisma.region.delete({ where: { id: regiao.id } });
  await prisma.character.deleteMany({ where: { userId: { in: usuarios } } });
  await prisma.user.deleteMany({ where: { id: { in: usuarios } } });
  await prisma.$disconnect();
}

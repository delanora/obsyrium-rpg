import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { toCharacterDto } from '../modules/characters/characters.dto.js';
import { tableRollSchema } from '../modules/dice/dice.schema.js';
import { rollTableDice } from '../modules/dice/dice.service.js';
import { previewRollModifiers } from '../modules/dice/roll-modifier-view.js';
import { applyClassSkillProficiencies, expertiseOptionsFor, getMulticlassFeatures } from '../modules/shared/classes.js';
import { normalizeSkills } from '../modules/shared/dnd5e.js';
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
setBroadcaster({
  toUser() {}, toPlayers() {}, toMasters() {}, toTable() {},
  presence() {}, disconnectUser() {},
});

const bruxo = { classKey: 'warlock', subclass: 'fiend', level: 2 };
const bardo = { classKey: 'bard', subclass: '', level: 2 };
const escolhas = { 'eldritch-invocations': ['beguiling-influence', 'devils-sight'] };
const base = normalizeSkills({ deception: { proficient: true, expertise: true } });
const efetivas = applyClassSkillProficiencies(base, getMulticlassFeatures([bruxo, bardo]), escolhas);
assert.equal(base.persuasion.proficient, false);
assert.equal(efetivas.persuasion.proficient, true);
assert.deepEqual(efetivas.deception, base.deception);
assert.deepEqual(efetivas.performance, base.performance);
assert.deepEqual(applyClassSkillProficiencies(base, getMulticlassFeatures([bardo]), escolhas), base);
assert.deepEqual(applyClassSkillProficiencies(
  base, getMulticlassFeatures([{ ...bruxo, level: 1 }, bardo]), escolhas,
), base);
assert.ok(expertiseOptionsFor(Object.keys(efetivas).filter(chave => efetivas[chave].proficient), [])
  .some(opcao => opcao.key === 'persuasion'));

let usuarioId: string | undefined;
let personagemId: string | undefined;
try {
  const usuario = await prisma.user.create({ data: {
    username: 'bruxo_' + randomUUID(), passwordHash: 'fixture', displayName: 'Bruxo de teste', role: 'PLAYER',
  } });
  usuarioId = usuario.id;
  const personagem = await prisma.character.create({ data: {
    userId: usuario.id, name: 'Bruxo de teste', charisma: 16, classes: [bruxo, bardo],
    classState: { choices: escolhas }, skills: base as unknown as Prisma.InputJsonValue,
  } });
  personagemId = personagem.id;
  const ficha = toCharacterDto(personagem);
  assert.equal(ficha.skills.persuasion.proficient, false);
  assert.equal(ficha.derived.skills.persuasion.total, 5);
  assert.equal(ficha.derived.skills.deception.total, 7);
  assert.equal(ficha.derived.skills.performance.total, 4);
  const ator = { userId: usuario.id, role: 'PLAYER' as const, username: usuario.username, displayName: usuario.displayName };
  const pedido = tableRollSchema.parse({
    kind: 'skill', skillKey: 'persuasion', ability: 'charisma', dice: [{ sides: 20 }], bonus: 0,
    entity: { kind: 'character', id: personagem.id },
  });
  const previa = await previewRollModifiers(ator, pedido);
  assert.ok(previa.view.cards.some(card => card.label === 'Proficiência' && card.value === 2));
  const rolagem = await rollTableDice(ator, pedido);
  assert.equal(rolagem.bonus, 5);
  assert.equal(rolagem.total, rolagem.dice[0]!.value + 5);
  const semBruxo = toCharacterDto({ ...personagem, classes: [bardo] });
  assert.equal(semBruxo.derived.skills.persuasion.total, 4);
  assert.equal(semBruxo.derived.skills.deception.total, 7);
  console.log('Influência Sedutora: ficha, multiclasse, prévia, rolagem e remoção da concessão aprovadas.');
} finally {
  if (personagemId) await prisma.character.delete({ where: { id: personagemId } });
  if (usuarioId) await prisma.user.delete({ where: { id: usuarioId } });
  await prisma.$disconnect();
}

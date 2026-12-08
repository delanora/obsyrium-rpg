import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { loadCombatById } from '../combat/combat-load.js';
import { combatantDeathState } from '../combat/combat.dto.js';
import { grupoPresencaFeerica } from '../combat/manobra-save.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { evaluateCombatArea } from '../combat/spatial/area-query.service.js';
import { occupiedSpaceOf } from '../combat/spatial/occupied-space.js';
import { combatSpatialIndex } from '../combat/spatial/spatial-distance.service.js';
import { publishPendingEffectSaves } from '../effects/pending-effect-saves.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { normalizeClassState, normalizeClassEntries, totalCharacterLevel } from '../shared/classes.js';
import { deriveConditionEffects, entitySchema, type MechanicalEntity } from '../shared/conditions.js';
import { deathStateOf } from '../shared/death.js';
import { abilityModifier, proficiencyBonus } from '../shared/dnd5e.js';
import { nivelDoPatrono } from '../shared/warlock-patrons.js';
import { castingTurnContext, commitCastingEconomy } from '../spells/execution/spell-casting-economy.js';
import { effectiveAbilitiesOf } from './armor-class.js';
import { characterClassAdjustments } from './characters.dto.js';

type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };
const recursoId = 'fey-presence';
const tipo = 'feature.fey-presence';
const base = {
  expectedVersion: z.number().int().nonnegative(), expectedCombatVersion: z.number().int().nonnegative().nullable(),
  operationId: z.string().uuid(), condicao: z.enum(['charmed', 'frightened']),
};
export const presencaFeericaSchema = z.discriminatedUnion('modo', [
  z.object({ ...base, modo: z.literal('grid'), graus: z.number().int().min(0).max(359), incluirOrigem: z.boolean() }).strict(),
  z.object({ ...base, modo: z.literal('assistido'), alvos: z.array(entitySchema).max(100), areaConfirmada: z.literal(true) }).strict(),
]);
type Pedido = z.infer<typeof presencaFeericaSchema>;

async function fichaDaArquifada(ator: Ator, fichaId?: string) {
  if (fichaId && ator.role !== 'MASTER') throw new HttpError('Somente o Mestre acessa outra ficha.', 403, 'FORBIDDEN');
  const ficha = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId } });
  if (!ficha || !nivelDoPatrono(ficha.classes, 'archfey'))
    throw new HttpError('Presença Feérica indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
  return ficha;
}

export async function opcoesPresencaFeerica(ator: Ator, fichaId?: string) {
  const ficha = await fichaDaArquifada(ator, fichaId);
  const carregada = await loadEntity({ kind: 'character', id: ficha.id });
  const combate = carregada.combat ? await loadCombatById(carregada.combat.id) : null;
  const grid = combate?.status === 'ACTIVE' && combatSpatialIndex(combate).scene.mode === 'grid-2d';
  let alvos: (MechanicalEntity & { nome: string })[] = [];
  if (ator.role === 'MASTER' && !grid) {
    if (combate) alvos = combate.combatants.map(unit => unit.characterId
      ? { kind: 'character', id: unit.characterId, nome: unit.name }
      : { kind: 'combatant', id: unit.id, nome: unit.name });
    else {
      const [fichas, criaturas] = await Promise.all([
        prisma.character.findMany({ select: { id: true, name: true } }),
        prisma.creature.findMany({ select: { id: true, name: true } }),
      ]);
      alvos = [...fichas.map(alvo => ({ kind: 'character' as const, id: alvo.id, nome: alvo.name })),
        ...criaturas.map(alvo => ({ kind: 'creature' as const, id: alvo.id, nome: alvo.name }))];
    }
  }
  return { version: ficha.version, combatVersion: combate?.version ?? null,
    modo: grid ? 'grid' : 'assistido', alvos,
    usos: characterClassAdjustments(ficha).resources.find(recurso => recurso.id === recursoId)?.remaining ?? 0 };
}

export async function usarPresencaFeerica(ator: Ator, input: Pedido, fichaId?: string) {
  if (input.modo === 'assistido' && ator.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma a área sem grid.', 403, 'FORBIDDEN');
  const original = await fichaDaArquifada(ator, fichaId);
  const entidade = { kind: 'character' as const, id: original.id };
  const inicial = await loadEntity(entidade);
  const { expectedVersion, expectedCombatVersion, operationId, ...decisao } = input;
  const chave = { characterId_operationId: { characterId: original.id, operationId } };
  const fingerprint = JSON.stringify({ ator: ator.userId, ...decisao });
  const resultado = await prisma.$transaction(async db => {
    if (inicial.combat) await db.$queryRaw`SELECT id FROM combats WHERE id = ${inicial.combat.id} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM characters WHERE id = ${original.id} FOR UPDATE`;
    const recibo = await db.characterOperation.findUnique({ where: chave });
    if (recibo) {
      if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint)
        throw new HttpError('A chave já pertence a outra decisão.', 409, 'IDEMPOTENCY_KEY_REUSED');
      return { ...(recibo.result as { version: number }), replayed: true, alvos: [] };
    }
    const ficha = await db.character.findUniqueOrThrow({ where: { id: original.id } });
    const carregada = await loadEntity(entidade, db);
    if (ficha.version !== expectedVersion || carregada.combat?.id !== inicial.combat?.id ||
        (carregada.combat?.version ?? null) !== expectedCombatVersion || !ficha.creationFinalized)
      throw new HttpError('Ficha ou encontro mudou. Confira a área novamente.', 409, 'CONFLICT');
    if (!nivelDoPatrono(ficha.classes, 'archfey')) throw new HttpError('Presença Feérica indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
    if (ficha.hpCurrent <= 0 || deathStateOf(ficha.deathState).dead || !deriveConditionEffects(carregada.state).canAct)
      throw new HttpError('O Bruxo precisa estar apto a agir.', 409, 'FEATURE_INCAPACITATED');
    const ajustes = characterClassAdjustments(ficha);
    const recurso = ajustes.resources.find(item => item.id === recursoId);
    if (!recurso?.remaining) throw new HttpError('Presença Feérica recupera em descanso curto ou longo.', 409, 'INSUFFICIENT_RESOURCE');
    const combate = carregada.combat ? await loadCombatById(carregada.combat.id, db) : null;
    const turno = await castingTurnContext(db, carregada);
    if (combate && !turno?.isCasterTurn) throw new HttpError('Aguarde o turno do Bruxo.', 409, 'FEATURE_OUT_OF_TURN');
    const indice = combate ? combatSpatialIndex(combate) : null;
    const grid = indice?.scene.mode === 'grid-2d';
    if (grid !== (input.modo === 'grid')) throw new HttpError('Use o modo de área do encontro atual.', 409, 'AREA_CONTEXT_UNSUPPORTED');
    let referencias: MechanicalEntity[];
    if (input.modo === 'grid' && combate && turno && indice) {
      const corpo = indice.bodies.get(`combatant:${turno.combatantId}`);
      const box = corpo && occupiedSpaceOf(corpo.position, corpo.size);
      if (!box) throw new HttpError('Posicione o Bruxo na grade.', 409, 'AREA_SOURCE_REQUIRED');
      const angle = input.graus * Math.PI / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const metadeX = (box.maxXFeet - box.minXFeet) / 2;
      const metadeY = (box.maxYFeet - box.minYFeet) / 2;
      const raio = Math.min(metadeX / Math.abs(dx), metadeY / Math.abs(dy));
      const origem = { xFeet: box.minXFeet + metadeX + dx * raio, yFeet: box.minYFeet + metadeY + dy * raio };
      referencias = evaluateCombatArea(combate, {
        origin: origem, angle, shape: { kind: 'cube', sizeFeet: 10 }, casterCombatantId: turno.combatantId,
      }, [turno.combatantId]).candidates.filter(alvo => alvo.affected === 'pass')
        .map(({ kind, id }) => entitySchema.parse({ kind, id }));
      if (input.incluirOrigem) referencias.push(entidade);
    } else if (input.modo === 'assistido') {
      referencias = input.alvos;
    } else throw new HttpError('Área indisponível.', 409, 'AREA_CONTEXT_UNSUPPORTED');

    const mortesDoCombate = new Set(combate?.combatants.filter(unidade => combatantDeathState(unidade).dead)
      .map(unidade => unidade.characterId ? `character:${unidade.characterId}` : `combatant:${unidade.id}`));
    const alvos = new Map<string, MechanicalEntity>();
    for (const referencia of referencias) {
      const alvo = await loadEntity(referencia, db);
      const key = `${alvo.entity.kind}:${alvo.entity.id}`;
      const morto = combate ? mortesDoCombate.has(key) : alvo.entity.kind === 'character'
        ? deathStateOf((await db.character.findUniqueOrThrow({ where: { id: alvo.entity.id }, select: { deathState: true } })).deathState).dead
        : alvo.hpCurrent <= 0;
      if (alvo.combat?.id !== carregada.combat?.id || alvo.state.familiarNoCombate?.recolhido || morto) {
        if (input.modo === 'assistido') throw new HttpError('O alvo precisa estar presente.', 409, 'FEATURE_TARGET_INVALID');
        continue;
      }
      alvos.set(key, alvo.entity);
    }
    if (turno) await commitCastingEconomy(db, turno, 'action');
    const estado = normalizeClassState(ficha.classState);
    estado.used[recursoId] = recurso.used + 1;
    const salvo = await db.character.updateMany({ where: { id: ficha.id, version: ficha.version },
      data: { classState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
    if (!salvo.count) throw new HttpError('Ficha alterada durante a Presença Feérica.', 409, 'CONFLICT');
    const cd = 8 + proficiencyBonus(totalCharacterLevel(normalizeClassEntries(ficha.classes))) +
      abilityModifier(effectiveAbilitiesOf(ficha, ajustes).charisma);
    for (const [key, alvo] of alvos) await db.pendingEffectSave.create({ data: {
      definitionId: `${tipo}.${input.condicao}`, sourceLabel: 'Presença Feérica', ability: 'wisdom', dc: cd,
      casterLabel: ficha.name, casterEntityKind: entidade.kind, casterEntityId: entidade.id,
      targetEntityKind: alvo.kind, targetEntityId: alvo.id, operationId: `fey:${operationId}:${key}`,
      fingerprint, visibility: alvo.kind === 'character' ? 'public' : 'private', createdBy: ator.userId,
      ...(combate ? { groupId: grupoPresencaFeerica(combate.id), resolutionSnapshot: { turnoDaManobra: combate.turnSequence } } : {}),
    } });
    if (combate) await appendCombatJournal({ combatId: combate.id, actorName: ficha.name, action: tipo,
      message: 'Usou Presença Feérica.', }, db);
    const snapshot = { version: ficha.version + 1 };
    await db.characterOperation.create({ data: { characterId: ficha.id, operationId, type: tipo,
      requestFingerprint: fingerprint, result: snapshot } });
    return { ...snapshot, replayed: false, alvos: [...alvos.values()] };
  });
  if (!resultado.replayed) {
    await publishCharacter(original.id);
    await publishPendingEffectSaves(resultado.alvos);
    await refreshCombatForEffects();
  }
  return { version: resultado.version, replayed: resultado.replayed };
}

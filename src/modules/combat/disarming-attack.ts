import { publishCharacter, runCombatOperation, type CombatActor } from './combat.service.js';
import type { PendingEffectSave, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../../lib/http-error.js';
import { inventoryItemSchema, inventoryListSchema } from '../characters/characters.schema.js';
import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { endEffectInstances } from '../effects/effect-lifecycle.js';
import { EQUIPAMENTO_NO_CHAO } from '../effects/definitions/registry.js';
import { appendCombatJournal } from './combat-journal.js';
import { toCombatDto, type CombatantSourced } from './combat.dto.js';
import { loadCombatById } from './combat-load.js';
import { parseStoredPosition } from './spatial/occupied-space.js';

const equipamentoNoChaoSchema = z.object({
  item: inventoryItemSchema,
  combateId: z.string(),
  cenaId: z.string().nullable(),
  posicao: z.object({ xFeet: z.number(), yFeet: z.number() }).nullable(),
  planoConfirmado: z.boolean().optional(),
});

export function objetoNoChao(valor: unknown) {
  const resultado = equipamentoNoChaoSchema.safeParse(valor);
  return resultado.success ? resultado.data : null;
}

export function objetosEmpunhados(alvo: CombatantSourced) {
  const inventario = inventoryListSchema.safeParse(alvo.character?.inventory ?? alvo.creature?.inventory);
  return inventario.success ? inventario.data.filter(item => item.quantity > 0 && (item.slot === 'hand1' || item.slot === 'hand2')) : [];
}

export async function desarmarAposSalvaguarda(db: Prisma.TransactionClient, pendente: PendingEffectSave) {
  const combateId = pendente.groupId?.slice('fighter-maneuver:'.length);
  const solicitado = (pendente.resolutionSnapshot as { itemDesarmeId?: string } | null)?.itemDesarmeId;
  if (!combateId) return null;
  const combate = await loadCombatById(combateId, db);
  const alvo = combate.combatants.find(unidade => pendente.targetEntityKind === 'character'
    ? unidade.characterId === pendente.targetEntityId : unidade.id === pendente.targetEntityId);
  if (!alvo || combate.status !== 'ACTIVE') return null;
  const log = (message: string) => appendCombatJournal({
    combatId: combateId, actorName: pendente.casterLabel ?? 'Guerreiro', action: 'disarming-attack', message,
    ...(pendente.visibility === 'private' ? { private: true } : {}),
  }, db);
  const empunhados = objetosEmpunhados(alvo);
  const escolhido = solicitado ?? (empunhados.length === 1 ? empunhados[0]!.id : undefined);
  const ficha = alvo.character;
  const npc = alvo.creature;
  const unicoNpc = !ficha && npc && await db.combatant.count({ where: {
    creatureId: npc.id, combat: { status: 'ACTIVE' },
  } }) === 1;
  if (!escolhido || (!ficha && !unicoNpc)) {
    await log('Ataque Desarmante · o Mestre confirma qual objeto empunhado cai aos pés do alvo.');
    return null;
  }
  const vinculado = ficha && getMulticlassFeatures(normalizeClassEntries(ficha.classes)).some(recurso => recurso.id === 'weapon-bond') &&
    normalizeClassState(ficha.classState).choices['weapon-bond-items']?.includes(escolhido);
  if (ficha && vinculado && !deriveConditionEffects(ficha.mechanicalState).incapacitated && ficha.hpCurrent > 0) {
    await log('Ataque Desarmante · o Vínculo com Arma impede o desarme.');
    return null;
  }

  const inventario = inventoryListSchema.parse(ficha?.inventory ?? npc!.inventory);
  const segurado = empunhados.find(item => item.id === escolhido);
  if (!segurado) {
    await log('Ataque Desarmante · o objeto escolhido já saiu das mãos do alvo.');
    return null;
  }
  const novoInventario = segurado.quantity === 1 ? inventario.filter(item => item.id !== segurado.id) :
    inventario.map(item => item.id === segurado.id ? { ...item, quantity: item.quantity - 1, slot: null } : item);
  const objeto = { ...segurado, id: segurado.quantity === 1 ? segurado.id : randomUUID(),
    quantity: 1, slot: null, backpackX: null, backpackY: null };
  const data = { inventory: novoInventario as unknown as Prisma.InputJsonValue, version: { increment: 1 } };
  const alterado = ficha
    ? await db.character.updateMany({ where: { id: ficha.id, version: ficha.version }, data })
    : await db.creature.updateMany({ where: { id: npc!.id, version: npc!.version }, data });
  if (!alterado.count) throw new HttpError('A ficha mudou antes do desarme.', 409, 'CONFLICT');
  await db.effectInstance.create({ data: {
    definitionId: EQUIPAMENTO_NO_CHAO, groupId: 'dropped:' + combateId, label: objeto.name + ' no chão',
    sourceType: 'feature', sourceId: pendente.id, sourceLabel: 'Ataque Desarmante',
    sourceEntityKind: 'character', sourceEntityId: pendente.casterEntityId, targetEntityKind: ficha ? 'character' : 'creature', targetEntityId: ficha?.id ?? npc!.id,
    visibility: 'private', modifiers: [], conditions: [],
    durationSnapshot: {
      item: objeto, combateId, cenaId: combate.scene?.id ?? null, posicao: parseStoredPosition(alvo.spatialPosition),
    } as unknown as Prisma.InputJsonValue,
  } });
  await db.combat.update({ where: { id: combateId }, data: { version: { increment: 1 } } });
  await log('Ataque Desarmante · ' + objeto.name + ' caiu aos pés do alvo.');
  return { combateId, fichaId: ficha?.id ?? null };
}

export async function armaVinculadaNoChao(db: Prisma.TransactionClient, fichaId: string, itemId: string) {
  const efeitos = await db.effectInstance.findMany({
    where: { definitionId: EQUIPAMENTO_NO_CHAO, targetEntityKind: 'character', targetEntityId: fichaId, status: 'active',
      durationSnapshot: { path: ['item','id'], equals: itemId } },
    take: 2,
  });
  if (efeitos.length !== 1) return null;
  const efeito = efeitos[0]!;
  const objeto = objetoNoChao(efeito.durationSnapshot);
  return objeto ? { efeitoId: efeito.id, ...objeto } : null;
}

export async function recolherObjetoDoChao(db: Prisma.TransactionClient, efeitoId: string) {
  await db.$queryRaw`SELECT id FROM effect_instances WHERE id = ${efeitoId} FOR UPDATE`;
  const removido = await endEffectInstances({ id: efeitoId, definitionId: EQUIPAMENTO_NO_CHAO }, 'consumed', db);
  if (removido.length !== 1) throw new HttpError('O objeto já saiu do chão.', 409, 'CONFLICT');
}

export async function objetosDoCombate(
  db: Prisma.TransactionClient, combateId: string, fichasDoUsuario?: readonly string[],
) {
  const efeitos = await db.effectInstance.findMany({
    where: { definitionId: EQUIPAMENTO_NO_CHAO, groupId: 'dropped:' + combateId, status: 'active',
      ...(fichasDoUsuario ? { targetEntityKind: 'character', targetEntityId: { in: [...fichasDoUsuario] } } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });
  return efeitos.flatMap(efeito => {
    const objeto = objetoNoChao(efeito.durationSnapshot);
    if (!objeto) return [];
    return [{ id: efeito.id, nome: objeto.item.name, fichaId: efeito.targetEntityId,
      tipo: efeito.targetEntityKind as 'character' | 'creature', criadoEm: efeito.createdAt.toISOString() }];
  });
}

export async function devolverObjetoAoPortador(
  db: Prisma.TransactionClient, combateId: string, efeitoId: string,
) {
  const efeito = await db.effectInstance.findFirst({
    where: { id: efeitoId, definitionId: EQUIPAMENTO_NO_CHAO, groupId: 'dropped:' + combateId, status: 'active' },
  });
  const objeto = objetoNoChao(efeito?.durationSnapshot);
  if (!efeito || !objeto) throw new HttpError('Objeto no chão indisponível.', 404, 'NOT_FOUND');
  const alvo = efeito.targetEntityKind === 'character'
    ? await db.character.findUnique({ where: { id: efeito.targetEntityId } })
    : await db.creature.findUnique({ where: { id: efeito.targetEntityId } });
  if (!alvo) throw new HttpError('Portador do objeto indisponível.', 404, 'NOT_FOUND');
  const inventario = inventoryListSchema.parse(alvo.inventory);
  if (inventario.some(item => item.id === objeto.item.id) || inventario.length >= 300)
    throw new HttpError('O inventário já possui este objeto ou está cheio.', 409, 'CONFLICT');
  await recolherObjetoDoChao(db, efeito.id);
  const where = { id: alvo.id, version: alvo.version };
  const data = { inventory: [...inventario, objeto.item] as unknown as Prisma.InputJsonValue, version: { increment: 1 } };
  const escrito = efeito.targetEntityKind === 'character'
    ? await db.character.updateMany({ where, data }) : await db.creature.updateMany({ where, data });
  if (!escrito.count) throw new HttpError('O inventário mudou durante a recuperação.', 409, 'CONFLICT');
  await appendCombatJournal({ combatId: combateId, actorName: alvo.name, action: 'recover-disarmed-equipment',
    message: objeto.item.name + ' foi recolhido do chão.',
    private: efeito.targetEntityKind !== 'character',
  }, db);
  return efeito.targetEntityKind === 'character' ? alvo.id : null;
}

export async function recuperarObjetoDerrubado(actor: CombatActor, input: {
  combatId: string; expectedVersion: number; operationId: string; itemId: string;
}) {
  if (actor.role !== 'MASTER') throw new HttpError('O Mestre confirma quem recolheu o objeto.', 403, 'FORBIDDEN');
  const resultado = await runCombatOperation(actor, input, 'recover-disarmed-equipment', async (db, combate) => {
    const fichaId = await devolverObjetoAoPortador(db, combate.id, input.itemId);
    return { combat: toCombatDto(await loadCombatById(combate.id, db), actor.role), fichaId };
  });
  if (!resultado.replayed && resultado.fichaId) await publishCharacter(resultado.fichaId);
  return resultado;
}

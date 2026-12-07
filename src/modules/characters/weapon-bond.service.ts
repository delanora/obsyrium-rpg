import { armaVinculadaNoChao, recolherObjetoDoChao } from '../combat/disarming-attack.js';
import type { Character, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { deriveConditionEffects } from '../shared/conditions.js';
import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { isWeaponCategory } from '../shared/weapon-attacks.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { castingTurnContext, commitCastingEconomy } from '../spells/execution/spell-casting-economy.js';
import { inventoryListSchema } from './characters.schema.js';

const base = {
  expectedVersion: z.number().int().nonnegative(),
  operationId: z.string().uuid(),
  armaId: z.string().trim().min(1).max(120),
};

export const weaponBondSchema = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('start') }).strict(),
  z.object({ ...base, action: z.literal('cancel') }).strict(),
  z.object({ ...base, action: z.literal('confirm-location'), mesmoPlano: z.literal(true) }).strict(),
  z.object({
    ...base, action: z.literal('confirm'), substituirId: z.string().trim().min(1).max(120).optional(),
    ritualConfirmado: z.literal(true),
  }).strict(),
  z.object({
    ...base, action: z.literal('summon'), mao: z.enum(['hand1', 'hand2']),
    expectedCombatVersion: z.number().int().nonnegative().nullable(),
  }).strict(),
]);

type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };
const tipoOperacao = 'feature.weapon-bond';
const chaveVinculos = 'weapon-bond-items';
const chaveRitual = 'weapon-bond-pending';

function experienciaDaFicha(ficha: Character) {
  if (!getMulticlassFeatures(normalizeClassEntries(ficha.classes)).some(recurso => recurso.id === 'weapon-bond'))
    throw new HttpError('Vínculo com Arma exige Cavaleiro Arcano de nível 3.', 403, 'FEATURE_NOT_AVAILABLE');
  const estado = normalizeClassState(ficha.classState);
  return {
    estado,
    vinculos: [...new Set(estado.choices[chaveVinculos] ?? [])].slice(0, 2),
    pendente: estado.choices[chaveRitual]?.[0] ?? null,
    inventario: inventoryListSchema.parse(ficha.inventory),
  };
}

async function fichaDoVinculo(ator: Ator, personagemId?: string) {
  if (personagemId && ator.role !== 'MASTER')
    throw new HttpError('Somente o Mestre administra o ritual de outra ficha.', 403, 'FORBIDDEN');
  const ficha = await prisma.character.findUnique({ where: personagemId ? { id: personagemId } : { userId: ator.userId } });
  if (!ficha) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  return ficha;
}

function itemVinculavel(item: z.infer<typeof inventoryListSchema>[number]) {
  return item.quantity === 1 && (isWeaponCategory(item.category) || !!item.details.weaponType);
}

export async function opcoesVinculo(ator: Ator, personagemId?: string) {
  const ficha = await fichaDoVinculo(ator, personagemId);
  const { vinculos, pendente, inventario } = experienciaDaFicha(ficha);
  const portador = await loadEntity({ kind: 'character', id: ficha.id });
  const armas = inventario.filter(itemVinculavel).map(({ id, name, slot }) => ({ id, name, slot }));
  return {
    version: ficha.version, combatVersion: portador.combat?.version ?? null, pendente, armas,
    vinculos: await Promise.all(vinculos.map(async id => {
      const arma = armas.find(arma => arma.id === id);
      if (arma) return arma;
      const noChao = await armaVinculadaNoChao(prisma, ficha.id, id);
      return { id, name: noChao?.item.name ?? 'Arma fora do inventário', slot: null,
        ...(noChao ? { noChao: true, planoConfirmado: noChao.planoConfirmado ?? false } : {}) };
    })),
  };
}

/** O ritual usa confirmação narrativa do Mestre. A invocação movimenta o mesmo item. */
export async function executarVinculo(ator: Ator, input: z.infer<typeof weaponBondSchema>, personagemId?: string) {
  if ((input.action === 'confirm' || input.action === 'confirm-location') && ator.role !== 'MASTER')
    throw new HttpError('Somente o Mestre confirma o ritual ou o plano da arma.', 403, 'FORBIDDEN');
  const original = await fichaDoVinculo(ator, personagemId);
  const chave = { characterId_operationId: { characterId: original.id, operationId: input.operationId } };
  const { expectedVersion, operationId, ...pedido } = input;
  const fingerprint = JSON.stringify({ autor: ator.userId, ...pedido });
  const replay = (recibo: { type: string; requestFingerprint: string; result: unknown }) => {
    if (recibo.type !== tipoOperacao || recibo.requestFingerprint !== fingerprint)
      throw new HttpError('Chave reutilizada com outro vínculo ou autor.', 409, 'IDEMPOTENCY_KEY_REUSED');
    return { ...(recibo.result as { version: number; armasVinculadas: string[] }), replayed: true };
  };
  const anterior = await prisma.characterOperation.findUnique({ where: chave });
  if (anterior) return replay(anterior);

  let resultado;
  try {
    resultado = await prisma.$transaction(async db => {
      const anterior = await db.characterOperation.findUnique({ where: chave });
      if (anterior) return replay(anterior);
      const ficha = await db.character.findUniqueOrThrow({ where: { id: original.id } });
      if (ficha.version !== expectedVersion) throw new HttpError('A ficha mudou durante o Vínculo com Arma.', 409, 'CONFLICT');
      const { estado, vinculos, pendente, inventario } = experienciaDaFicha(ficha);
      const armaDoInventario = inventario.find(item => item.id === input.armaId && itemVinculavel(item));
      const noChao = !armaDoInventario && vinculos.includes(input.armaId) && ['summon','confirm-location'].includes(input.action)
        ? await armaVinculadaNoChao(db, ficha.id, input.armaId) : null;
      const arma = armaDoInventario ?? noChao?.item;
      if (input.action === 'cancel') {
        if (pendente !== input.armaId) throw new HttpError('O ritual informado não está em andamento.', 409, 'CONFLICT');
        delete estado.choices[chaveRitual];
      } else if (input.action === 'confirm-location') {
        if (!noChao) throw new HttpError('O sistema não encontrou o objeto vinculado no chão.', 409, 'WEAPON_BOND_LOCATION_UNKNOWN');
        const { efeitoId, ...localizacao } = noChao;
        const confirmado = await db.effectInstance.updateMany({
          where: { id: efeitoId, status: 'active' },
          data: { durationSnapshot: { ...localizacao, planoConfirmado: true } as unknown as Prisma.InputJsonValue },
        });
        if (!confirmado.count) throw new HttpError('O objeto mudou de localização.', 409, 'CONFLICT');
      } else {
        const portador = await loadEntity({ kind: 'character', id: ficha.id }, db);
        if (portador.hpCurrent <= 0 || !deriveConditionEffects(portador.state).canAct)
          throw new HttpError('O Cavaleiro Arcano está incapacitado.', 409, 'CONFLICT');
        if (!arma) {
          throw new HttpError(input.action === 'summon'
            ? 'A arma não está no inventário. O Mestre precisa confirmar localização, posse e plano da arma original.'
            : 'Escolha uma arma individual do inventário.', 409, 'WEAPON_BOND_LOCATION_UNKNOWN');
        }
        if (input.action === 'start') {
          if (pendente || vinculos.includes(arma.id)) throw new HttpError('Já há um ritual em andamento ou essa arma já está vinculada.', 409, 'CONFLICT');
          estado.choices[chaveRitual] = [arma.id];
        } else if (input.action === 'confirm') {
          if (pendente !== arma.id) throw new HttpError('O ritual informado não está em andamento.', 409, 'CONFLICT');
          if (vinculos.length === 2 && (!input.substituirId || !vinculos.includes(input.substituirId)))
            throw new HttpError('Escolha qual dos dois vínculos anteriores será desfeito.', 409, 'CONFLICT');
          estado.choices[chaveVinculos] = [...vinculos.filter(id => id !== input.substituirId), arma.id];
          delete estado.choices[chaveRitual];
        } else {
          if (!vinculos.includes(arma.id)) throw new HttpError('Essa arma não está vinculada.', 409, 'CONFLICT');
          if (noChao && !noChao.planoConfirmado) {
            const encontro = portador.combat && await db.combat.findUnique({ where: { id: portador.combat.id },
              select: { sceneId: true } });
            if (portador.combat?.id !== noChao.combateId && !(noChao.cenaId && encontro && encontro.sceneId === noChao.cenaId))
              throw new HttpError('O Mestre precisa confirmar que a arma está no mesmo plano.', 409, 'WEAPON_BOND_LOCATION_UNKNOWN');
          }
          if (arma.slot === 'hand1' || arma.slot === 'hand2') throw new HttpError('A arma já está na sua mão.', 409, 'CONFLICT');
          if (inventario.some(item => item.id !== arma.id && item.slot === input.mao))
            throw new HttpError('Escolha uma mão livre.', 409, 'CONFLICT');
          if (portador.combat) {
            const combate = portador.combat;
            if (input.expectedCombatVersion === null)
              throw new HttpError('O combate mudou. Atualize antes de invocar.', 409, 'CONFLICT');
            const bloqueio = await db.combat.updateMany({
              where: { id: combate.id, version: input.expectedCombatVersion, status: 'ACTIVE' },
              data: { version: { increment: 1 } },
            });
            if (!bloqueio.count) throw new HttpError('O combate mudou. Atualize antes de invocar.', 409, 'CONFLICT');
            const turno = await castingTurnContext(db, portador);
            if (!turno?.isCasterTurn) throw new HttpError('Aguarde o próprio turno para invocar.', 409, 'CONFLICT');
            await commitCastingEconomy(db, turno, 'bonus-action');
            await appendCombatJournal({ combatId: combate.id, actorName: ficha.name, action: tipoOperacao,
              message: `Vínculo com Arma · ${arma.name} invocada para a mão.` }, db);
          } else if (input.expectedCombatVersion !== null) {
            throw new HttpError('O combate informado já terminou.', 409, 'CONFLICT');
          }
          if (noChao) {
            await recolherObjetoDoChao(db, noChao.efeitoId);
            inventario.push(arma);
          }
          arma.slot = input.mao;
          arma.backpackX = null;
          arma.backpackY = null;
        }
      }
      const alterada = await db.character.updateMany({
        where: { id: ficha.id, version: expectedVersion },
        data: {
          classState: estado as unknown as Prisma.InputJsonValue,
          ...(input.action === 'summon' ? { inventory: inventario as unknown as Prisma.InputJsonValue } : {}),
          version: { increment: 1 },
        },
      });
      if (!alterada.count) throw new HttpError('A ficha mudou durante o Vínculo com Arma.', 409, 'CONFLICT');
      const snapshot = { version: ficha.version + 1, armasVinculadas: estado.choices[chaveVinculos] ?? [] };
      await db.characterOperation.create({ data: { characterId: ficha.id, operationId,
        type: tipoOperacao, requestFingerprint: fingerprint, result: snapshot } });
      return { ...snapshot, replayed: false };
    });
  } catch (error) {
    const anterior = await prisma.characterOperation.findUnique({ where: chave });
    if (anterior) return replay(anterior);
    throw error;
  }
  if (!resultado.replayed) {
    try {
      await publishCharacter(original.id);
      if (input.action === 'summon') await refreshCombatForEffects();
    } catch (error) { console.error('[Vínculo com Arma] falha ao notificar a operação confirmada:', error); }
  }
  return resultado;
}

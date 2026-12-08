import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { assertNoPendingWeapon } from '../combat/weapon-inspiration.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { deriveConditionEffects, mechanicalStateOf } from '../shared/conditions.js';
import { deathStateOf } from '../shared/death.js';
import { armaDoPacto, temPactoDaLamina } from '../shared/warlock-blade.js';
import { getWeapon, WEAPONS } from '../shared/weapons/index.js';
import { castingTurnContext, commitCastingEconomy } from '../spells/execution/spell-casting-economy.js';
import { inventoryListSchema } from './characters.schema.js';

const base = {
  expectedVersion: z.number().int().nonnegative(),
  expectedCombatVersion: z.number().int().nonnegative().nullable(),
  operationId: z.string().uuid(),
};
const maos = ['hand1', 'hand2'] as const;
const tipo = 'feature.pact-blade';
export const pactoLaminaSchema = z.discriminatedUnion('acao', [
  z.object({ ...base, acao: z.literal('manifestar'), forma: z.string().trim().min(1).max(60), mao: z.enum(maos) }).strict(),
  z.object({ ...base, acao: z.literal('dispensar') }).strict(),
]);

type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };

async function fichaDaLamina(ator: Ator, fichaId?: string) {
  if (fichaId && ator.role !== 'MASTER') throw new HttpError('Somente o Mestre acessa o pacto de outra ficha.', 403, 'FORBIDDEN');
  const ficha = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId } });
  if (!ficha) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  return ficha;
}

export async function opcoesLamina(ator: Ator, fichaId?: string) {
  const ficha = await fichaDaLamina(ator, fichaId);
  if (!temPactoDaLamina(ficha)) throw new HttpError('Pacto da Lâmina indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
  const portador = await loadEntity({ kind: 'character', id: ficha.id });
  const arma = armaDoPacto(ficha);
  const inventario = inventoryListSchema.parse(ficha.inventory);
  return {
    version: ficha.version,
    combatVersion: portador.combat?.version ?? null,
    arma: arma ? { ...arma, nome: getWeapon(arma.forma)?.namePt ?? arma.forma } : null,
    maosLivres: maos.filter(mao => !inventario.some(item => item.slot === mao)),
    formas: WEAPONS.filter(forma => forma.type === 'melee').map(forma => ({ id: forma.id, nome: forma.namePt })),
  };
}

export async function executarLamina(ator: Ator, input: z.infer<typeof pactoLaminaSchema>, fichaId?: string) {
  const anterior = await fichaDaLamina(ator, fichaId);
  const { expectedVersion, expectedCombatVersion, operationId, ...pedido } = input;
  const chave = { characterId_operationId: { characterId: anterior.id, operationId } };
  const fingerprint = JSON.stringify({ autor: ator.userId, ...pedido });
  const origem = await loadEntity({ kind: 'character', id: anterior.id });
  const resultado = await prisma.$transaction(async db => {
    if (origem.combat) await db.$queryRaw`SELECT id FROM combats WHERE id = ${origem.combat.id} FOR UPDATE`;
    await db.$queryRaw`SELECT id FROM characters WHERE id = ${anterior.id} FOR UPDATE`;
    const recibo = await db.characterOperation.findUnique({ where: chave });
    if (recibo) {
      if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint)
        throw new HttpError('A chave pertence a outra operação.', 409, 'IDEMPOTENCY_KEY_REUSED');
      return { ...(recibo.result as { version: number }), replayed: true };
    }
    const ficha = await db.character.findUniqueOrThrow({ where: { id: anterior.id } });
    if (ficha.version !== expectedVersion || !ficha.creationFinalized)
      throw new HttpError('A ficha mudou ou ainda está em criação.', 409, 'CONFLICT');
    if (!temPactoDaLamina(ficha)) throw new HttpError('Pacto da Lâmina indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
    const estado = mechanicalStateOf(ficha.mechanicalState);
    const portador = await loadEntity(origem.entity, db);
    if (portador.combat?.id !== origem.combat?.id || (portador.combat?.version ?? null) !== expectedCombatVersion)
      throw new HttpError('O combate mudou. Atualize a ficha e tente novamente.', 409, 'CONFLICT');
    if (portador.combat) await assertNoPendingWeapon(db, portador.combat.id);

    if (input.acao === 'manifestar') {
      if (ficha.hpCurrent <= 0 || deathStateOf(ficha.deathState).dead || !deriveConditionEffects(portador.state).canAct)
        throw new HttpError('O Bruxo precisa estar apto a agir.', 409, 'FEATURE_INCAPACITATED');
      const forma = getWeapon(input.forma);
      if (forma?.type !== 'melee') throw new HttpError('Escolha uma arma corpo a corpo do catálogo.', 400, 'VALIDATION_ERROR');
      if (inventoryListSchema.parse(ficha.inventory).some(item => item.slot === input.mao))
        throw new HttpError('Escolha uma mão livre.', 409, 'PACT_BLADE_HAND_OCCUPIED');
      if (portador.combat) {
        const turno = await castingTurnContext(db, portador);
        if (!turno?.isCasterTurn) throw new HttpError('Manifeste a arma no turno do Bruxo.', 409, 'FEATURE_OUT_OF_TURN');
        await commitCastingEconomy(db, turno, 'action');
      }
      estado.armaDoPacto = { id: randomUUID(), forma: forma.id, mao: input.mao };
    } else {
      if (!estado.armaDoPacto) throw new HttpError('Nenhuma arma pactuada está manifesta.', 409, 'PACT_BLADE_UNAVAILABLE');
      delete estado.armaDoPacto;
      if (portador.combat) await db.combat.update({ where: { id: portador.combat.id }, data: { version: { increment: 1 } } });
    }
    const atualizacao = await db.character.updateMany({
      where: { id: ficha.id, version: expectedVersion },
      data: { mechanicalState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
    });
    if (!atualizacao.count) throw new HttpError('A ficha mudou durante o Pacto da Lâmina.', 409, 'CONFLICT');
    if (portador.combat) await appendCombatJournal({
      combatId: portador.combat.id, actorName: ficha.name, action: tipo,
      message: input.acao === 'manifestar' ? 'Manifestou a arma do pacto.' : 'Dispensou a arma do pacto.',
    }, db);
    const snapshot = { version: ficha.version + 1 };
    await db.characterOperation.create({ data: {
      characterId: ficha.id, operationId, type: tipo, requestFingerprint: fingerprint, result: snapshot,
    } });
    return { ...snapshot, replayed: false };
  });
  if (!resultado.replayed) {
    await publishCharacter(anterior.id);
    await refreshCombatForEffects();
  }
  return resultado;
}

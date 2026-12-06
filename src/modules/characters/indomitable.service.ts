import type { Character, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { normalizeClassState } from '../shared/classes.js';
import { characterClassAdjustments } from './characters.dto.js';
import type { DiceActor } from '../dice/dice.service.js';
import type { TableRollInput } from '../dice/dice.schema.js';

export function indomitableResource(character: Character) {
  return characterClassAdjustments(character).resources.find(
    (resource) => resource.id === 'indomitable' && resource.remaining > 0,
  );
}

/** O recibo e o veredito são gravados pela transação da decisão. */
export async function spendIndomitable(db: Prisma.TransactionClient, character: Character) {
  const resource = indomitableResource(character);
  if (!resource) throw new HttpError('Indomável sem usos disponíveis.', 409, 'INDOMITABLE_UNAVAILABLE');
  const classState = normalizeClassState(character.classState);
  classState.used.indomitable = resource.used + 1;
  const changed = await db.character.updateMany({
    where: { id: character.id, version: character.version },
    data: { classState: classState as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (!changed.count) throw new HttpError('A ficha mudou.', 409, 'CONFLICT');
}

/** Reutiliza a prévia do resolvedor com seus modificadores aplicáveis nesta rolagem. */
export async function rerollIndomitable(
  db: Prisma.TransactionClient, character: Character, actor: DiceActor, input: TableRollInput,
  golpeMistico = false,
) {
  if (!indomitableResource(character))
    throw new HttpError('Indomável sem usos disponíveis.', 409, 'INDOMITABLE_UNAVAILABLE');
  const { rollTableDice } = await import('../dice/dice.service.js');
  const resultado = await rollTableDice(actor, { ...input, selectedEffectModifiers: undefined }, true, golpeMistico);
  if (resultado.autoFail) throw new HttpError('Não há dado para rerrolar.', 409, 'CONFLICT');
  await spendIndomitable(db, character);
  return resultado;
}

import type { Character, Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { manobrasConhecidas, perfilSuperioridade } from '../shared/battle-master.js';
import { normalizeClassEntries, normalizeClassState, totalCharacterLevel } from '../shared/classes.js';
import { rollDie } from '../shared/dice.js';
import { effectiveAbilitiesOf } from './armor-class.js';
import { characterClassAdjustments } from './characters.dto.js';

export function conheceManobra(ficha: Character, manobra: string) {
  return manobrasConhecidas(ficha.classes, ficha.classState).includes(manobra);
}

export function dadoDeSuperioridade(ficha: Character, manobra: string, atributo?: 'strength' | 'dexterity') {
  const ajustes = characterClassAdjustments(ficha);
  const classes = normalizeClassEntries(ficha.classes);
  const perfil = perfilSuperioridade(classes, effectiveAbilitiesOf(ficha, ajustes), totalCharacterLevel(classes), atributo);
  if (!perfil || !conheceManobra(ficha, manobra))
    throw new HttpError('Esta manobra não está disponível no repertório.', 403, 'MANEUVER_NOT_KNOWN');
  const recurso = ajustes.resources.find(item => item.id === 'superiority-dice');
  if (!recurso || recurso.remaining < 1)
    throw new HttpError('Sem dados de superioridade restantes.', 409, 'INSUFFICIENT_RESOURCE');
  return { perfil, estado: normalizeClassState(ficha.classState), recurso };
}

/** O chamador deve gravar a consequência da manobra nesta mesma transação. */
export async function gastarDadoDeSuperioridade(
  db: Prisma.TransactionClient, ficha: Character, manobra: string, atributo?: 'strength' | 'dexterity',
) {
  const { perfil, estado, recurso } = dadoDeSuperioridade(ficha, manobra, atributo);
  estado.used[recurso.id] = recurso.used + 1;
  const alterado = await db.character.updateMany({
    where: { id: ficha.id, version: ficha.version },
    data: { classState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (!alterado.count) throw new HttpError('A ficha mudou antes de gastar o dado de superioridade.', 409, 'CONFLICT');
  return { ...perfil, dado: rollDie(perfil.faces), restantes: recurso.remaining - 1 };
}

import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { characterClassAdjustments } from '../characters/characters.dto.js';
import { getMulticlassFeatures, normalizeClassEntries } from '../shared/classes.js';
import { effectiveMaxHp } from '../shared/conditions.js';
import { deathStateOf } from '../shared/death.js';
import { abilityModifier } from '../shared/dnd5e.js';
import { resolveHealing } from './damage-resolution.js';

/** Chamado somente após a ativação autoritativa de um novo turno. */
export async function aplicarSobrevivente(db: Prisma.TransactionClient, characterId: string) {
  const elegivel = (classes: unknown) => getMulticlassFeatures(normalizeClassEntries(classes))
    .some((feature) => feature.id === 'survivor');
  const perfil = await db.character.findUnique({ where: { id: characterId }, select: { classes: true } });
  if (!perfil || !elegivel(perfil.classes)) return 0;

  // Mantém a leitura dos PV e a cura atômicas com outras escritas da ficha.
  await db.$queryRaw`SELECT id FROM characters WHERE id = ${characterId} FOR UPDATE`;
  const character = await db.character.findUnique({ where: { id: characterId } });
  if (!character || !elegivel(character.classes) || character.hpCurrent <= 0 || deathStateOf(character.deathState).dead) return 0;
  const pvMaximos = effectiveMaxHp(
    character.hpMax + characterClassAdjustments(character).hpBonus, character.mechanicalState,
  );
  if (character.hpCurrent * 2 > pvMaximos) return 0;
  const cura = await resolveHealing(db, {
    eventId: randomUUID(),
    source: { kind: 'feature', label: 'Sobrevivente' },
    target: { kind: 'CHARACTER', id: characterId, character },
    amount: 5 + abilityModifier(character.constitution),
  });
  return cura?.finalHealing ?? 0;
}

import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/prisma.js';
import { effectiveAbilitiesOf } from '../../characters/armor-class.js';
import { characterClassAdjustments } from '../../characters/characters.dto.js';
import type { MechanicalEntity } from '../../shared/conditions.js';
import { getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from '../../shared/classes.js';
import { abilityModifier } from '../../shared/dnd5e.js';

/** Lê somente escolhas concedidas pelo nível atual do Bruxo. */
export async function eldritchBlastInvocations(
  spellId: string,
  caster: MechanicalEntity,
  db: Prisma.TransactionClient = prisma,
): Promise<{ rangeFeet?: number; damageBonus?: number; podeEmpurrar?: true }> {
  if (spellId !== 'eldritch-blast' || caster.kind !== 'character') return {};
  const character = await db.character.findUniqueOrThrow({ where: { id: caster.id } });
  const { choices } = normalizeClassState(character.classState);
  const invocations = new Set(getMulticlassFeatures(normalizeClassEntries(character.classes))
    .filter(feature => feature.classKey === 'warlock' && /^eldritch-invocations(?:-|$)/.test(feature.id))
    .flatMap(feature => choices[feature.id] ?? []));
  return {
    ...(invocations.has('repelling-blast') ? { podeEmpurrar: true } : {}),
    ...(invocations.has('eldritch-spear') ? { rangeFeet: 300 } : {}),
    ...(invocations.has('agonizing-blast') ? {
      damageBonus: abilityModifier(effectiveAbilitiesOf(character, characterClassAdjustments(character)).charisma),
    } : {}),
  };
}

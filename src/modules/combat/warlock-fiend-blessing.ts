import type { Prisma } from '@prisma/client';
import { effectiveAbilitiesOf } from '../characters/armor-class.js';
import { characterClassAdjustments } from '../characters/characters.dto.js';
import { HttpError } from '../../lib/http-error.js';
import { abilityModifier } from '../shared/dnd5e.js';
import { nivelDoPatrono } from '../shared/warlock-patrons.js';
import { appendCombatJournal } from './combat-journal.js';
import { loadCombatById } from './combat-load.js';
import { grantTemporaryHp, type DamageResolutionTarget } from './damage-resolution.js';
import { combatantRelationOf } from './spatial/spatial-movement.js';

export async function concederBencaoDoCorruptor(
  db: Prisma.TransactionClient, autorId: string, alvo: DamageResolutionTarget, publicacoes?: Set<string>,
) {
  const bruxo = await db.character.findUnique({ where: { id: autorId } });
  const nivel = nivelDoPatrono(bruxo?.classes, 'fiend');
  if (!bruxo || nivel < 1 || alvo.character?.id === autorId) return;
  const participante = await db.combatant.findFirst({
    where: { characterId: autorId, combat: { status: 'ACTIVE' } }, select: { id: true, combatId: true },
  });
  if (!participante) return;
  const combate = await loadCombatById(participante.combatId, db);
  const origem = combate.combatants.find(unidade => unidade.id === participante.id);
  const destino = combate.combatants.find(unidade => alvo.character
    ? unidade.characterId === alvo.character.id : unidade.id === alvo.id);
  if (!origem || !destino || combatantRelationOf(origem, destino) !== 'hostile') return;
  const carisma = effectiveAbilitiesOf(bruxo, characterClassAdjustments(bruxo)).charisma;
  const quantidade = Math.max(1, nivel + abilityModifier(carisma));
  if (bruxo.hpTemp >= quantidade) return;
  if (!await grantTemporaryHp(db, bruxo, quantidade)) {
    throw new HttpError('A ficha mudou durante a Bênção do Um Sombrio.', 409, 'CONFLICT');
  }
  publicacoes?.add(bruxo.id);
  await appendCombatJournal({
    combatId: combate.id, actorName: bruxo.name, action: 'dark-ones-blessing',
    message: `Bênção do Um Sombrio · ${quantidade} PV temporários.`,
  }, db);
}

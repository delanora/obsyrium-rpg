import type { Prisma } from '@prisma/client';
import { conheceManobra, dadoDeSuperioridade } from '../characters/combat-superiority.service.js';
import { characterClassAdjustments } from '../characters/characters.dto.js';
import { economyOf } from '../shared/action-economy.js';
import { combatantCanReact, type CombatantSourced, type CombatSourced } from './combat.dto.js';
import { combatSpatialIndex, evaluateEntityDistance } from './spatial/spatial-distance.service.js';
import { opportunityAttackProfilesOf } from './spatial/opportunity-openers.js';

import { CONTRA_ATAQUE } from './reaction-kinds.js';

export function contraAtaqueDisponivel(reator: CombatantSourced) {
  const ficha = reator.character;
  if (!ficha || !combatantCanReact(reator) || !economyOf(reator.turnEconomy).reactionAvailable ||
      !conheceManobra(ficha, 'riposte') ||
      !characterClassAdjustments(ficha).resources.some(recurso => recurso.id === 'superiority-dice' && recurso.remaining > 0)) return null;
  return dadoDeSuperioridade(ficha, 'riposte');
}

export async function abrirContraAtaque(
  db: Prisma.TransactionClient, combate: CombatSourced, fonte: CombatantSourced, reator: CombatantSourced, eventoId: string,
) {
  if (!contraAtaqueDisponivel(reator)) return;
  const distancia = evaluateEntityDistance(combatSpatialIndex(combate),
    { kind: 'combatant', id: reator.id }, { kind: 'combatant', id: fonte.id });
  const opcoes = opportunityAttackProfilesOf(reator)
    .filter(perfil => distancia.status !== 'known' || distancia.distanceFeet <= perfil.reachFeet)
    .map(perfil => ({ id: perfil.attackId, attackId: perfil.attackId, label: perfil.attackName,
      description: 'Contra-ataque: um ataque corpo a corpo com sua Reação e um dado de superioridade.',
      reachFeet: perfil.reachFeet }));
  if (!opcoes.length) return;
  // Uma origem oculta só pode ser identificada ao jogador após decisão do Mestre.
  const precisaConfirmar = distancia.status !== 'known' || fonte.spatialVisibility === 'master-only';
  await db.reactionOpportunity.create({ data: {
    combatId: combate.id, moverCombatantId: fonte.id, reactorCombatantId: reator.id, reactorUserId: reator.ownerUserId,
    kind: CONTRA_ATAQUE, reachFeet: Math.max(...opcoes.map(opcao => opcao.reachFeet)),
    orderIndex: combate.turnSequence ?? 0, options: opcoes,
    visibilityStatus: precisaConfirmar ? 'unknown' : 'known-visible', resolution: { eventoId },
  } });
}

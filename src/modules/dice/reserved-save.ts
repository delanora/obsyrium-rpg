import type { DiceRollDto } from './dice.dto.js';

/** Resposta privada ao dono: somente a confirmação da decisão. */
export function hideReservedSave(roll: DiceRollDto): DiceRollDto {
  return {
    id: roll.id, actorUserId: roll.actorUserId, actorName: '', clientId: null,
    kind: 'save', label: 'Salvaguarda reservada', dice: [], bonus: 0, total: 0,
    advantage: false, disadvantage: false, crit: false, lucky: false,
    at: roll.at, isPrivate: true, audience: 'masters',
    ...(roll.inspirationPending ? { inspirationPending: true } : {}),
  };
}

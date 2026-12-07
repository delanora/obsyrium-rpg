import type { Prisma } from '@prisma/client';

/** O recibo mantém o dado. Só o estado do trajeto decide se a CA ainda vale. */
export async function bonusCaPassosEvasivos(db: Prisma.TransactionClient, combateId: string, combatenteId: string) {
  const movimento = await db.movementIntent.findFirst({
    where: { combatId: combateId, combatantId: combatenteId, status: 'pending-reaction' },
    select: { operationId: true },
  });
  if (!movimento) return 0;
  const operacao = await db.combatOperation.findUnique({
    where: { combatId_operationId: { combatId: combateId, operationId: movimento.operationId } },
    select: { snapshot: true },
  });
  const dado = (operacao?.snapshot as { movement?: { passosEvasivos?: { dado?: unknown } } } | null)?.movement?.passosEvasivos?.dado;
  return typeof dado === 'number' && Number.isInteger(dado) && dado >= 1 && dado <= 12 ? dado : 0;
}

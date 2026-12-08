import type { Prisma } from '@prisma/client';
import type { CombatantSourced, CombatSourced } from '../../combat/combat.dto.js';
import { appendCombatJournal } from '../../combat/combat-journal.js';
import { deslocarParaLonge, origemDoEmpurrao } from '../../combat/spatial/pushing-attack.js';
import { formatMetersPtBr } from '../../combat/spatial/spatial-movement.js';

export async function aplicarRajadaRepulsiva(
  db: Prisma.TransactionClient,
  combate: CombatSourced | null,
  bruxo: CombatantSourced | undefined,
  alvo: CombatantSourced | undefined,
  pes: number,
  reservado: boolean,
): Promise<{ status: 'movido' | 'assistido' | 'bloqueado'; solicitadoPes: number; movidoPes: number }> {
  if (!combate || combate.status !== 'ACTIVE' || !bruxo || !alvo) {
    return { status: 'assistido', solicitadoPes: pes, movidoPes: 0 };
  }
  const resultado = await deslocarParaLonge(db, combate, alvo, origemDoEmpurrao(bruxo, alvo), pes);
  const movidoPes = resultado.status === 'movido' ? resultado.distanciaPes : 0;
  const detalhes = resultado.status === 'movido' ? `alvo deslocado ${formatMetersPtBr(movidoPes)}.`
    : resultado.status === 'bloqueado' ? 'sem espaço livre para deslocar o alvo.'
    : `o Mestre confirma o deslocamento de até ${formatMetersPtBr(pes)}.`;
  await appendCombatJournal({
    combatId: combate.id,
    actorName: bruxo.name,
    action: 'repelling-blast',
    message: `Rajada Repulsiva · ${detalhes}`,
    ...(reservado || bruxo.spatialVisibility === 'master-only' || alvo.spatialVisibility === 'master-only'
      ? { private: true } : {}),
  }, db);
  return { status: resultado.status, solicitadoPes: pes, movidoPes };
}

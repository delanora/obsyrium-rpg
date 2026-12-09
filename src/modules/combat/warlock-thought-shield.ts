import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import { noteDamageConcentration } from '../concentration/concentration.service.js';
import { applyDamageConsequences } from '../death/death.service.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import type { MechanicalEntity } from '../shared/conditions.js';
import { nivelDoPatrono } from '../shared/warlock-patrons.js';
import { resolveDamage, type DamageResolutionInput, type ResolvedDamageComponent } from './damage-resolution.js';
import { damageTargetOf } from './damage-target.js';

export interface ReflexoEscudoMental {
  alvo: MechanicalEntity;
  morteAlterada: boolean;
  concentracaoAlterada: boolean;
  efeitosEncerrados: MechanicalEntity[];
}

export async function refletirEscudoMental(
  db: Prisma.TransactionClient,
  input: DamageResolutionInput,
  components: ResolvedDamageComponent[],
): Promise<ReflexoEscudoMental | undefined> {
  const defensor = input.target.character;
  const origem = input.source.entity;
  if (input.reflexoEscudoMental || !defensor || !origem || nivelDoPatrono(defensor.classes, 'great-old-one') < 10) return;
  const quantidade = components.reduce((total, parcela) => total + (parcela.type === 'Psíquico' ? parcela.applied : 0), 0);
  if (!quantidade) return;

  const atacante = await loadEntity(origem, db).catch(erro => {
    if (erro instanceof HttpError && erro.status === 404) return null;
    throw erro;
  });
  if (!atacante || (atacante.entity.kind === 'character' && atacante.entity.id === defensor.id)) return;
  const evento = await resolveDamage(db, {
    eventId: `${input.eventId}:thought-shield`,
    source: { kind: 'feature', label: 'Escudo Mental', entity: { kind: 'character', id: defensor.id } },
    target: await damageTargetOf(db, atacante.entity),
    components: [{ type: 'Psíquico', rawAmount: quantidade }],
    publications: input.publications,
    reflexoEscudoMental: true,
  });
  if (evento.hpBefore === null || evento.finalDamage <= 0) return;
  const morte = atacante.entity.kind === 'creature' ? null : await applyDamageConsequences(atacante.entity, {
    damage: evento.finalDamage,
    hpBefore: evento.hpBefore,
    hpTempBefore: evento.hpTempBefore,
    critical: false,
    sourceName: 'Escudo Mental',
  }, db, 'Escudo Mental');
  const concentracao = await noteDamageConcentration(atacante.entity, evento.finalDamage, db, {
    eventId: evento.eventId,
    sourceName: 'Escudo Mental',
  });
  return {
    alvo: atacante.entity,
    morteAlterada: morte?.changed ?? false,
    concentracaoAlterada: concentracao.changed,
    efeitosEncerrados: concentracao.endedEffectTargets,
  };
}

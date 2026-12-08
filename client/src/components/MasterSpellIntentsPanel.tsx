import { useCallback, useEffect, useState } from 'react';
import {
  approveIntent,
  denyIntent,
  listIntents,
  subscribeSpellIntents,
  type SpellCastIntent,
} from '../spellcastingApi';

/**
 * Fila de CONFIRMAÇÃO ESPACIAL do Mestre (Fase 6.6F).
 *
 * O jogador não pode confirmar o que o servidor não mede (alcance, caminho livre,
 * visão, distância entre alvos). A intenção fica aqui — sem custo nenhum — e o
 * Mestre confirma APENAS os requisitos que o servidor declarou. Ele nunca digita
 * distância, máximo de alvos ou CD.
 */
const REQUIREMENT_LABELS: Record<string, string> = {
  range: 'Todos os alvos dentro do alcance',
  familiarRange: 'Familiar a até 30 m do Bruxo',
  sight: 'Todos os alvos à vista',
  clearPath: 'Caminho livre até os alvos',
  groupDistance: 'Alvos próximos uns dos outros',
  origin:'Origem da área válida',
};

/** Requisito do servidor → campo de evidência aceito pelo endpoint de aprovação. */
const EVIDENCE_FIELD: Record<string, string> = {
  range: 'withinRange',
  familiarRange: 'familiarRange',
  sight: 'sight',
  clearPath: 'clearPath',
  groupDistance: 'groupDistance',
  origin:'origin',
};

export function MasterSpellIntentsPanel() {
  const [intents, setIntents] = useState<SpellCastIntent[]>([]);
  const [checked, setChecked] = useState<Record<string, Set<string>>>({});
  const [areaChoices,setAreaChoices]=useState<Record<string,Record<string,boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setIntents(await listIntents());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao carregar a fila.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 6.6F.1: intenções criadas pela FICHA chegam por realtime (filtrado no servidor).
  useEffect(() => subscribeSpellIntents(() => void load()), [load]);

  async function act(intentId: string, action: 'approve' | 'deny') {
    const intent = intents.find((item) => item.id === intentId);
    if (!intent) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'deny') {
        await denyIntent(intentId, 'Recusada pelo Mestre.');
      } else {
        const marks = checked[intentId] ?? new Set<string>();
        const confirmation: Record<string, boolean> = {};
        for (const kind of intent.requiredConfirmations) {
          const field = EVIDENCE_FIELD[kind];
          if (field) confirmation[field] = marks.has(kind);
        }
        await approveIntent(intentId, confirmation,intent.area?.requiredDecisions.map(targetKey=>({targetKey,affected:areaChoices[intent.id]?.[targetKey]===true})));
      }
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao resolver a solicitação.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="master-spell-intents">
      <p className="muted">Conjurações aguardando confirmação</p>
      {error ? <p className="muted">{error}</p> : null}
      {intents.length === 0 ? (
        <p className="muted">Nenhuma pendência.</p>
      ) : (
        <ul>
          {intents.map((intent) => {
            const marks = checked[intent.id] ?? new Set<string>();
            return (
              <li key={intent.id}>
                <strong>{intent.spellName}{intent.viaFamiliar ? ' pelo familiar' : ''}</strong>{' '}
                <span className="muted">
                  {intent.caster.label ?? intent.caster.kind} · alvos:{' '}
                  {intent.targets.map((target) => target.name || target.id).join(', ') || '—'}
                </span>
                <ul>
                  {intent.requiredConfirmations.map((kind) => (
                    <li key={kind}>
                      <label>
                        <input
                          type="checkbox"
                          checked={marks.has(kind)}
                          onChange={() =>
                            setChecked((current) => {
                              const next = new Set(current[intent.id] ?? []);
                              if (next.has(kind)) next.delete(kind);
                              else next.add(kind);
                              return { ...current, [intent.id]: next };
                            })
                          }
                        />{' '}
                        {kind === 'range' && intent.viaFamiliar
                          ? 'Alvo ao alcance do toque do familiar' : REQUIREMENT_LABELS[kind] ?? kind}
                      </label>
                    </li>
                  ))}
                </ul>
                {intent.area?.requiredDecisions.map((key,index)=><label key={key} className="field">
                  {intent.area?.candidates?.find(candidate=>candidate.targetKey===key)?.name??`Criatura ${index+1}`} — está na área?
                  <select aria-label={`Área: ${intent.area?.candidates?.find(candidate=>candidate.targetKey===key)?.name??`Criatura ${index+1}`}`} value={areaChoices[intent.id]?.[key]===undefined?'':areaChoices[intent.id][key]?'yes':'no'} onChange={event=>{
                    const value=event.target.value;
                    setAreaChoices(current=>({...current,[intent.id]:{...current[intent.id],[key]:value==='yes'}}));
                  }}><option value="" disabled>Escolha</option><option value="yes">Atingida</option><option value="no">Fora da área</option></select>
                </label>)}
                <button type="button" className="btn btn-small"
                  disabled={busy || (intent.viaFamiliar && intent.requiredConfirmations.some(kind => !marks.has(kind))) ||
                    (intent.area?.requiredDecisions.some(key=>areaChoices[intent.id]?.[key]===undefined)??false)}
                  onClick={() => void act(intent.id, 'approve')}>
                  Aprovar
                </button>{' '}
                <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act(intent.id, 'deny')}>
                  Negar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted">
        Aprovar revalida turno, Ação, espaço, fonte, repertório e alvos antes do commit: alguma
        mudança invalida a solicitação sem gastar nada.
      </p>
    </div>
  );
}

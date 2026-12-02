import { useEffect, useState } from 'react';
import { fetchBarbarianOptions, useBarbarian, type BarbarianAction, type BarbarianOptions } from '../barbarianApi';
import { useSheetAccess } from '../readonly';
import type { Character } from '../types';
import { Icon } from './Icon';
/** Uma apresentação dos executores canônicos, também reutilizada pela Hotbar. */
export function BarbarianPanel({ character, onUpdated, master = false, refreshKey, onFrenzyAttack }: {
    character: Character;
    onUpdated?: (character: Character) => void;
    master?: boolean;
    refreshKey?: string | number;
    onFrenzyAttack?: () => void;
}) {
    const { readOnly } = useSheetAccess();
    const targetId = master ? character.id : undefined;
    const [options, setOptions] = useState<BarbarianOptions | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [frenzy, setFrenzy] = useState(false), [target, setTarget] = useState(''), [confirmed, setConfirmed] = useState(false);
    const refresh = () => fetchBarbarianOptions(targetId).then(setOptions).catch(cause => setError(cause.message));
    useEffect(() => { if (character.classes.some(entry => entry.classKey === 'barbarian'))
        void refresh(); }, [character.id, character.version, targetId, refreshKey]);
    if (!character.classes.some(entry => entry.classKey === 'barbarian'))
        return null;
    const execute = async (action: BarbarianAction, extra: Parameters<typeof useBarbarian>[2] = {}) => { if (busy || !options)
        return; setBusy(true); setError(''); try {
        const result = await useBarbarian(options.version, action, extra, targetId);
        onUpdated?.(result.character);
        await refresh();
    }
    catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível usar a característica.');
        await refresh();
    }
    finally {
        setBusy(false);
    } };
    return <section className="barbarian-panel" aria-label="Recursos do Bárbaro"><h3><Icon name="flame"/> Caminho da Fúria</h3>{error ? <p role="alert" className="form-error">{error}</p> : null}{options ? <>
 {options.legacyRage?<p role="status">Esta Fúria foi iniciada no fluxo anterior. Confirme seu encerramento com o Mestre e use o novo controle na próxima ativação; nenhum uso foi restaurado.</p>:null}
 <p className="muted">{options.raging ? (options.frenzy ? 'Em Fúria e Frenesi' : 'Em Fúria') : 'Fúria inativa'}{options.relentlessDc !== null ? ` · Fúria Implacável: CD ${options.relentlessDc}` : ''}</p>
 {!readOnly ? <div className="barbarian-actions">
 {options.canChooseFrenzy && !options.raging ? <label><input type="checkbox" checked={frenzy} onChange={event => setFrenzy(event.target.checked)}/> Entrar em Frenesi com a Fúria <small>(Exaustão ao encerrar)</small></label> : null}
 <button className="btn btn-small" type="button" disabled={busy || !!options.reason} onClick={() => void execute(options.raging ? 'end-rage' : 'rage', { frenzy })}>{options.raging ? 'Encerrar Fúria' : 'Entrar em Fúria'} · Ação Bônus</button>
 {options.frenzy && onFrenzyAttack ? <button className="btn btn-small" type="button" disabled={busy || !options.canFrenzyAttack} onClick={onFrenzyAttack}>Preparar ataque de Frenesi · Ação Bônus</button> : null}
 {options.canReckless && options.inCombat ? <button className="btn btn-small" type="button" disabled={busy} onClick={() => void execute('reckless')}>Declarar Ataque Descuidado</button> : null}
 {options.raging && options.canEagleDash ? <button className="btn btn-small" type="button" disabled={busy || !!options.reason} onClick={() => void execute('eagle-dash')}>Disparada da Águia · Ação Bônus</button> : null}
 {options.raging ? options.wolfTargets.map(target => <button className="btn btn-small" type="button" key={target.id} disabled={busy || !!options.reason} onClick={() => void execute('wolf-knockdown', { relatedId: target.id })}>Derrubar {target.name} · Lobo · Ação Bônus</button>) : null}
 {options.raging && options.canEagleFly && !options.flight ? <button className="btn btn-small" type="button" disabled={busy || !options.inCombat} onClick={() => void execute('eagle-flight-start')}>Iniciar voo da Águia</button> : null}
 {options.reason ? <p className="muted">{options.reason}</p> : null}
 </div> : null}
 {options.flight ? <div><p>Voo da Águia: o movimento usa a velocidade e o orçamento normais. Peça ao Mestre a travessia e a altura; ele deve resolver pouso, apoio ou queda antes de encerrar o turno.</p>{master ? <button className="btn btn-small" type="button" disabled={busy} onClick={() => void execute('eagle-flight-land')}>Confirmar pouso, apoio ou queda resolvida</button> : null}</div> : null}
 {master && options.raging ? <button className="btn btn-small" type="button" disabled={busy} onClick={() => void execute('expire-rage')}>Confirmar término da Fúria pelo tempo</button> : null}
 {options.ongoingRituals?.map(ritual=><div key={ritual.id}><p>Falar com Animais ativo · o Mestre confirma a duração na exploração.</p>{master?<button className="btn btn-small" disabled={busy} onClick={()=>void execute('ritual-expire',{relatedId:ritual.id})}>Confirmar fim dos 10 minutos</button>:null}</div>)}
 {options.rituals.length ? <div><h4>Rituais totêmicos</h4><p className="muted">O Mestre confirma o tempo, os componentes e as condições narrativas. Sentido Bestial mantém Concentração e exige tocar uma besta voluntária; as respostas e percepções vêm do Mestre.</p>
 {!options.ritual && !readOnly ? options.rituals.map(ritual => <button className="btn btn-small" key={ritual.id} type="button" disabled={busy || options.raging || options.inCombat} onClick={() => void execute('ritual-start', { spellId: ritual.id })}>{ritual.name}</button>) : null}
 {options.ritual ? <><p>{options.rituals.find(r => r.id === options.ritual?.spellId)?.name} · {options.ritual.status === 'casting' ? 'Em conjuração ritual' : 'Ativo'}</p>{master && options.ritual.status === 'casting' ? <button className="btn btn-small" disabled={busy} type="button" onClick={() => void execute('ritual-complete')}>Confirmar conclusão do ritual</button> : null}{!readOnly || master ? <button className="btn btn-small" disabled={busy} type="button" onClick={() => void execute('ritual-end')}>Encerrar ritual</button> : null}</> : null}</div> : null}
 {master && options.adjudicableAuras?.length ? <div><h4>Adjudicar aura totêmica desconhecida</h4><p>Confirmação apenas deste turno e destas posições. Lobo: alvo atacado perto do Bárbaro. Urso: atacante afetado, não imune ao medo e capaz de ver ou ouvir o Bárbaro. Fatos comprovados pelo grid continuam prevalecendo.</p><select aria-label="Alvo da aura totêmica" value={target} onChange={event => setTarget(event.target.value)}><option value="">— escolha —</option>{options.targets.map(candidate => <option key={candidate.kind + ':' + candidate.id} value={candidate.kind + ':' + candidate.id}>{candidate.name}</option>)}</select>{options.adjudicableAuras.map(aura => <div key={aura}>{[true, false].map(applies => <button className="btn btn-small" key={String(applies)} disabled={busy || !target} onClick={() => { const chosen = options.targets.find(candidate => candidate.kind + ':' + candidate.id === target); if (chosen)
            void execute('totem-adjudicate', { aura, applies, target: { kind: chosen.kind, id: chosen.id } }); }}>{aura === 'wolf' ? 'Lobo' : 'Urso'}: {applies ? 'aplica' : 'não aplica'}</button>)}</div>)}</div> : null}
 {options.canIntimidate && (!readOnly || master) ? <div><h4>Presença Intimidante</h4><label>Alvo<select value={target} onChange={event => setTarget(event.target.value)}><option value="">— escolha —</option>{options.targets.map(candidate => <option key={candidate.kind + ':' + candidate.id} value={candidate.kind + ':' + candidate.id}>{candidate.name}</option>)}</select></label>
 {master ? <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> Confirmo os fatos sensoriais/alcance que a cena não mede</label> : null}
 <button className="btn btn-small" type="button" disabled={busy || !target} onClick={() => { const chosen = options.targets.find(candidate => candidate.kind + ':' + candidate.id === target); if (chosen)
                void execute('intimidate', { target: { kind: chosen.kind, id: chosen.id }, ...(master && confirmed ? { confirmation: { withinRange: true, sourceSeesTarget: true, targetSeesOrHears: true } } : {}) }); }}>Intimidar · Ação</button></div> : null}
 {options.activePresences.map(effect => <div key={effect.id}><span>{effect.label}{effect.pending ? ' · aguardando salvaguarda' : ''}</span>{!readOnly && !effect.pending ? <button className="btn btn-small" disabled={busy} type="button" onClick={() => void execute('extend-fear', { relatedId: effect.id })}>Manter medo · Ação</button> : null}{master ? <button className="btn btn-small" disabled={busy} type="button" onClick={() => void execute('expire-fear', { relatedId: effect.id })}>Confirmar término do medo</button> : null}</div>)}
 {master ? options.immunities.map(effect => <div key={effect.id}><span>{effect.label}</span><button className="btn btn-small" type="button" disabled={busy} onClick={() => void execute('expire-immunity', { relatedId: effect.id })}>Confirmar passagem de 24 horas</button></div>) : null}
 </> : <p className="muted">Consultando recursos…</p>}</section>;
}

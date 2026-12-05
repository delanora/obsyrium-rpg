import {BardExplorationWords} from './BardExplorationWords';
import {CreatureInspirationPrompt} from './CreatureInspirationPrompt';
import { RollModifierCards } from './RollModifierCards';
import { DiceTrayHelp } from './DiceTrayHelp';
import { RemoteRollPreview } from './RemoteRollPreview';
import { DiceTypeIcon } from './DiceTypeIcon';
import { CommonTrayFrame } from './CommonTrayFrame';
import './common-tray.css';
import { DeathFateHeader } from './DeathFateHeader';
import { DeathSaveTitle } from './DeathSaveTitle';
import { DeathSaveRoll } from './DeathSaveRoll';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { CommonDicePool } from './CommonDicePool';
import { announcement, resultBreakdown } from './format';
import { RemoteRollBoard } from './RemoteRollBoard';
import './death-save.css';
import './history-drawer.css';
import { RollLogList } from './RollLogList';
import { DICE_TYPES, type DiceRollerState, type RemoteBoard } from './useDiceRoller';

interface DiceDockProps {
  roller: DiceRollerState;
}

/**
 * Botão flutuante "Dados" e a janela de rolagem.
 *
 * O botão fica disponível em qualquer tela. Ao abrir, o ring surge no centro da
 * tela com o fundo escurecido (como o lightbox das imagens), os dados rolam
 * dentro dele e o resultado e o log do mestre aparecem abaixo.
 *
 * A janela é de quem está rolando. Os demais veem a faixa no topo do tabuleiro
 * ("Fulano está realizando um teste") e podem clicar nela para assistir o
 * tabuleiro daquela pessoa — sem mexer em nada.
 */
export function DiceDock({ roller }: DiceDockProps) {
  const {
    isMaster,
    open,
    context,
    pool,
    extraD20,
    remote,
    advantage,
    disadvantage,
    isPrivate,
    phase,
    result,
    deathSaveBefore,
    error,
    effectOptions,
    modifierView,
    selectedEffectModifiers,
    toggleEffectModifier,
    toasts,
    history,
    openFree,
    close,
    cancelAutoClose,
    addDie,
    removeDie,
    setAdvantage,
    setDisadvantage,
    setPrivate,
    submit,
    dismissToast,
    clearHistory,
  } = roller;

  const fab = useRef<HTMLButtonElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyId = useId();
  const showHistory = isMaster && historyOpen;
  useEffect(() => { if (!open) setHistoryOpen(false); }, [open]);
  const remoteBoards = roller.remoteBoards ?? (remote ? [remote] : []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<RemoteBoard | null>(null);
  const [dismissed, setDismissed] = useState('');
  const newest = remoteBoards[0];
  const generation = newest ? `${newest.userId}:${newest.startedAt ?? newest.updatedAt ?? newest.result?.id ?? ''}` : '';
  const selected = remoteBoards.find(b => b.userId === selectedId) ?? newest;
  useEffect(() => { if (newest) setSelectedId(newest.userId); }, [generation]);
  useEffect(() => {
    if (!expanded) return;
    const next = remoteBoards.find(b => b.userId === expanded.userId);
    if (next && next !== expanded) setExpanded(next);
    if (!next && !expanded.result) setExpanded(null);
  }, [remoteBoards, expanded]);
  const preview = Boolean(selected && !open && !expanded && dismissed !== generation);
  const ownRoll = () => { setDismissed(generation); setExpanded(null); openFree(); };
  const visibleToasts = toasts.filter(t => !remoteBoards.some(b => b.userId === t.roll.actorUserId));

  // Esc fecha e o fundo não rola enquanto o ring está aberto.
  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { if (historyOpen) setHistoryOpen(false); else close(); }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close, historyOpen]);

  const rolling = phase === 'tumbling';
  const settled = phase === 'settled' && result !== null;
  // TESTE CONTRA A MORTE: a rolagem é UM d20 fixo (pool travado pelo motor) —
  // o jogador não escolhe dados, nem liga vantagem/desvantagem. A bandeja
  // fica só com o botão de rolar.
  const deathSave = context?.kind === 'death-save';

  return (
    <>
      <CreatureInspirationPrompt enabled={isMaster} refreshKey={result?.id}/>
      <BardExplorationWords master={isMaster} controlsVisible={open} refreshKey={result?.id}/>
      {visibleToasts.length > 0 ? (
        <div className="dice-toasts" aria-live="polite">
          {visibleToasts.map((toast) => (
            <div className="dice-toast" key={toast.id} role="status">
              <div className="dice-toast-text">
                <strong>{announcement(toast.roll)}</strong>
                <span className="dice-toast-roll">
                  {resultBreakdown(toast.roll)} = <b>{toast.roll.autoFail ? 'Falha automática' : toast.roll.total}</b>
                </span>
              </div>
              <button
                type="button"
                className="dice-toast-close"
                aria-label="Dispensar aviso"
                onClick={() => dismissToast(toast.id)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {preview && selected ? <RemoteRollPreview boards={remoteBoards} selected={selected} anchor={fab}
        onSelect={setSelectedId} onExpand={() => setExpanded(selected)} onRoll={ownRoll}
        onClose={() => setDismissed(generation)} /> : null}
      {expanded ? <RemoteRollBoard board={expanded} onClose={() => setExpanded(null)} /> : null}

      {open
        ? createPortal(
            <div
              className={`dice-overlay${deathSave ? ' is-death-save' : ' is-standard-roll'}`}
              role="dialog"
              aria-modal="true"
              onClick={close}
            >
              <div className={`dice-workspace${showHistory ? ' has-history' : ''}`} onClick={event => event.stopPropagation()}>
              <div className="dice-tray-column"><div
                className={`dice-stage${deathSave ? ' is-death-save' : ' is-standard-roll'}`}
                onClick={(event) => event.stopPropagation()}
                // Teste contra a Morte: interagir nos 3 s cancela o fechamento
                // automático (hover, clique, foco ou tecla) — leitura em paz.
                onPointerDown={cancelAutoClose}
                onMouseEnter={cancelAutoClose}
                onFocusCapture={cancelAutoClose}
                onKeyDown={cancelAutoClose}
              >
                <header className="dice-head">
                  {!deathSave ? <h2>
                    <Icon name="die" size={18} />
                    {context ? `Teste de ${context.label}` : 'Rolagem livre'}
                  </h2> : null}
                  {/* No Teste contra a Morte não existe bônus: só o dado decide. */}
                  {context && !deathSave ? (
                    <span className="dice-head-bonus">
                      bônus {(modifierView?.bonus ?? context.bonus) >= 0 ? `+${modifierView?.bonus ?? context.bonus}` : modifierView?.bonus ?? context.bonus}
                    </span>
                  ) : null}
                  <div className="dice-head-actions">
                    <DiceTrayHelp deathSave={deathSave} />
                    {isMaster ? <button type="button" className="dice-head-close dice-history-toggle"
                      aria-label="Histórico de rolagens" title={showHistory ? 'Ocultar histórico' : 'Mostrar histórico'}
                      aria-controls={historyId} aria-expanded={showHistory} aria-pressed={showHistory}
                      onClick={() => setHistoryOpen(value => !value)}><Icon name="scroll" size={15} /></button> : null}
                  <button
                    type="button"
                    className="dice-head-close"
                    aria-label="Fechar a janela de dados"
                    onClick={close}
                  >
                    <Icon name="x" size={16} />
                  </button>
                  </div>
                </header>

                {deathSave ? <DeathFateHeader before={deathSaveBefore} result={result} settled={settled} /> : null}

                {/* Ring: arena circular onde os dados giram e pousam. */}
                <div className={rolling ? 'dice-ring is-rolling' : 'dice-ring'}>
                  <div className="dice-ring-inner">
                    <div className="dice-ring-floor">
                      {deathSave ? (
                        <DeathSaveRoll audioRollId={result?.id} value={result?.dice[0]?.value ?? null} rolling={rolling} settled={settled} />
                      ) : (
                        <CommonDicePool pool={pool} result={result} rolling={rolling} settled={settled} extraD20={extraD20} removeDie={removeDie} />
                      )}
                    </div>
                  </div>
                  {!deathSave?<CommonTrayFrame/>:null}
                </div>

                {deathSave ? <DeathSaveTitle /> : null}

                {/* Leitura do resultado, logo abaixo do ring. */}
                <div className="dice-readout">
                  {settled && result ? (
                    <div className={result.crit ? 'dice-total is-crit' : 'dice-total'}>
                      <span className="dice-total-value">{result.autoFail ? 'Falha automática' : result.total}</span>
                      <span className="dice-total-detail">{resultBreakdown(result)}</span>
                      {result.cuttingWordsPending ? <><span className="dice-total-detail">Total provisório — aguardando Palavras de Interrupção no registro de combate.</span><button className="btn btn-small" onClick={close}>Continuar no registro</button></> : null}
                      {result.peerlessPending?<><span className="dice-total-detail">Total provisório — decida sobre Perícia Inigualável no registro.</span><button className="btn btn-small" onClick={close}>Continuar no registro</button></>:null}
                      {result.inspirationPending ? <>
                        <span className="dice-total-detail">Total provisório — decida sobre a Inspiração no registro de combate.</span>
                        <button className="btn btn-small" onClick={close}>Continuar no registro</button>
                      </> : null}
                      <span className="dice-total-tags">
                        {result.advantage ? <em>vantagem</em> : null}
                        {result.disadvantage ? <em>desvantagem</em> : null}
                        {result.crit ? <em className="crit">20 natural!</em> : null}
                        {result.isPrivate ? <em className="private">privada</em> : null}
                      </span>
                    </div>
                  ) : (
                    <p className="dice-readout-hint">
                      {rolling
                        ? 'Rolando os dados...'
                        : deathSave
                          ? 'Role o d20 do Teste contra a Morte'
                          : 'Monte o pool e role'}
                      {!rolling && (advantage || disadvantage) ? (
                        <span className="dice-readout-note">
                          {advantage ? 'vantagem' : 'desvantagem'}: cada d20 rola duas vezes
                        </span>
                      ) : null}
                      {!rolling && isPrivate ? (
                        <span className="dice-readout-note">
                          privada: a mesa não é avisada
                        </span>
                      ) : null}
                    </p>
                  )}

                  {settled && result?.lucky && !context?.pendingCombatTestId && !context?.pendingEffectSaveId && !context?.pendingConcentrationSaveId ? (
                    <button
                      type="button"
                      className="dice-lucky"
                      title="Sortudo: você tirou 1 natural e pode rolar de novo (usa o novo resultado)."
                      onClick={() => void submit()}
                    >
                      <Icon name="sparkle" size={15} /> Sortudo: rolar de novo
                    </button>
                  ) : null}
                </div>

                {deathSave || context?.pendingCombatTestId || context?.pendingEffectSaveId || context?.pendingConcentrationSaveId ? null : (
                  <div className="dice-picker" role="group" aria-label="Tipos de dado">
                    {DICE_TYPES.map((sides) => (
                      <button
                        key={sides}
                        type="button"
                        className="dice-pick"
                        data-sides={sides}
                        onClick={() => addDie(sides)}
                        aria-label={`Adicionar d${sides}`}
                      >
                        <DiceTypeIcon sides={sides} />
                        <span>d{sides}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Modificadores OPCIONAIS reais (6.5G): só aparecem quando o
                    servidor oferece algo para ESTA rolagem. Nascem
                    DESMARCADOS — usar é escolha do ator, não automático. */}
                {!modifierView && effectOptions.length > 0 ? (
                  <div className="dice-effect-options" role="group" aria-label="Efeitos opcionais">
                    {effectOptions.map((option) => (
                      <label className="dice-toggle" key={option.id}>
                        <input
                          type="checkbox"
                          checked={selectedEffectModifiers.includes(option.id)}
                          onChange={() => toggleEffectModifier(option.id)}
                        />
                        {option.label}{' '}
                        {option.kind === 'roll-dice'
                          ? `+${option.count ?? 1}d${option.sides ?? 4}`
                          : `+${option.value ?? 0}`}
                      </label>
                    ))}
                  </div>
                ) : null}

                {isMaster&&!deathSave?<div id="dice-bard-exploration-slot"/>:null}
                <div className={`dice-controls${deathSave ? '' : ' dice-controls-common'}`}>
                  {context?.pendingEffectSaveId || context?.kind === 'concentration' || deathSave ? null : (
                    <button
                      type="button"
                      className="dice-mode dice-mode-advantage"
                      aria-pressed={advantage}
                      onClick={() => setAdvantage(!advantage)}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m2 8 4-4 4 4" /></svg> Vantagem
                    </button>
                  )}
                  <button
                    type="button"
                    className={deathSave ? 'btn btn-primary dice-submit' : 'dice-mode dice-mode-roll dice-submit'}
                    disabled={rolling || pool.length === 0 || Boolean(result && (context?.pendingCombatTestId || context?.pendingEffectSaveId || context?.pendingConcentrationSaveId))}
                    onClick={() => void submit()}
                  >
                    <Icon name="die" size={15} /> {rolling ? 'Rolando...' : 'Rolar'}
                  </button>
                  {context?.pendingEffectSaveId || context?.kind === 'concentration' || deathSave ? null : (
                    <button
                      type="button"
                      className="dice-mode dice-mode-disadvantage"
                      aria-pressed={disadvantage}
                      onClick={() => setDisadvantage(!disadvantage)}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m2 4 4 4 4-4" /></svg> Desvantagem
                    </button>
                  )}
                  {isMaster && !deathSave ? (
                    <div className="dice-controls-secondary">
                      {isMaster ? (
                        <label className="dice-toggle" title="Privada: só você vê o resultado e a mesa não é avisada. Desmarque para a mesa acompanhar a rolagem.">
                          <input type="checkbox" checked={isPrivate} onChange={(event) => setPrivate(event.target.checked)} />
                          Privada
                        </label>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {error ? <p className="dice-error">{error}</p> : null}

              </div>
              {!deathSave ? <RollModifierCards view={modifierView} disabled={rolling || Boolean(result)} onToggle={toggleEffectModifier} /> : null}
              </div>
              {showHistory ? <aside id={historyId} className="dice-history-panel" aria-label="Histórico de rolagens">
                  <div className="dice-log">
                    <div className="dice-log-head">
                      <h3>
                        <Icon name="scroll" size={14} /> Histórico
                      </h3>
                      {history.length > 0 ? (
                        <button
                          type="button"
                          className="btn btn-small dice-log-clear"
                          onClick={() => void clearHistory()}
                        >
                          limpar
                        </button>
                      ) : null}
                    </div>

                    <RollLogList history={history} />
                  </div>
              </aside> : null}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* No painel do mestre o botão sobe: acima dele ficam o Log e, abaixo,
          as Anotações (ver `.dice-fab.is-master` em styles.css). */}
      <button
        type="button"
        className={isMaster ? `dice-fab is-master${open ? ' active' : ''}` : open ? 'dice-fab active' : 'dice-fab'}
        ref={fab}
        aria-expanded={open || preview}
        title={open ? 'Fechar a janela de dados' : 'Abrir a janela de dados'}
        onClick={() => (open ? close() : ownRoll())}
      >
        <Icon name="die" size={18} />
        <span className="dice-fab-label">Dados</span>
      </button>
    </>
  );
}

import {ValorInspirationCard} from './ValorInspirationCard';
import {CuttingWordsCard} from './CuttingWordsCard';
import { ProtectionCard } from './ProtectionCard';
import { createOperationId } from '../../utils';
import { notifyResolutionRequestsChanged } from '../resolutionApi';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { Icon } from '../../components/Icon';
import type {
  AbilityKey,
  CombatResolutionCardDto,
  EffectOptionalModifierDto,
} from '../../types';
import { DeathCounter } from '../../death/DeathCounter';

/**
 * 6.6I — CARD DE RESOLUÇÃO no registro lateral.
 *
 * Só APRESENTAÇÃO: título, descrição curta, atributo e contadores chegam
 * prontos do servidor. O card nunca calcula bônus, CD ou resultado; ele devolve
 * apenas a INTENÇÃO (rolar/recusar) e, quando o servidor oferece modificadores
 * opcionais, os IDs marcados.
 *
 * Os dois tipos desta fase compartilham a mesma casca:
 *  • `spell-saving-throw` — inicial ou "fim do turno" (com recusa opcional);
 *  • `death-saving-throw` — obrigatório, com o contador Sucessos/Falhas.
 */

const ABILITY_LABELS: Record<AbilityKey, string> = {
  strength: 'Força',
  dexterity: 'Destreza',
  constitution: 'Constituição',
  intelligence: 'Inteligência',
  wisdom: 'Sabedoria',
  charisma: 'Carisma',
};

interface ResolutionCardProps {
  card: CombatResolutionCardDto;
  busy: boolean;
  /** Personagem assumido mantém a audiência pública do jogador. */
  publicOnly?: boolean;
  /** Rola a salvaguarda da magia (o servidor calcula tudo). */
  onRollSpell: (
    card: CombatResolutionCardDto,
    selected: string[],
    visibility: 'public' | 'private' | null,
  ) => void;
  /** Recusa uma salvaguarda opcional de fim de turno. */
  onDecline: (card: CombatResolutionCardDto) => void;
  /** Rola o Teste contra a Morte pelo fluxo autoritativo existente. */
  onRollDeath: (card: CombatResolutionCardDto) => void;
}

export function ResolutionCard({
  card,
  busy,
  onRollSpell,
  onDecline,
  onRollDeath,
  publicOnly = false,
}: ResolutionCardProps) {
  const decisionFlight = useRef(false);
  const decisionIds = useRef({ use: createOperationId(), skip: createOperationId() });
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [empurrarPes, definirEmpurrarPes] = useState(15);
  const [alvosAdicionais, definirAlvosAdicionais] = useState<Record<string, string>>({});
  const [atributoDaCd, definirAtributoDaCd] = useState<'' | 'strength' | 'dexterity'>('');
  const decision = card.inspirationDecision;
  const idsIndomavel = useRef({ use: createOperationId(), skip: createOperationId() });
  const chaveReservada = useRef(createOperationId());
  async function rolarReservadaComConvite() {
    if (decisionFlight.current || (!card.reference.pendingId && !card.requestedTest)) return;
    decisionFlight.current = true;
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      await api('/api/dice/roll', {
        method: 'POST',
        body: {
          kind: 'save', dice: [{ sides: 20 }],
          ...(card.requestedTest
            ? { pendingCombatTestId: card.requestedTest.id, expectedTestVersion: card.requestedTest.version }
            : { pendingEffectSaveId: card.reference.pendingId }),
          clientId: chaveReservada.current, visibility: 'private', inviteReservedSaveDecision: true,
        },
      });
      notifyResolutionRequestsChanged();
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : 'Não foi possível rolar a salvaguarda.');
    } finally {
      decisionFlight.current = false;
      setDecisionBusy(false);
    }
  }
  async function decide(useInspiration: boolean, manobra?: string) {
    if (decisionFlight.current || !decision?.canDecide || (!card.requestedTest && !decision.saveId && !decision.weaponOperationId && !decision.magicCastId)) return;
    decisionFlight.current = true; setDecisionBusy(true); setDecisionError(null);
    try {
      const path = decision.magicCastId ? `/api/combat/magic-inspiration/${decision.combatId}/${decision.magicCastId}/decide` : decision.weaponOperationId ? `/api/combat/weapon-inspiration/${decision.combatId}/${decision.weaponOperationId}/decide` : decision.saveId ? `/api/combat/effect-saves/${decision.saveId}/inspiration` : `/api/combat/${decision.combatId}/tests/${card.requestedTest!.id}/${decision.peerless?'peerless':'inspiration'}`;
      const ids = decision.indomitable ? idsIndomavel.current : decisionIds.current;
      await api(path, { method: 'POST', body: { useInspiration, ...(manobra ? { manobra, ...(manobra === 'pushing-attack' ? { empurrarPes } : {}), ...(atributoDaCd ? { atributoDaCd } : {}), ...(alvosAdicionais[manobra] ? (manobra === 'disarming-attack' ? { itemDesarmeId: alvosAdicionais[manobra] } : { alvoSecundarioId: alvosAdicionais[manobra] }) : {}) } : {}), expectedTestVersion: decision.version ?? card.requestedTest!.version, expectedVersion: decision.characterVersion, ...((decision.weaponOperationId || decision.magicCastId||decision.npc) ? {expectedCombatVersion:decision.combatVersion} : {}), operationId: useInspiration ? ids.use : ids.skip } });
      notifyResolutionRequestsChanged();
    } catch (error) { setDecisionError(error instanceof Error ? error.message : 'Não foi possível concluir.'); notifyResolutionRequestsChanged(); }
    finally { decisionFlight.current = false; setDecisionBusy(false); }
  }
  async function cancelAttack() {
    if (decisionFlight.current || !decision?.canCancel || (!decision.weaponOperationId && !decision.magicCastId)) return;
    decisionFlight.current = true; setDecisionBusy(true); setDecisionError(null);
    try {
      await api(`/api/combat/${decision.magicCastId ? 'magic-inspiration' : 'weapon-inspiration'}/${decision.combatId}/${decision.magicCastId ?? decision.weaponOperationId}/cancel`, {method:'POST',body:{expectedCombatVersion:decision.combatVersion,operationId:decisionIds.current.skip}});
      notifyResolutionRequestsChanged();
    } catch(error) { setDecisionError(error instanceof Error ? error.message : 'Não foi possível cancelar.'); notifyResolutionRequestsChanged(); }
    finally { decisionFlight.current = false; setDecisionBusy(false); }
  }
  const [options, setOptions] = useState<EffectOptionalModifierDto[]>([]);
  const [selected, setSelected] = useState<string[]>([]);

  const isSpell = card.kind !== 'death-saving-throw';
  const entity = card.reference.entity;
  const ability = card.ability;

  // Modificadores OPCIONAIS vêm do servidor (rótulos já sanitizados). A leitura
  // é complementar: sem ela o card continua rolável.
  useEffect(() => {
    let live = true;
    setSelected([]);
    if (decision || !isSpell || !entity || !ability) {
      setOptions([]);
      return () => {
        live = false;
      };
    }
    const query = new URLSearchParams({ roll: card.requestedTest && card.requestedTest.kind !== 'save' ? 'check' : 'save', ability });
    api<{ options: EffectOptionalModifierDto[] }>(
      `/api/dice/options/${entity.kind}/${entity.id}?${query.toString()}`,
    )
      .then((result) => {
        if (live) setOptions(result.options);
      })
      .catch(() => {
        if (live) setOptions([]);
      });
    return () => {
      live = false;
    };
  }, [!!decision, isSpell, entity?.kind, entity?.id, ability, card.id]);

  const rollActions = card.actions.filter((action) => action.kind === 'roll' && (!publicOnly || action.visibility !== 'private'));
  const canDecline = card.actions.some((action) => action.kind === 'decline');
  const ongoing = card.phase === 'ongoing';

  if (card.groundItem) {
    const objeto = card.groundItem;
    const recolher = async () => {
      if (decisionFlight.current) return;
      decisionFlight.current = true;
      setDecisionBusy(true);
      setDecisionError(null);
      try {
        await api('/api/combat/' + objeto.combatId + '/dropped-equipment/' + objeto.id + '/recover', {
          method: 'POST', body: { combatId: objeto.combatId, expectedVersion: objeto.combatVersion, operationId: decisionIds.current.use },
        });
        notifyResolutionRequestsChanged();
      } catch (erro) {
        setDecisionError(erro instanceof Error ? erro.message : 'Não foi possível recolher o objeto.');
      } finally {
        decisionFlight.current = false;
        setDecisionBusy(false);
      }
    };
    return <article className="resolution-card" aria-label={card.title}>
      <h3>{card.title}</h3>
      <p>{card.shortDescription}</p>
      {objeto.canRecover && <button className="btn btn-small" type="button" disabled={busy || decisionBusy}
        onClick={() => void recolher()}>Confirmar que recolheu</button>}
      {decisionError && <p role="alert">{decisionError}</p>}
    </article>;
  }
  if(card.combatInspiration)return <ValorInspirationCard value={card.combatInspiration} disabled={busy}/>;
  if(card.cuttingWords)return <CuttingWordsCard value={card.cuttingWords} disabled={busy}/>;
  if (card.protection) return <ProtectionCard value={card.protection} defensor={card.target.name} disabled={busy} />;
  return (
    <article
      className={`resolution-card ${card.presentation.tone}${ongoing ? ' ongoing' : ''}`}
      data-resolution-card={card.id}
      data-resolution-kind={card.kind}
      aria-label={card.title}
    >
      <header className="resolution-card-head">
        <span className={`resolution-card-icon ${card.presentation.tone}`}>
          <Icon name={card.presentation.icon} size={15} />
        </span>
        <span className="resolution-card-title">{card.title}</span>
        <span className="resolution-card-target">{card.target.name}</span>
      </header>

      {card.shortDescription ? (
        <p className="resolution-card-description">{card.shortDescription}</p>
      ) : null}

      <p className="resolution-card-meta">
        {(decision?.weaponOperationId || decision?.magicCastId) ? 'Ataque — decisão após o d20' : isSpell && ability ? card.requestedTest?.dc != null ? `CD ${card.requestedTest.dc}` : `Salvaguarda de ${ABILITY_LABELS[ability]}` : 'Salvaguarda contra a Morte'}
        {ongoing ? ' — fim do turno' : ''}
      </p>

      {card.counters ? (
        <div className="resolution-card-counters">
          <DeathCounter
            successes={card.counters.successes}
            failures={card.counters.failures}
            showNumbers
          />
        </div>
      ) : null}

      {options.length > 0 ? (
        <div className="resolution-card-options">
          {options.map((option) => (
            <label key={option.id} className="field-hint">
              <input
                type="checkbox"
                checked={selected.includes(option.id)}
                disabled={busy}
                onChange={(event) =>
                  setSelected((list) =>
                    event.target.checked
                      ? [...list, option.id]
                      : list.filter((id) => id !== option.id),
                  )
                }
              />{' '}
              {option.label}
              {option.kind === 'roll-dice' ? ` +${option.count ?? 1}d${option.sides ?? 4}` : ''}
            </label>
          ))}
        </div>
      ) : null}

      {decision ? <div className="resolution-card-options">
        {decision.reserved
          ? <p>O Mestre abriu esta decisão. A rolagem permanece reservada.</p>
          : <p>D20: {decision.natural} · Total provisório: {decision.total}</p>}
        {decision.canCancel ? <button className="btn btn-small" title="Cancela sem devolver os custos já gastos." disabled={decisionBusy || busy} onClick={() => void cancelAttack()}>Cancelar ataque</button> : null}
        {decision.canDecide ? <>
          {decision.manobras ? <>
            {decision.manobras.some(opcao => opcao.salvaguarda) ? <label>
              Atributo da CD{' '}
              <select value={atributoDaCd} disabled={decisionBusy || busy}
                onChange={evento => definirAtributoDaCd(evento.target.value as typeof atributoDaCd)}>
                <option value="">Maior modificador</option>
                <option value="strength">Força</option>
                <option value="dexterity">Destreza</option>
              </select>
            </label> : null}
            {decision.manobras.map(opcao => <div key={opcao.id}>
              {opcao.alvos && <label>{opcao.id === 'maneuvering-attack' ? 'Aliado que vai se mover' : opcao.id === 'disarming-attack' ? 'Objeto empunhado' : 'Segundo alvo'}{' '}
                <select aria-label={opcao.id === 'maneuvering-attack' ? 'Aliado que vai se mover' : opcao.id === 'disarming-attack' ? 'Objeto empunhado' : 'Segundo alvo'} disabled={decisionBusy || busy} value={alvosAdicionais[opcao.id] ?? ''}
                  onChange={evento => definirAlvosAdicionais(prev => ({ ...prev, [opcao.id]: evento.target.value }))}>
                  <option value="">{opcao.id === 'disarming-attack' ? 'Escolha um objeto' : 'Escolha uma criatura'}</option>
                  {opcao.alvos.map(alvo => <option key={alvo.id} value={alvo.id}>{alvo.nome}</option>)}
                </select>
              </label>}
              {opcao.id === 'pushing-attack' && <label>Distância do empurrão{' '}
                <select aria-label="Distância do empurrão" value={empurrarPes} disabled={decisionBusy || busy}
                  onChange={evento => definirEmpurrarPes(Number(evento.target.value))}>
                  <option value={15}>4,5 m</option>
                  <option value={10}>3 m</option>
                  <option value={5}>1,5 m</option>
                  <option value={0}>Só o dano</option>
                </select>
              </label>}
              <button className="btn btn-small" disabled={decisionBusy || busy || Boolean(opcao.alvos && !alvosAdicionais[opcao.id])}
                onClick={() => void decide(true, opcao.id)}>
                {opcao.nome} · d{decision.sides}
              </button>
            </div>)}
          </> : <button className="btn btn-small" disabled={decisionBusy || busy} onClick={() => void decide(true)}>{decision.indomitable ? 'Usar Indomável' : `${decision.distractingStrike ? 'Usar Ataque Distrativo' : decision.precision ? 'Usar Ataque Preciso' : decision.peerless ? 'Usar Perícia Inigualável' : 'Usar Inspiração'} d${decision.sides}`}</button>}{' '}
          <button className="btn btn-small" disabled={decisionBusy || busy} onClick={() => void decide(false)}>Continuar sem usar</button>
        </> : <p>Aguardando o jogador decidir.</p>}
        {decisionError ? <p role="alert">{decisionError}</p> : null}
      </div> : null}
      <div className="resolution-card-actions">
        {(card.reference.pendingId || card.requestedTest?.kind === 'save') && entity?.kind === 'character' &&
          rollActions.some(action => action.actor === 'master') &&
          <button className="btn btn-small" disabled={busy || decisionBusy} onClick={() => void rolarReservadaComConvite()}>
            Rolar em segredo e permitir decisão
          </button>}
        {!decision && decisionError ? <p role="alert">{decisionError}</p> : null}
        {isSpell
          ? rollActions.map((action) => (
              <button
                key={`${action.kind}-${action.actor}-${action.visibility ?? 'owner'}`}
                type="button"
                className="btn btn-small resolution-card-roll"
                disabled={busy || !card.canResolve}
                onClick={() => onRollSpell(card, selected, action.visibility)}
              >
                <Icon name="die" size={13} />
                {action.visibility === 'private'
                  ? 'Rolar privado'
                  : action.visibility === 'public'
                    ? 'Rolar público'
                    : card.requestedTest ? 'Rolar teste' : 'Rolar salvaguarda'}
              </button>
            ))
          : rollActions.map((action) => (
              <button
                key={`${action.kind}-${action.actor}`}
                type="button"
                className="btn btn-small resolution-card-roll"
                disabled={busy || !card.canResolve}
                onClick={() => onRollDeath(card)}
              >
                <Icon name="die" size={13} /> Rolar salvaguarda
              </button>
            ))}

        {canDecline ? (
          <button
            type="button"
            className="btn btn-small"
            disabled={busy}
            title={card.requestedTest ? 'Cancelar este pedido sem rolar.' : 'O efeito continua ativo; o próximo turno oferece outra chance.'}
            onClick={() => onDecline(card)}
          >
            {card.requestedTest ? 'Cancelar solicitação' : 'Não tentar neste turno'}
          </button>
        ) : null}
      </div>

      {busy ? <p className="resolution-card-status">Resolvendo…</p> : null}
    </article>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { newId } from '../utils';

type Arma = { id: string; name: string; slot: string | null; noChao?: boolean; planoConfirmado?: boolean };
type Opcoes = { version: number; combatVersion: number | null; pendente: string | null; armas: Arma[]; vinculos: Arma[] };
type Solicitacao =
  | { action: 'start' | 'cancel'; armaId: string }
  | { action: 'confirm-location'; armaId: string; mesmoPlano: true }
  | { action: 'confirm'; armaId: string; ritualConfirmado: true; substituirId?: string }
  | { action: 'summon'; armaId: string; mao: 'hand1' | 'hand2'; expectedCombatVersion: number | null };

export function WeaponBondPanel({ id, version, master }: { id: string; version: number; master: boolean }) {
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [armaId, setArmaId] = useState('');
  const [substituirId, setSubstituirId] = useState('');
  const [ritualConfirmado, setRitualConfirmado] = useState(false);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const url = `/api/characters/${master ? id : 'me'}/features/weapon-bond`;

  useEffect(() => {
    let ativa = true;
    void api<Opcoes>(`${url}/options`).then(dados => {
      if (ativa) setOpcoes(dados);
    }).catch(error => {
      if (ativa) setErro(error instanceof Error ? error.message : 'Vínculo indisponível.');
    });
    return () => { ativa = false; };
  }, [url, version]);

  async function executar(pedido: Solicitacao) {
    if (!opcoes || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro('');
    const chave = JSON.stringify([opcoes.version, pedido]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      await api(url, { method: 'POST', body: { ...pedido, expectedVersion: opcoes.version, operationId } });
      setOpcoes(await api<Opcoes>(`${url}/options`));
      setRitualConfirmado(false);
      setSubstituirId('');
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível alterar o vínculo.');
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  return <section className="bard-performance-panel">
    <h3>Vínculo com Arma</h3>
    {opcoes && <>
      {opcoes.pendente ? <div>
        <p>Ritual em andamento · {opcoes.armas.find(arma => arma.id === opcoes.pendente)?.name ?? 'Arma fora do inventário'}</p>
        {master && <>
          <label><input type="checkbox" checked={ritualConfirmado} disabled={ocupado}
            onChange={event => setRitualConfirmado(event.target.checked)} /> Confirmo uma hora com a arma ao alcance e o toque ao concluir</label>
          {opcoes.vinculos.length === 2 && <label className="field">Vínculo anterior a desfazer
            <select value={substituirId} onChange={event => setSubstituirId(event.target.value)} disabled={ocupado}>
              <option value="">Escolha um dos vínculos</option>
              {opcoes.vinculos.map(arma => <option key={arma.id} value={arma.id}>{arma.name}</option>)}
            </select>
          </label>}
          <button type="button" className="btn btn-small" disabled={ocupado || !ritualConfirmado || (opcoes.vinculos.length === 2 && !substituirId)}
            onClick={() => void executar({ action: 'confirm', armaId: opcoes.pendente!, ritualConfirmado: true,
              ...(substituirId ? { substituirId } : {}) })}>Concluir ritual</button>
        </>}
        <button type="button" className="btn btn-small" disabled={ocupado}
          onClick={() => void executar({ action: 'cancel', armaId: opcoes.pendente! })}>Cancelar ritual</button>
      </div> : <div>
        <label className="field">Arma para vincular
          <select value={armaId} onChange={event => setArmaId(event.target.value)} disabled={ocupado}>
            <option value="">Escolha uma arma</option>
            {opcoes.armas.filter(arma => !opcoes.vinculos.some(item => item.id === arma.id))
              .map(arma => <option key={arma.id} value={arma.id}>{arma.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-small" disabled={ocupado || !armaId}
          onClick={() => void executar({ action: 'start', armaId })}>Iniciar ritual de uma hora</button>
      </div>}
      {opcoes.vinculos.length > 0 && <ul>
        {opcoes.vinculos.map(arma => <li key={arma.id}>
          {arma.name}{arma.noChao ? ' · no chão' : ''}
          {master && arma.noChao && !arma.planoConfirmado && <button type="button" className="btn btn-small" disabled={ocupado}
            onClick={() => void executar({ action: 'confirm-location', armaId: arma.id, mesmoPlano: true })}>
            Confirmar que está no mesmo plano
          </button>}
          {arma.slot !== 'hand1' && arma.slot !== 'hand2' && (['hand1', 'hand2'] as const).map((mao, indice) =>
            <button key={mao} type="button" className="btn btn-small" disabled={ocupado}
              onClick={() => void executar({ action: 'summon', armaId: arma.id, mao,
                expectedCombatVersion: opcoes.combatVersion })}>Invocar na mão {indice + 1}</button>)}
        </li>)}
      </ul>}
    </>}
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

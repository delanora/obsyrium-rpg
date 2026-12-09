import { useCallback, useEffect, useRef, useState } from 'react';
import { BardRitualPanel, type BardRitualOptions } from '../BardRitualPanel';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { newId } from '../../utils';

type Magia = { id: string; name: string };
type Segredos = {
  conhecidos: Magia[];
  opcoesIniciais: Magia[];
  opcoesCopia: (Magia & { custo: number; horas: number })[];
};
type Grimorio = { version: number; presente: boolean; escolhido: boolean; magias: Magia[]; opcoes: Magia[]; segredos: Segredos | null };
type Acao = { action: 'replace-book'; ceremonyConfirmed: true } | { action: 'open-book'; cantrips: string[] }
  | { action: 'learn-rituals'; spellIds: string[] } | { action: 'copy-ritual'; spellId: string; copyConfirmed: true };
type Rituais = BardRitualOptions & { version: number; combatVersion: number | null };

export function WarlockTomePanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const [grimorio, setGrimorio] = useState<Grimorio | null>(null);
  const [selecoes, setSelecoes] = useState(['', '', '']);
  const [iniciais, setIniciais] = useState(['', '']);
  const [copiaId, setCopiaId] = useState('');
  const [copiaConfirmada, setCopiaConfirmada] = useState(false);
  const [rituais, setRituais] = useState<Rituais | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const pendente = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const alvo = masterView ? character.id : 'me';
  const url = `/api/characters/${alvo}/features/warlock-tome`;
  const carregar = useCallback(async () => {
    const atual = await api<Grimorio>(url);
    setGrimorio(atual);
    setRituais(atual.segredos ? await api<Rituais>(`/api/characters/${alvo}/features/tome/ritual`) : null);
  }, [alvo, url]);
  useEffect(() => {
    void carregar().catch(falha => setErro(falha instanceof Error ? falha.message : 'Grimório indisponível.'));
  }, [carregar, character.version]);

  async function preparar(acao: Acao) {
    if (!grimorio || pendente.current) return;
    pendente.current = true;
    setEnviando(true);
    setErro('');
    const chave = JSON.stringify([grimorio.version, acao]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      await api(url, { method: 'POST', body: { ...acao, expectedVersion: grimorio.version, operationId } });
      await carregar();
      setConfirmar(false);
      setCopiaId('');
      setCopiaConfirmada(false);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar o livro.');
    } finally {
      pendente.current = false;
      setEnviando(false);
    }
  }

  const segredos = grimorio?.segredos;
  const copia = segredos?.opcoesCopia.find(magia => magia.id === copiaId);

  return <section className="eldritch-master">
    <h3 className="subsection-title">Livro das Sombras</h3>
    {grimorio?.escolhido ? <>
      <p>{grimorio.magias.map(magia => magia.name).join(', ')}</p>
      {!grimorio.presente && <>
        <p className="section-note">Livro perdido. Os truques e rituais voltam a ficar disponíveis quando você recebe outro.</p>
        {masterView && !readOnly && (confirmar ? <>
          <p className="section-note">Confirme uma hora de cerimônia com o patrono. Ela pode ocorrer durante um descanso.</p>
          <button type="button" className="btn btn-small" disabled={enviando} onClick={() => void preparar({ action: 'replace-book', ceremonyConfirmed: true })}>Confirmar cerimônia</button>{' '}
          <button type="button" className="btn btn-small" disabled={enviando} onClick={() => setConfirmar(false)}>Cancelar</button>
        </> : <button type="button" className="btn btn-small" disabled={enviando} onClick={() => setConfirmar(true)}>Substituir livro perdido</button>)}
      </>}
    </> : grimorio && !readOnly && <>
      <p className="section-note">Escolha três truques de quaisquer listas de classe.</p>
      {selecoes.map((selecionada, indice) => <label key={indice}>Truque {indice + 1}{' '}
        <select value={selecionada} disabled={enviando} onChange={evento => {
          const valor = evento.target.value;
          setSelecoes(anteriores => anteriores.map((item, i) => i === indice ? valor : item));
        }}>
          <option value="">Escolha um truque</option>
          {grimorio.opcoes.filter(magia => magia.id === selecionada || !selecoes.includes(magia.id))
            .map(magia => <option value={magia.id} key={magia.id}>{magia.name}</option>)}
        </select>
      </label>)}
      <button type="button" className="btn btn-small" disabled={enviando || selecoes.some(item => !item)}
        onClick={() => void preparar({ action: 'open-book', cantrips: selecoes })}>Receber Livro das Sombras</button>
    </>}
    {segredos && grimorio?.presente && <>
      <h4>Livro dos Segredos Antigos</h4>
      {segredos.opcoesIniciais.length > 0 && !readOnly && <>
        <p className="section-note">Escolha dois rituais de primeiro círculo de quaisquer classes.</p>
        {iniciais.map((id, indice) => <label key={indice}>Ritual {indice + 1}{' '}
          <select value={id} disabled={enviando} onChange={evento => {
            const atual = evento.target.value;
            setIniciais(anteriores => anteriores.map((item, i) => i === indice ? atual : item));
          }}>
            <option value="">Escolha um ritual</option>
            {segredos.opcoesIniciais.filter(magia => magia.id === id || !iniciais.includes(magia.id))
              .map(magia => <option value={magia.id} key={magia.id}>{magia.name}</option>)}
          </select>
        </label>)}
        <button type="button" className="btn btn-small" disabled={enviando || iniciais.some(id => !id)}
          onClick={() => void preparar({ action: 'learn-rituals', spellIds: iniciais })}>Inscrever rituais iniciais</button>
      </>}
      {masterView && !readOnly && segredos.opcoesCopia.length > 0 && <>
        <label>Copiar ritual{' '}
          <select value={copiaId} disabled={enviando} onChange={evento => {
            setCopiaId(evento.target.value);
            setCopiaConfirmada(false);
          }}>
            <option value="">Escolha um ritual</option>
            {segredos.opcoesCopia.map(magia => <option value={magia.id} key={magia.id}>{magia.name}</option>)}
          </select>
        </label>
        {copia && <>
          <label><input type="checkbox" checked={copiaConfirmada} disabled={enviando}
            onChange={evento => setCopiaConfirmada(evento.target.checked)} />
            Confirmo a fonte escrita e {copia.horas} h de cópia. Custo de {copia.custo} PO.
          </label>
          <button type="button" className="btn btn-small" disabled={enviando || !copiaConfirmada}
            onClick={() => void preparar({ action: 'copy-ritual', spellId: copia.id, copyConfirmed: true })}>Registrar cópia</button>
        </>}
      </>}
    </>}
    {rituais && !readOnly && (rituais.known.length > 0 || rituais.current) &&
      <BardRitualPanel fonte="tome" value={rituais} version={rituais.version} combatVersion={rituais.combatVersion}
        master={masterView} targetId={masterView ? character.id : undefined} refresh={carregar} />}
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

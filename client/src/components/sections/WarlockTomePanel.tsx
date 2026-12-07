import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { newId } from '../../utils';

type Magia = { id: string; name: string };
type Grimorio = { version: number; presente: boolean; escolhido: boolean; magias: Magia[]; opcoes: Magia[] };

export function WarlockTomePanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const [grimorio, setGrimorio] = useState<Grimorio | null>(null);
  const [selecoes, setSelecoes] = useState(['', '', '']);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const pendente = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const url = `/api/characters/${masterView ? character.id : 'me'}/features/warlock-tome`;
  const carregar = useCallback(async () => setGrimorio(await api<Grimorio>(url)), [url]);
  useEffect(() => {
    void carregar().catch(falha => setErro(falha instanceof Error ? falha.message : 'Grimório indisponível.'));
  }, [carregar, character.version]);

  async function preparar(substituir: boolean) {
    if (!grimorio || pendente.current) return;
    pendente.current = true;
    setEnviando(true);
    setErro('');
    const acao = substituir
      ? { action: 'replace-book', ceremonyConfirmed: true }
      : { action: 'open-book', cantrips: selecoes };
    const chave = JSON.stringify([grimorio.version, acao]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      await api(url, { method: 'POST', body: { ...acao, expectedVersion: grimorio.version, operationId } });
      await carregar();
      setConfirmar(false);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar o livro.');
    } finally {
      pendente.current = false;
      setEnviando(false);
    }
  }

  return <section className="eldritch-master">
    <h3 className="subsection-title">Livro das Sombras</h3>
    {grimorio?.escolhido ? <>
      <p>{grimorio.magias.map(magia => magia.name).join(', ')}</p>
      {!grimorio.presente && <>
        <p className="section-note">Livro perdido. Os truques voltam a ficar disponíveis quando você recebe outro.</p>
        {masterView && !readOnly && (confirmar ? <>
          <p className="section-note">Confirme uma hora de cerimônia com o patrono. Ela pode ocorrer durante um descanso.</p>
          <button type="button" className="btn btn-small" disabled={enviando} onClick={() => void preparar(true)}>Confirmar cerimônia</button>{' '}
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
        onClick={() => void preparar(false)}>Receber Livro das Sombras</button>
    </>}
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

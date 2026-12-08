import { useEffect, useState } from 'react';
import { api } from '../../api';
import { newId } from '../../utils';

const nomesDasMaos = { hand1: 'Mão principal', hand2: 'Mão secundária' };
type Mao = keyof typeof nomesDasMaos;
interface OpcoesDaLamina {
  version: number;
  combatVersion: number | null;
  arma: { nome: string; mao: Mao } | null;
  maosLivres: Mao[];
  formas: { id: string; nome: string }[];
}

export function WarlockBladePanel({ fichaId, version, mestre }: { fichaId: string; version: number; mestre: boolean }) {
  const rota = `/api/characters/${mestre ? fichaId : 'me'}/features/warlock/blade`;
  const [opcoes, setOpcoes] = useState<OpcoesDaLamina | null>(null);
  const [forma, setForma] = useState('');
  const [mao, setMao] = useState<Mao | ''>('');
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState('');
  function falha(causa: unknown) {
    setErro(causa instanceof Error ? causa.message : 'Não foi possível atualizar o Pacto da Lâmina.');
  }
  useEffect(() => {
    let atual = true;
    void api<OpcoesDaLamina>(rota).then(dados => { if (atual) setOpcoes(dados); }).catch(causa => { if (atual) falha(causa); });
    return () => { atual = false; };
  }, [rota, version]);

  async function executar(acao: 'manifestar' | 'dispensar') {
    if (!opcoes || pendente) return;
    setPendente(true);
    setErro('');
    try {
      await api(rota, { method: 'POST', body: {
        acao, expectedVersion: opcoes.version, expectedCombatVersion: opcoes.combatVersion, operationId: newId(),
        ...(acao === 'manifestar' ? { forma, mao } : {}),
      } });
    } catch (causa) {
      falha(causa);
    } finally {
      try { setOpcoes(await api<OpcoesDaLamina>(rota)); } catch (causa) { falha(causa); }
      setPendente(false);
    }
  }

  return <section className="eldritch-master">
    <h3 className="subsection-title">Pacto da Lâmina</h3>
    {opcoes?.arma && <p role="status">{opcoes.arma.nome} do Pacto · {nomesDasMaos[opcoes.arma.mao]}</p>}
    {opcoes && <>
      <label className="field">Forma da arma
        <select value={forma} disabled={pendente} onChange={evento => setForma(evento.target.value)}>
          <option value="">Escolha uma arma corpo a corpo</option>
          {opcoes.formas.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
        </select>
      </label>
      <label className="field">Empunhadura
        <select value={mao} disabled={pendente} onChange={evento => setMao(evento.target.value as Mao | '')}>
          <option value="">Escolha uma mão livre</option>
          {opcoes.maosLivres.map(item => <option key={item} value={item}>{nomesDasMaos[item]}</option>)}
        </select>
      </label>
      <button type="button" className="btn btn-small" disabled={pendente || !forma || !mao || !opcoes.maosLivres.includes(mao)}
        onClick={() => void executar('manifestar')}>Manifestar arma{opcoes.combatVersion !== null ? ' (Ação)' : ''}</button>
      {opcoes.arma && <button type="button" className="btn btn-small" disabled={pendente}
        onClick={() => void executar('dispensar')}>Dispensar arma</button>}
    </>}
    {erro && <p role="alert">{erro}</p>}
  </section>;
}

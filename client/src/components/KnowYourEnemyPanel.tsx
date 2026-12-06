import { useState } from 'react';
import { api } from '../api';

const criterios = {
  strength: 'Força',
  dexterity: 'Destreza',
  constitution: 'Constituição',
  armorClass: 'Classe de Armadura',
  hpCurrent: 'PV atuais',
  classLevels: 'Níveis totais de classe',
  fighterLevels: 'Níveis de Guerreiro',
};
const comparacoes = {
  igual: 'Igual ao Guerreiro',
  superior: 'Superior ao Guerreiro',
  inferior: 'Inferior ao Guerreiro',
  indisponivel: 'Sem nível de classe registrado',
};
type Criterio = keyof typeof criterios;
type Alvo = { kind: 'character' | 'creature'; id: string; name: string };
type Resultado = { criterio: Criterio; comparacao: keyof typeof comparacoes };

export function KnowYourEnemyPanel({ characterId, master }: { characterId: string; master: boolean }) {
  const [alvos, setAlvos] = useState<Alvo[] | null>(null);
  const [alvo, setAlvo] = useState('');
  const [primeiro, setPrimeiro] = useState<Criterio>('strength');
  const [segundo, setSegundo] = useState<Criterio>('dexterity');
  const [confirmado, setConfirmado] = useState(false);
  const [resultado, setResultado] = useState<Resultado[]>([]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const endpoint = `/api/characters/${characterId}/features/know-your-enemy`;
  const alvoEscolhido = alvos?.find(opcao => `${opcao.kind}:${opcao.id}` === alvo);

  async function executar() {
    if (ocupado) return;
    setOcupado(true);
    setErro('');
    try {
      if (!alvos) {
        setAlvos((await api<{ alvos: Alvo[] }>(`${endpoint}/options`)).alvos);
      } else if (alvoEscolhido && confirmado && primeiro !== segundo) {
        const { kind, id } = alvoEscolhido;
        const resposta = await api<{ resultados: Resultado[] }>(endpoint, {
          method: 'POST',
          body: { alvo: { kind, id }, criterios: [primeiro, segundo], minutoConfirmado: confirmado },
        });
        setResultado(resposta.resultados);
        setConfirmado(false);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível fazer a comparação.');
    } finally {
      setOcupado(false);
    }
  }

  return <section className="bard-performance-panel">
    <h3>Conheça seu Inimigo</h3>
    <p>Após um minuto observando ou interagindo fora de combate, escolha duas características para comparar com as suas. O Mestre confirma a observação e informa só a comparação.</p>
    {master && (alvos ? <>
      <label className="field">Criatura observada
        <select value={alvo} disabled={ocupado} onChange={evento => {
          setAlvo(evento.target.value);
          setConfirmado(false);
          setResultado([]);
        }}>
          <option value="">Escolha o alvo</option>
          {alvos.map(opcao => <option key={`${opcao.kind}:${opcao.id}`} value={`${opcao.kind}:${opcao.id}`}>{opcao.name}</option>)}
        </select>
      </label>
      {([['Primeira característica', primeiro, setPrimeiro], ['Segunda característica', segundo, setSegundo]] as const)
        .map(([rotulo, valor, definir]) => <label className="field" key={rotulo}>{rotulo}
          <select value={valor} disabled={ocupado} onChange={evento => {
            definir(evento.target.value as Criterio);
            setResultado([]);
          }}>
            {Object.entries(criterios).map(([chave, nome]) => <option value={chave} key={chave}>{nome}</option>)}
          </select>
        </label>)}
      <label>
        <input type="checkbox" disabled={ocupado || !alvoEscolhido} checked={confirmado}
          onChange={evento => setConfirmado(evento.target.checked)} />
        Confirmo um minuto de observação ou interação fora de combate
      </label>
      <button type="button" className="btn btn-small" onClick={() => void executar()}
        disabled={ocupado || !alvoEscolhido || !confirmado || primeiro === segundo}>Comparar</button>
      {resultado.length > 0 && <ul aria-live="polite">
        {resultado.map(item => <li key={item.criterio}>{criterios[item.criterio]} · {comparacoes[item.comparacao]}</li>)}
      </ul>}
    </> : <button type="button" className="btn btn-small" disabled={ocupado} onClick={() => void executar()}>Escolher criatura</button>)}
    {erro && <p role="alert" className="form-error">{erro}</p>}
  </section>;
}

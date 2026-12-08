import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { newId } from '../../utils';

interface Alvo { kind: 'character' | 'creature' | 'combatant'; id: string; nome: string }
interface Opcoes {
  version: number; combatVersion: number | null; modo: 'grid' | 'assistido'; usos: number; alvos: Alvo[];
}
const key = (alvo: Alvo) => `${alvo.kind}:${alvo.id}`;
const direcoes = ['Direita', 'Diagonal inferior direita', 'Baixo', 'Diagonal inferior esquerda',
  'Esquerda', 'Diagonal superior esquerda', 'Cima', 'Diagonal superior direita'];

export function WarlockFeyPresencePanel({ fichaId, version, mestre, combatVersion, onClose }: {
  fichaId: string; version: number; mestre: boolean; combatVersion?: number; onClose?: () => void;
}) {
  const rota = `/api/characters/${mestre ? fichaId : 'me'}/features/warlock/fey-presence`;
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [abrir, setAbrir] = useState(Boolean(onClose));
  const [condicao, setCondicao] = useState('charmed');
  const [graus, setGraus] = useState(0);
  const [incluirOrigem, setIncluirOrigem] = useState(false);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => setOpcoes(await api<Opcoes>(rota)), [rota]);
  function falha(causa: unknown) {
    setErro(causa instanceof Error ? causa.message : 'Não foi possível atualizar Presença Feérica.');
  }
  useEffect(() => { if (abrir) void carregar().catch(falha); }, [abrir, carregar, version, combatVersion]);
  async function usar() {
    if (!opcoes || ocupado) return;
    setOcupado(true);
    setErro('');
    try {
      await api(rota, { method: 'POST', body: {
        condicao, expectedVersion: opcoes.version, expectedCombatVersion: opcoes.combatVersion, operationId: newId(),
        ...(opcoes.modo === 'grid' ? { modo: 'grid', graus, incluirOrigem } : {
          modo: 'assistido', areaConfirmada: confirmar,
          alvos: opcoes.alvos.filter(alvo => selecionados.includes(key(alvo))).map(({ kind, id }) => ({ kind, id })),
        }),
      } });
      setConfirmar(false);
      setSelecionados([]);
      setAbrir(false);
      onClose?.();
    } catch (causa) {
      falha(causa);
      await carregar().catch(falha);
    } finally {
      setOcupado(false);
    }
  }
  return <section className="eldritch-master">
    <h3 className="subsection-title">Presença Feérica</h3>
    <button type="button" className="btn btn-small" onClick={onClose ?? (() => setAbrir(valor => !valor))}>
      {abrir ? 'Fechar Presença Feérica' : 'Configurar Presença Feérica'}
    </button>
    {abrir && opcoes && <>
      <p>Cubo de 3 m a partir do Bruxo · {opcoes.usos} uso disponível</p>
      {opcoes.modo === 'assistido' && !mestre ? <p>O Mestre confirma as criaturas no cubo sem grid.</p> : <>
        <label className="field">Condição
          <select value={condicao} onChange={evento => setCondicao(evento.target.value)}>
            <option value="charmed">Enfeitiçado</option><option value="frightened">Amedrontado</option>
          </select>
        </label>
        {opcoes.modo === 'grid' ? <>
          <label className="field">Direção do cubo
            <select value={graus} onChange={evento => setGraus(Number(evento.target.value))}>
              {direcoes.map((direcao, indice) => <option key={direcao} value={indice * 45}>{direcao}</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={incluirOrigem} onChange={evento => setIncluirOrigem(evento.target.checked)} /> Incluir o Bruxo</label>
        </> : <>
          <label className="field">Criaturas no cubo
            <select multiple value={selecionados} onChange={evento =>
              setSelecionados(Array.from(evento.target.selectedOptions, option => option.value))}>
              {opcoes.alvos.map(alvo => <option key={key(alvo)} value={key(alvo)}>{alvo.nome}</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={confirmar} onChange={evento => setConfirmar(evento.target.checked)} /> Confirmo todas as criaturas no cubo</label>
        </>}
        <button type="button" className="btn btn-small"
          disabled={ocupado || opcoes.usos === 0 || (opcoes.modo === 'assistido' && !confirmar)}
          onClick={() => void usar()}>Usar Presença Feérica{opcoes.combatVersion !== null ? ' (Ação)' : ''}</button>
      </>}
    </>}
    {erro && <p role="alert">{erro}</p>}
  </section>;
}

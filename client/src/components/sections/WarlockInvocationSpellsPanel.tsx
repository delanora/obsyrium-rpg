import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { newId } from '../../utils';

interface Opcoes {
  version: number;
  magias: { id: string; nome: string; tempo: string; somenteBruxo: boolean; espacoDePacto: boolean; disponivel: boolean; porAlvo?: boolean }[];
  alvosCarcere?: { kind: 'combatant' | 'creature'; id: string; nome: string }[];
}

export function WarlockInvocationSpellsPanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const rota = `/api/characters/${masterView ? character.id : 'me'}/features/warlock/invocation-spells`;
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [alvoId, setAlvoId] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    try {
      setOpcoes(await api<Opcoes>(rota));
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível abrir as invocações.');
    }
  }, [rota]);
  useEffect(() => { void carregar(); }, [carregar, character.version]);

  async function conjurar(invocacaoId: string, porAlvo?: boolean) {
    if (!opcoes || ocupado) return;
    const alvo = porAlvo ? opcoes.alvosCarcere?.find(item => item.id === alvoId) : undefined;
    if (porAlvo && !alvo) return;
    setOcupado(true);
    setErro('');
    try {
      await api(rota, { method: 'POST', body: {
        expectedVersion: opcoes.version, operationId: newId(), invocacaoId, confirmado: true,
        ...(alvo ? { alvo: { kind: alvo.kind, id: alvo.id } } : {}),
      } });
      setConfirmar(null);
      setAlvoId('');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar a conjuração.');
    } finally {
      await carregar();
      setOcupado(false);
    }
  }

  if (!opcoes?.magias.length && !erro) return null;
  return <section className="eldritch-master">
    <h3 className="subsection-title">Magias de Invocações Místicas</h3>
    <p className="section-note">O Mestre confirma a conjuração e resolve seus efeitos.</p>
    {erro && <p role="alert">{erro}</p>}
    <ul>
      {opcoes?.magias.map(magia => <li key={magia.id}>
        <strong>{magia.nome}</strong> · {magia.tempo} · {magia.espacoDePacto ? 'Espaço de Pacto, 1 uso por descanso longo'
          : magia.porAlvo ? '1 uso por alvo a cada descanso longo' : 'À vontade'}
        {magia.somenteBruxo && ' · em si mesmo'}
        {!magia.disponivel && ' · indisponível'}
        {masterView && !readOnly && magia.disponivel && (confirmar === magia.id ? <>
          <p>Confirme o tempo, os alvos e os requisitos da conjuração.</p>
          {magia.porAlvo && <label className="field">Alvo de Correntes de Cárcere
            <select value={alvoId} disabled={ocupado} onChange={evento => setAlvoId(evento.target.value)}>
              <option value="">Escolha uma criatura</option>
              {opcoes.alvosCarcere?.map(alvo => <option key={alvo.id} value={alvo.id}>{alvo.nome}</option>)}
            </select>
          </label>}
          <button type="button" className="btn btn-small" disabled={ocupado || (magia.porAlvo && !alvoId)}
            onClick={() => void conjurar(magia.id, magia.porAlvo)}>Confirmar conjuração</button>
          <button type="button" className="btn btn-small" disabled={ocupado} onClick={() => setConfirmar(null)}>Cancelar</button>
        </> : <button type="button" className="btn btn-small" disabled={ocupado}
          onClick={() => setConfirmar(magia.id)}>Registrar conjuração</button>)}
      </li>)}
    </ul>
  </section>;
}

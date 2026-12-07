import { useRef, useState } from 'react';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { newId } from '../../utils';

type Mudanca = { action: 'learn' | 'cast'; spellId: string; version: number };

export function WarlockArcanumPanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const [selecoes, setSelecoes] = useState<Record<string, string>>({});
  const [alteracoes, setAlteracoes] = useState<Record<string, Mudanca>>({});
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const emExecucao = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const classe = character.classes.find(entrada => entrada.classKey === 'warlock');
  const escolhas = classe?.featureChoices?.filter(escolha =>
    escolha.featureId.startsWith('mystic-arcanum-') && escolha.level <= classe.level) ?? [];
  if (!escolhas.length) return null;

  async function executar(featureId: string, action: Mudanca['action']) {
    if (emExecucao.current) return;
    emExecucao.current = true;
    setOcupado(true);
    setErro('');
    const expectedVersion = Math.max(character.version, ...Object.values(alteracoes).map(item => item.version));
    const decisao = action === 'learn' ? { spellId: selecoes[featureId] } : { adjudicated: true };
    const chave = JSON.stringify([expectedVersion, featureId, action, decisao]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      const url = `/api/characters/${masterView ? character.id : 'me'}/features/mystic-arcanum`;
      const resultado = await api<Mudanca>(url, {
        method: 'POST', body: { expectedVersion, featureId, action, operationId, ...decisao },
      });
      setAlteracoes(anteriores => ({ ...anteriores, [featureId]: resultado }));
      setConfirmar(null);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar o Arcanum.');
    } finally {
      emExecucao.current = false;
      setOcupado(false);
    }
  }

  return <section className="eldritch-master">
    <h3 className="subsection-title">Arcanum Místico</h3>
    <p className="section-note">Uma conjuração por magia aprendida a cada descanso longo, com resolução pelo Mestre.</p>
    <ul>
      {escolhas.map(escolha => {
        const id = escolha.featureId;
        const local = alteracoes[id];
        const recente = local && local.version > character.version;
        const magiaId = escolha.chosen[0] ?? (recente ? local.spellId : undefined);
        const magia = escolha.options.find(opcao => opcao.key === magiaId);
        const recurso = character.classAdjustments.resources.find(item => item.id === id);
        const disponivel = (recurso?.remaining ?? 0) > 0 && !(recente && local.action === 'cast');
        return <li key={id}>
          <strong>{escolha.name}</strong>{' '}
          {magia ? <>
            <span>{magia.name} · {disponivel ? 'Disponível' : 'Uso gasto'}</span>{' '}
            {masterView && !readOnly && disponivel && (confirmar === id ? <>
              <span>Confirme que o tempo e os requisitos narrativos foram cumpridos.</span>{' '}
              <button type="button" className="btn btn-small" disabled={ocupado} onClick={() => void executar(id, 'cast')}>Confirmar conjuração</button>{' '}
              <button type="button" className="btn btn-small" disabled={ocupado} onClick={() => setConfirmar(null)}>Cancelar</button>
            </> : <button type="button" className="btn btn-small" disabled={ocupado} onClick={() => setConfirmar(id)}>Registrar conjuração</button>)}
          </> : !readOnly ? <>
            <label>Magia{' '}
              <select value={selecoes[id] ?? ''} disabled={ocupado} onChange={evento => {
                const valor = evento.target.value;
                setSelecoes(anteriores => ({ ...anteriores, [id]: valor }));
              }}>
                <option value="">Escolha uma magia</option>
                {escolha.options.map(opcao => <option key={opcao.key} value={opcao.key}>{opcao.name}</option>)}
              </select>
            </label>{' '}
            <button type="button" className="btn btn-small" disabled={ocupado || !selecoes[id]} onClick={() => void executar(id, 'learn')}>
              Aprender Arcanum
            </button>
          </> : <span>Escolha pendente</span>}
        </li>;
      })}
    </ul>
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

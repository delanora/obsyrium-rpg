import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { BardRitualPanel, type BardRitualOptions } from '../BardRitualPanel';
import { newId } from '../../utils';

interface OpcoesFamiliar {
  version: number;
  combatVersion: number | null;
  familiar: { id: string; nome: string; naturezaNome: string; perdido?: boolean; recolhido?: true } | null;
  formas: { key: string; nome: string }[];
  naturezas: { key: string; nome: string }[];
  ritual: BardRitualOptions;
}

export function WarlockFamiliarPanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const [opcoes, setOpcoes] = useState<OpcoesFamiliar | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const targetId = masterView ? character.id : undefined;
  const carregar = useCallback(async () => {
    try {
      setOpcoes(await api<OpcoesFamiliar>(`/api/characters/${targetId ?? 'me'}/features/warlock/ritual`));
      setErro('');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível abrir o Pacto da Corrente.');
    }
  }, [targetId]);
  useEffect(() => {
    void carregar();
  }, [carregar, character.version]);
  const familiar = opcoes?.familiar;
  async function alterarPresenca(acao: 'recolher' | 'trazer' | 'dispensar') {
    if (!opcoes || ocupado) return;
    if (acao === 'trazer' && !window.confirm('Confirma um espaço livre a até 9 m do Bruxo?')) return;
    if (acao === 'dispensar' && !window.confirm('Dispensar o familiar definitivamente? Será preciso conjurar Encontrar Familiar para criar outro vínculo.')) return;
    setOcupado(true);
    setErro('');
    try {
      await api(`/api/characters/${targetId ?? 'me'}/features/warlock/familiar/presence`, { method: 'POST', body: {
        operationId: newId(), expectedVersion: opcoes.version, acao,
        ...(acao === 'trazer' ? { localConfirmado: true } : {}),
        ...(acao === 'dispensar' ? { confirmarDispensa: true } : {}),
      } });
      await carregar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível alterar a presença do familiar.');
    } finally {
      setOcupado(false);
    }
  }

  return <section className="eldritch-master">
    <h3 className="subsection-title">Pacto da Corrente</h3>
    {opcoes?.familiar && <p>Familiar · {opcoes.familiar.nome} · {opcoes.familiar.naturezaNome}</p>}
    {opcoes && familiar && !familiar.perdido && familiar.recolhido && <p>Recolhido na dimensão de bolso.</p>}
    {opcoes?.combatVersion === null && !readOnly && familiar && !familiar.perdido && <>
      {!familiar.recolhido ? <button type="button" className="btn btn-small" disabled={ocupado}
        onClick={() => void alterarPresenca('recolher')}>Recolher familiar</button>
        : masterView ? <button type="button" className="btn btn-small" disabled={ocupado}
          onClick={() => void alterarPresenca('trazer')}>Confirmar retorno do familiar</button>
          : <p className="section-note">O Mestre confirma o local do retorno na exploração.</p>}
      <button type="button" className="btn btn-small" disabled={ocupado}
        onClick={() => void alterarPresenca('dispensar')}>Dispensar familiar</button>
    </>}
    {opcoes && !readOnly && <BardRitualPanel value={opcoes.ritual} version={opcoes.version}
      combatVersion={opcoes.combatVersion} master={masterView} targetId={targetId} refresh={carregar}
      fonte="warlock" formasFamiliar={opcoes.formas} naturezasFamiliar={opcoes.naturezas} />}
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

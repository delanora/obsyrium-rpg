import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { useSheetAccess } from '../../readonly';
import type { Character } from '../../types';
import { BardRitualPanel, type BardRitualOptions } from '../BardRitualPanel';

interface OpcoesFamiliar {
  version: number;
  combatVersion: number | null;
  familiar: { id: string; nome: string; naturezaNome: string } | null;
  formas: { key: string; nome: string }[];
  naturezas: { key: string; nome: string }[];
  ritual: BardRitualOptions;
}

export function WarlockFamiliarPanel({ character }: { character: Character }) {
  const { masterView, readOnly } = useSheetAccess();
  const [opcoes, setOpcoes] = useState<OpcoesFamiliar | null>(null);
  const [erro, setErro] = useState('');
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

  return <section className="eldritch-master">
    <h3 className="subsection-title">Pacto da Corrente</h3>
    {opcoes?.familiar && <p>Familiar · {opcoes.familiar.nome} · {opcoes.familiar.naturezaNome}</p>}
    {opcoes && !readOnly && <BardRitualPanel value={opcoes.ritual} version={opcoes.version}
      combatVersion={opcoes.combatVersion} master={masterView} targetId={targetId} refresh={carregar}
      fonte="warlock" formasFamiliar={opcoes.formas} naturezasFamiliar={opcoes.naturezas} />}
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </section>;
}

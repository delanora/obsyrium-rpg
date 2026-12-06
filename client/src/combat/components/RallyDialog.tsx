import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api';
import type { CombatDto, CombatantDto } from '../../types';
import { newId } from '../../utils';

export function RallyDialog({ combat, unidade, mestre, onClose, onCombatChange }: {
  combat: CombatDto;
  unidade: CombatantDto;
  mestre: boolean;
  onClose: () => void;
  onCombatChange: (combat: CombatDto) => void;
}) {
  const [alvo, setAlvo] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pontosAssistidos, setPontosAssistidos] = useState<number | null>(null);
  const enviando = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const alvos = combat.combatants.filter(item => item.id !== unidade.id);

  async function reunirAliado() {
    if (!alvo || enviando.current || unidade.turnEconomy.bonusActionUsed) return;
    enviando.current = true;
    setOcupado(true);
    setErro('');
    const chave = JSON.stringify([combat.version, unidade.id, alvo, confirmado]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      const resposta = await api<{ combat: CombatDto; pontos: number; assistido: boolean }>('/api/combat/maneuvers/rally', {
        method: 'POST',
        body: { combatId: combat.id, combatantId: unidade.id, targetCombatantId: alvo,
          expectedVersion: combat.version, operationId, ...(mestre && confirmado ? { confirmar: true } : {}) },
      });
      onCombatChange(resposta.combat);
      if (resposta.assistido) setPontosAssistidos(resposta.pontos);
      else onClose();
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível reunir o aliado.');
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }
  return createPortal(<div className="modal-backdrop">
    <form className="modal" role="dialog" aria-modal="true" aria-label="Reunir"
      onSubmit={event => { event.preventDefault(); void reunirAliado(); }}
      onKeyDown={event => { if (event.key === 'Escape' && !ocupado) onClose(); }}>
      <h3>Reunir</h3>
      {pontosAssistidos !== null ? <p role="status">O aliado recebe {pontosAssistidos} PV temporários. O Mestre aplica o resultado.</p> : <>
        <p>Use sua Ação Bônus e um dado de superioridade para conceder PV temporários a um aliado que veja ou ouça você.</p>
        <label className="field">Aliado
          <select autoFocus value={alvo} onChange={event => { setAlvo(event.target.value); setConfirmado(false); }} disabled={ocupado}>
            <option value="">Escolha o aliado</option>
            {alvos.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {mestre && <label><input type="checkbox" checked={confirmado} disabled={ocupado}
          onChange={event => setConfirmado(event.target.checked)} /> Confirmar que é aliado e vê ou ouve o Guerreiro</label>}
        {erro && <p className="form-error" role="alert">{erro}</p>}
      </>}
      <div className="modal-actions">
        <button className="btn" type="button" disabled={ocupado} onClick={onClose}>{pontosAssistidos !== null ? 'Fechar' : 'Cancelar'}</button>
        {pontosAssistidos === null && <button className="btn btn-primary" type="submit"
          disabled={ocupado || !alvo || unidade.turnEconomy.bonusActionUsed}>Usar Reunir</button>}
      </div>
    </form>
  </div>, document.body);
}

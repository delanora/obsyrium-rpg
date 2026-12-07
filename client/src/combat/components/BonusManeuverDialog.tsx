import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api';
import type { CombatDto, CombatantDto } from '../../types';
import { newId } from '../../utils';

export function BonusManeuverDialog({ combat, unidade, mestre, manobra, onClose, onCombatChange }: {
  combat: CombatDto;
  unidade: CombatantDto;
  mestre: boolean;
  manobra: 'rally' | 'feint' | 'command';
  onClose: () => void;
  onCombatChange: (combat: CombatDto) => void;
}) {
  const finta = manobra === 'feint';
  const comando = manobra === 'command';
  const titulo = finta ? 'Ataque de Finta' : comando ? 'Ataque de Comando' : 'Reunir';
  const rotuloDoAlvo = finta ? 'Alvo' : 'Aliado';
  const [alvo, setAlvo] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [pontosAssistidos, setPontosAssistidos] = useState<number | null>(null);
  const enviando = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const alvos = combat.combatants.filter(item => item.id !== unidade.id);

  async function usarManobra() {
    if (!alvo || enviando.current || unidade.turnEconomy.bonusActionUsed) return;
    enviando.current = true;
    setOcupado(true);
    setErro('');
    const chave = JSON.stringify([combat.version, unidade.id, alvo, confirmado]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      const resposta = await api<{ combat: CombatDto; pontos: number; assistido: boolean }>('/api/combat/maneuvers/' + manobra, {
        method: 'POST',
        body: { combatId: combat.id, combatantId: unidade.id, targetCombatantId: alvo,
          expectedVersion: combat.version, operationId, ...(mestre && confirmado ? { confirmar: true } : {}) },
      });
      onCombatChange(resposta.combat);
      if (resposta.assistido) setPontosAssistidos(resposta.pontos);
      else onClose();
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível executar a manobra.');
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }
  return createPortal(<div className="modal-backdrop">
    <form className="modal" role="dialog" aria-modal="true" aria-label={titulo}
      onSubmit={event => { event.preventDefault(); void usarManobra(); }}
      onKeyDown={event => { if (event.key === 'Escape' && !ocupado) onClose(); }}>
      <h3>{titulo}</h3>
      {pontosAssistidos !== null ? <p role="status">O aliado recebe {pontosAssistidos} PV temporários. O Mestre aplica o resultado.</p> : <>
        <p>{finta ? 'Use sua Ação Bônus e um dado de superioridade para fintar um alvo a até 1,5 m. O próximo ataque contra ele neste turno recebe vantagem, e o dado soma ao dano no acerto.'
          : comando ? 'Abra mão de um ataque e gaste sua Ação Bônus e um dado de superioridade. Um aliado que veja ou ouça você poderá usar a Reação para atacar.'
          : 'Use sua Ação Bônus e um dado de superioridade para conceder PV temporários a um aliado que veja ou ouça você.'}</p>
        <label className="field">{rotuloDoAlvo}
          <select autoFocus aria-label={rotuloDoAlvo} value={alvo} onChange={event => { setAlvo(event.target.value); setConfirmado(false); }} disabled={ocupado}>
            <option value="">Escolha {finta ? 'o alvo' : 'o aliado'}</option>
            {alvos.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {mestre && <label><input type="checkbox" checked={confirmado} disabled={ocupado}
          onChange={event => setConfirmado(event.target.checked)} /> {finta ? 'Confirmar a distância de até 1,5 m' : 'Confirmar que é aliado e vê ou ouve o Guerreiro'}</label>}
        {erro && <p className="form-error" role="alert">{erro}</p>}
      </>}
      <div className="modal-actions">
        <button className="btn" type="button" disabled={ocupado} onClick={onClose}>{pontosAssistidos !== null ? 'Fechar' : 'Cancelar'}</button>
        {pontosAssistidos === null && <button className="btn btn-primary" type="submit"
          disabled={ocupado || !alvo || unidade.turnEconomy.bonusActionUsed}>Usar {titulo}</button>}
      </div>
    </form>
  </div>, document.body);
}

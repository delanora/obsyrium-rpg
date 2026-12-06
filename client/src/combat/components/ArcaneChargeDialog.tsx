import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api';
import { feetToMeters, metersToFeet } from '../../sceneUnits';
import type { CombatDto, CombatantDto } from '../../types';
import { newId } from '../../utils';

export function ArcaneChargeDialog({ combat, unidade, mestre, onClose, onCombatChange }: {
  combat: CombatDto;
  unidade: CombatantDto;
  mestre: boolean;
  onClose: () => void;
  onCombatChange: (combat: CombatDto) => void;
}) {
  const origem = unidade.spatial?.position;
  const [x, setX] = useState(origem ? String(feetToMeters(origem.xFeet)) : '');
  const [y, setY] = useState(origem ? String(feetToMeters(origem.yFeet)) : '');
  const [confirmada, setConfirmada] = useState(false);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);
  const recibos = useRef(new Map<string, string>());
  const passo = unidade.spatial?.effectiveSize === 'tiny' ? 0.75 : 1.5;

  async function teleportar() {
    if (enviando.current || !unidade.arcaneChargeAvailable || !x || !y) return;
    enviando.current = true;
    setOcupado(true);
    setErro('');
    const destino = { xFeet: metersToFeet(Number(x)), yFeet: metersToFeet(Number(y)) };
    const chave = JSON.stringify([combat.version, unidade.id, destino, confirmada]);
    const operationId = recibos.current.get(chave) ?? newId();
    recibos.current.set(chave, operationId);
    try {
      const resposta = await api<{ combat: CombatDto }>('/api/combat/arcane-charge', {
        method: 'POST',
        body: { combatId: combat.id, combatantId: unidade.id, expectedVersion: combat.version,
          operationId, destino, ...(mestre && confirmada ? { visibilidadeConfirmada: true } : {}) },
      });
      onCombatChange(resposta.combat);
      onClose();
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível teleportar.');
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }
  return createPortal(<div className="modal-backdrop">
    <form className="modal" role="dialog" aria-modal="true" aria-label="Carga Arcana"
      onSubmit={event => { event.preventDefault(); void teleportar(); }}
      onKeyDown={event => { if (event.key === 'Escape' && !ocupado) onClose(); }}>
      <h3>Carga Arcana</h3>
      <p>Escolha um espaço visível e desocupado a até 9 m de {unidade.name}.</p>
      <label className="field">X do destino (m)
        <input autoFocus type="number" min={0} step={passo} value={x} required disabled={ocupado}
          onChange={event => { setX(event.target.value); setConfirmada(false); }} />
      </label>
      <label className="field">Y do destino (m)
        <input type="number" min={0} step={passo} value={y} required disabled={ocupado}
          onChange={event => { setY(event.target.value); setConfirmada(false); }} />
      </label>
      {mestre && <label><input type="checkbox" checked={confirmada} disabled={ocupado}
        onChange={event => setConfirmada(event.target.checked)} /> Confirmar visão do destino</label>}
      {erro && <p className="form-error" role="alert">{erro}</p>}
      <div className="modal-actions">
        <button className="btn" type="button" disabled={ocupado} onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" type="submit" disabled={ocupado || !origem || !unidade.arcaneChargeAvailable}>Teleportar</button>
      </div>
    </form>
  </div>, document.body);
}

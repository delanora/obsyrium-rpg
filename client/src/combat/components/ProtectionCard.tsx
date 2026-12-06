import { useRef, useState } from 'react';
import { api } from '../../api';
import { createOperationId } from '../../utils';
import { Icon } from '../../components/Icon';
import type { CombatResolutionCardDto } from '../../types';
import { notifyResolutionRequestsChanged } from '../resolutionApi';

type Acao = 'use' | 'decline' | 'confirm' | 'cancel';

export function ProtectionCard({ value, disabled, defensor }: {
  value: NonNullable<CombatResolutionCardDto['protection']>;
  disabled: boolean;
  defensor: string;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const emCurso = useRef(false);
  const recibos = useRef(new Map<string, string>());
  async function decidir(action: Acao) {
    if (emCurso.current || disabled) return;
    emCurso.current = true;
    setOcupado(true);
    setErro('');
    const chave = `${value.id}:${action}:${value.version}`;
    const operationId = recibos.current.get(chave) ?? createOperationId();
    recibos.current.set(chave, operationId);
    try {
      await api('/api/combat/protection/decision', {
        method: 'POST', body: {
          combatId: value.combatId, opportunityId: value.id, expectedVersion: value.version, operationId, action,
        },
      });
      notifyResolutionRequestsChanged();
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível concluir a decisão de Proteção.');
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  }
  return <article className="resolution-card arcane" aria-label="Proteção" data-resolution-kind="protection">
    <header className="resolution-card-head">
      <span className="resolution-card-icon arcane"><Icon name="shield" size={15} /></span>
      <span className="resolution-card-title">Proteção</span>
      <span className="resolution-card-target">{defensor}</span>
    </header>
    <p>O ataque aguarda a decisão. Use sua Reação para impor desvantagem.</p>
    {value.canConfirm && <p>Confirme que o defensor vê o atacante e está a até 1,5 m da criatura atacada.</p>}
    <div className="resolution-card-actions">
      {value.canUse && <button className="btn btn-small" type="button" disabled={disabled || ocupado} onClick={() => void decidir('use')}>Usar Proteção</button>}
      {value.canDecline && <button className="btn btn-small" type="button" disabled={disabled || ocupado} onClick={() => void decidir('decline')}>Recusar</button>}
      {value.canConfirm && <button className="btn btn-small" type="button" disabled={disabled || ocupado} onClick={() => void decidir('confirm')}>Confirmar visão e alcance</button>}
      {value.canCancel && <button className="btn btn-small" type="button" disabled={disabled || ocupado} onClick={() => void decidir('cancel')}>Cancelar ataque</button>}
    </div>
    {erro && <p className="form-error" role="alert">{erro}</p>}
  </article>;
}

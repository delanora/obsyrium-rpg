import { useState } from 'react';
import type { CombatantDto } from '../../types';

export function FamiliarAttackPanel({ familiar, alvos, busy, atacar }: {
  familiar: CombatantDto;
  alvos: CombatantDto[];
  busy: boolean;
  atacar: (attackId: string, targetCombatantId: string) => void;
}) {
  const [ataqueId, escolherAtaque] = useState(familiar.familiar?.ataques[0]?.id ?? '');
  const [alvoId, escolherAlvo] = useState('');
  const ataques = familiar.familiar?.ataques ?? [];
  return <details className="combat-creature-ability-tray">
    <summary>Ataque do familiar</summary>
    <p className="section-note">Cede um ataque do Bruxo e gasta a Reação do familiar.</p>
    <label className="field">Ataque
      <select value={ataqueId} onChange={e => escolherAtaque(e.target.value)} disabled={busy}>
        {ataques.map(ataque => <option key={ataque.id} value={ataque.id}>{ataque.name}</option>)}
      </select>
    </label>
    <label className="field">Alvo do familiar
      <select value={alvoId} onChange={e => escolherAlvo(e.target.value)} disabled={busy}>
        <option value="">Escolha um alvo</option>
        {alvos.map(alvo => <option key={alvo.id} value={alvo.id}>{alvo.name}</option>)}
      </select>
    </label>
    <button type="button" className="btn btn-small"
      disabled={busy || !ataques.some(ataque => ataque.id === ataqueId) || !alvos.some(alvo => alvo.id === alvoId)}
      onClick={() => atacar(ataqueId, alvoId)}>Ceder ataque</button>
  </details>;
}

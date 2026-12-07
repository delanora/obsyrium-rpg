import type { CombatantDto } from '../../types';

export type AttackManeuver = NonNullable<CombatantDto['attackManeuvers']>[number];
const nomes: Record<AttackManeuver, string> = {
  'lunging-attack': 'Ataque Estendido',
  'precision-attack': 'Ataque Preciso',
};

export function AttackManeuverPicker({ opcoes, value, onChange, disabled }: {
  opcoes: AttackManeuver[];
  value: AttackManeuver | '';
  onChange: (valor: AttackManeuver | '') => void;
  disabled: boolean;
}) {
  return <label className="field">
    Manobra de ataque
    <select value={value} disabled={disabled} onChange={event => onChange(event.target.value as AttackManeuver | '')}>
      <option value="">Sem manobra</option>
      {opcoes.map(maneuver => <option key={maneuver} value={maneuver}>{nomes[maneuver]}</option>)}
    </select>
  </label>;
}

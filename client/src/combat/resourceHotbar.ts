import type { Character, CombatantDto } from '../types';
import type { CombatHotbarEntry } from './hotbar';

export type ExecutableResourceId = 'second-wind' | 'action-surge' | 'breath-weapon' | 'lay-on-hands' | 'bardic-inspiration' | 'rage' | 'reckless-attack' | 'frenzy' | 'intimidating-presence' | 'fey-presence' | 'eagle-dash' | 'wolf-knockdown' | 'eagle-flight-start' | 'countercharm' | 'battle-magic' | 'arcane-charge' | 'rally' | 'feinting-attack' | 'commanders-strike' | 'evasive-footwork' | 'attack-maneuvers';
/** Apresentação apenas: posse, saldo e efeitos são revalidados pelo executor. */
export function resourceHotbarEntries(character: Character | null | undefined, own: CombatantDto | null, ownTurn: boolean): CombatHotbarEntry[] {
  if (!character) return [];
  const definitions = [
    { id: 'rage', label: 'Fúria', cost: 'bonus-action', icon: 'flame' },
    { id: 'second-wind', label: 'Retomar o Fôlego', cost: 'bonus-action', icon: 'heart' },
    { id: 'action-surge', label: 'Surto de Ação', cost: 'other', icon: 'sword' },
    { id: 'bardic-inspiration', label: 'Inspiração de Bardo', cost: 'bonus-action', icon: 'star' },
    { id: 'lay-on-hands', label: 'Mãos Consagradas', cost: 'action', icon: 'heart' },
    { id: 'breath-weapon', label: 'Arma de Sopro', cost: 'action', icon: 'flame' },
    { id: 'fey-presence', label: 'Presença Feérica', cost: 'action', icon: 'sparkle' },
  ] as const;
  const base = definitions.flatMap(def => {
    const resource = (def.id === 'breath-weapon' ? character.racialAdjustments.resources : character.classAdjustments.resources).find(r => r.id === def.id);
    if (!resource) return [];
    const usedSurge = (own?.turnEconomy as { actionSurgeUsed?: boolean } | undefined)?.actionSurgeUsed;
    const economy = own?.turnEconomy;
    const costBlocked = def.cost === 'action' ? !!economy && economy.actionsUsed >= economy.actionsGranted : def.cost === 'bonus-action' && !!economy?.bonusActionUsed;
    const disabledReason = !ownTurn ? 'Aguarde seu turno.' : character.hpCurrent <= 0 || character.conditionEffects.incapacitated ? 'O personagem não pode agir.' : costBlocked ? 'Economia necessária já utilizada neste turno.' : !('unlimited' in resource && resource.unlimited) && resource.remaining <= 0 && def.id !== 'rage' ? 'Sem usos; recupera no descanso.' : def.id === 'action-surge' && usedSurge ? 'Surto de Ação já usado neste turno.' : undefined;
    return [{ id: `feature:${def.id}`, kind: 'feature' as const, sourceId: def.id, label: def.label,
      detail: 'unlimited' in resource && resource.unlimited ? 'Usos ilimitados' : `${resource.remaining}/${resource.max} ${def.id === 'lay-on-hands' ? 'pontos' : 'usos'}`, cost: def.cost, icon: def.icon, disabledReason }];
  });
  const has=(id:string)=>character.activeFeatures?.some(feature=>feature.id===id);
  const ataqueConjuracao = has('improved-war-magic') ? 'Magia de Guerra Aprimorada'
    : has('war-magic') ? 'Magia de Guerra' : has('battle-magic') ? 'Magia de Batalha' : '';
  const choices=character.classState.choices??{};
  const dados = character.classAdjustments.resources.find(recurso => recurso.id === 'superiority-dice');
  const extra:[ExecutableResourceId,string,CombatHotbarEntry['cost'],CombatHotbarEntry['icon'],boolean][]=[
    ['arcane-charge','Carga Arcana','other','sparkle',!!has('arcane-charge')],
    ['evasive-footwork','Trabalho de Pés Evasivo','other','shield',own?.evasiveFootworkKnown === true],
    ['commanders-strike','Ataque de Comando','bonus-action','sword',own?.commandKnown === true],
    ['feinting-attack','Ataque de Finta','bonus-action','sword',own?.feintKnown === true],
    ['rally','Reunir','bonus-action','heart',own?.rallyKnown === true],
    ['attack-maneuvers','Manobras de Ataque','other','sword',Boolean(own?.attackManeuvers?.length)],
    ['battle-magic',ataqueConjuracao,'bonus-action','sword',!!ataqueConjuracao],
    ['countercharm','Contra-encanto','action','music',!!has('countercharm')],
    ['reckless-attack','Ataque Descuidado','other','sword',!!has('reckless-attack')],
    ['frenzy','Ataque de Frenesi','bonus-action','sword',!!has('frenzy')],
    ['intimidating-presence','Presença Intimidante','action','eye',!!has('intimidating-presence')],
    ['eagle-dash','Disparada da Águia','bonus-action','wind',!!has('totem-spirit')&&choices['totem-spirit']?.includes('eagle')===true],
    ['wolf-knockdown','Derrubar · Lobo','bonus-action','sword',!!has('totemic-attunement')&&choices['totemic-attunement']?.includes('wolf')===true],
    ['eagle-flight-start','Voo da Águia','other','wind',!!has('totemic-attunement')&&choices['totemic-attunement']?.includes('eagle')===true],
  ];
  const caracteristicas = extra.filter(([, , , ,available]) => available).map(([id,label,cost,icon]) => ({
    id: `feature:${id}`, kind: 'feature' as const, sourceId: id, label, cost, icon,
    detail: id === 'battle-magic' ? 'Ataque após conjuração, conforme o histórico do turno.'
      : id === 'arcane-charge' ? 'Teleporte de até 9 m após Surto de Ação.'
      : id === 'commanders-strike' ? 'Renuncia a um ataque para conceder um ataque de arma a um aliado.'
      : id === 'evasive-footwork' ? 'Gasta um dado de superioridade no próximo trajeto confirmado.'
      : id === 'feinting-attack' ? (dados?.remaining ?? 0) + ' dado(s) de superioridade. Finta um alvo próximo.'
      : id === 'rally' ? `${dados?.remaining ?? 0} dado(s) de superioridade. Concede PV temporários a um aliado.`
      : id === 'attack-maneuvers' ? `${dados?.remaining ?? 0} dado(s) de superioridade. Escolha a manobra para o ataque.`
      : id === 'countercharm' ? 'Arte do Bardo.' : 'Recurso do Bárbaro.',
    disabledReason: !ownTurn ? 'Aguarde seu turno.'
      : character.hpCurrent <= 0 || character.conditionEffects.incapacitated ? 'O personagem não pode agir.'
      : id === 'arcane-charge' && !own?.arcaneChargeAvailable ? 'Aguardando uma oportunidade de Surto de Ação.'
      : (id === 'rally' || id === 'feinting-attack' || id === 'commanders-strike' || id === 'evasive-footwork' || id === 'attack-maneuvers') && !dados?.remaining ? 'Sem dados de superioridade.'
      : (id === 'battle-magic' || id === 'rally' || id === 'feinting-attack' || id === 'commanders-strike') && own?.turnEconomy?.bonusActionUsed ? 'Ação Bônus já utilizada.' : undefined,
  }));
  return [...base,...caracteristicas];
}

/** Despacha somente para os executores existentes; não calcula efeito ou custo. */
export async function executeHotbarResource(id: string, version: number, combatId: string) {
  if (id === 'fey-presence') return { feyPresence: true };
  if (id === 'arcane-charge') return { arcaneCharge: true };
  if (id === 'commanders-strike') return { bonusManeuver: 'command' as const };
  if (id === 'rally' || id === 'feinting-attack') return { bonusManeuver: id === 'rally' ? 'rally' as const : 'feint' as const };
  if (id === 'evasive-footwork') return { evasiveFootwork: true };
  if (id === 'attack-maneuvers') return { attackManeuvers: true };
  if (['rage','reckless-attack','frenzy','intimidating-presence','eagle-dash','wolf-knockdown','eagle-flight-start'].includes(id)) return { barbarian: true };
  if (id === 'countercharm'||id==='battle-magic') return {bardPerformance:true};
  if (id === 'bardic-inspiration') return { bardicInspiration: true };
  if (id === 'lay-on-hands') return { layOnHands: true };
  if (id === 'second-wind') return { character: (await (await import('../featuresApi')).useSecondWind(version)).character };
  if (id === 'action-surge') return { character: (await (await import('../featuresApi')).useActionSurge(version)).character };
  if (id === 'breath-weapon') {
    const options = await (await import('./grid/breathWeaponApi')).fetchBreathOptions(combatId);
    if (!options.canUse) throw new Error('Arma de Sopro indisponível neste turno.');
    return { breath: options };
  }
  throw new Error('Recurso sem executor na Hotbar.');
}

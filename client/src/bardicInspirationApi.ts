import { api } from './api';
import { newId } from './utils';
import type { Character, EffectDto } from './types';
export interface BardicInspirationOptions {
  characterVersion: number; combatId: string | null; combatVersion: number | null;
  sides: number; remaining: number; max: number; canUse: boolean; requiresMaster?:boolean;
  targets: { id: string; name: string; entity?:import('./types').MechanicalEntity;version: number; reason: string | null; requiresConfirmation?:boolean }[];
}
const route=(id?:string)=>'/api/characters/'+(id??'me')+'/features/bardic-inspiration';
export const fetchBardicInspirationOptions = (id?:string) => api<BardicInspirationOptions>(route(id)+'/options');
export function grantBardicInspiration(options: BardicInspirationOptions, target: BardicInspirationOptions['targets'][number],confirmation?:{withinRange:boolean;canHear:boolean},id?:string) {
  return api<{ character: Character; effect: EffectDto; remaining: number }>(route(id)+'/grant', {
    method: 'POST', body: { ...(target.entity?{targetEntity:target.entity}:{targetCharacterId: target.id}), combatId: options.combatId, expectedVersion: options.characterVersion,
      expectedTargetVersion: target.version, expectedCombatVersion: options.combatVersion, operationId: newId(),...(confirmation?{confirmation}:{}) },
  });
}

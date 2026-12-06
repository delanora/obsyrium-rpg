import { api } from "./api";
import { newId } from "./utils";
import type { Character, MechanicalEntity } from "./types";
export interface BardPerformanceOptions {
  ritual?:import('./components/BardRitualPanel').BardRitualOptions;
  combatVersion?:number|null;
  battleMagic?: {
    feature?: 'battle-magic' | 'war-magic' | 'improved-war-magic';
    combatId: string;
    version: number;
    attackerId: string;
    available: boolean;
    attacks: { id: string; name: string }[];
    targets: { id: string; name: string }[];
  } | null;
  pendingRoll?: {
    id: string;
    context: string;
    phase: string;
    label: string;
    total: number;
    natural: number;
    sides: number;
  } | null;
  version: number;
  level: number;
  canPresent: boolean;
  soundBlocked: boolean;
  countercharm: { effectId: string; combatId: string | null } | null;
  ownRest: { id: string; declared: boolean } | null;
  songListeners: {
    sessionId: string;
    characterId: string;
    version: number;
    name: string;
    confirmed: boolean;
    decision?: string;
  }[];
  targets: (MechanicalEntity & { name: string })[];
}
const route = (id?: string) =>
  "/api/characters/" + (id ?? "me") + "/features/bard";
export const fetchBardPerformance = (id?: string) =>
  api<BardPerformanceOptions>(route(id) + "/options");
export const useBardPerformance = (
  version: number,
  action: string,
  extra: Record<string, unknown> = {},
  id?: string,
) =>
  api<{ character: Character; replayed: boolean }>(route(id), {
    method: "POST",
    body: { ...extra, expectedVersion: version, action, operationId: newId() },
  });

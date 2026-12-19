import type { CustomRules } from './rules';
import { DAYTIMES, type Daytime } from './sky';

/** Persisted rule indices. Keep this order stable in settings, recordings and challenges. */
export const ARENAS = ['beach', 'city', 'stadium', 'jungle', 'snow', 'canyon', 'lake', 'moon', 'cove'] as const;
export type Arena = typeof ARENAS[number];
export const arenaOf = (choice: number, seed: number): Arena =>
  choice === ARENAS.length ? ARENAS[(seed >>> 0) % ARENAS.length]! : ARENAS[choice] ?? 'beach';
/** Shared with ticket settlement. Inactive custom settings never select a standard match's arena. */
export const matchArena = (custom: Pick<CustomRules, 'on' | 'arena'>, seed: number): Arena =>
  arenaOf(custom.on ? custom.arena : ARENAS.length, seed);
export const fixedDaytime = (choice: number): Daytime | undefined => DAYTIMES[choice - 1];

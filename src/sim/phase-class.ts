import type { Phase } from './types';

/** Every phase. The table test fails when a new phase has no class. */
export const PHASES: readonly Phase[] = ['menu', 'countdown', 'serve', 'play', 'point', 'setend', 'over', 'paused', 'tourney'];

/** Predicates take `string`: hosts and input hooks carry the phase untyped. */
const RUNNING: ReadonlySet<string> = new Set<string>(['countdown', 'serve', 'play', 'point', 'setend']);

/** The menu rests: no match, no bracket. Single phase. */
export const isIdleMenu = (p: string): boolean => p === 'menu';
/** The tournament bracket shows. Single phase. */
export const isBracket = (p: string): boolean => p === 'tourney';
/** A rally cycle runs: countdown through set end. Input, drawing and pausing act only here. */
export const isMatchRunning = (p: string): boolean => RUNNING.has(p);
/** The pause overlay holds the match. */
export const isMatchPaused = (p: string): boolean => p === 'paused';
/** A match runs or waits in pause. `over` is excluded on purpose: the result screen keeps the settings cog and no quest or reroll is pending. */
export const isMatchLive = (p: string): boolean => RUNNING.has(p) || p === 'paused';
/** A match exists in any form: live, or finished with its result screen. Neither menu nor bracket. */
export const isMatchPresent = (p: string): boolean => isMatchLive(p) || p === 'over';
/** Offline pause may start here. `over` is included on purpose: the result screen pauses too. Online pause allows `isMatchRunning` only. */
export const isPausableOffline = (p: string): boolean => RUNNING.has(p) || p === 'over';

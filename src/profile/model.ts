import { COLORS } from '../data/colors';
import type { ColorName } from '../data/colors';
import type { Rng } from '../sim/rng';
import type { Profile, ProfileStats } from '../config/types';
import type { ProfileLook } from '@wobble/shared/protocol';

export type { Profile, ProfileStats };

/** The equipped look of `p` as the board entry publishes it and the profile card draws it (#2325): skin, its parts, colour, ball. */
export const profileLook = (p: Profile): ProfileLook => ({ skin: p.skin.id, parts: [...p.skin.parts], color: p.color, ball: p.ball });

export function newProfileStats(): ProfileStats {
  return { games: 0, wins: 0, losses: 0, points: 0, pointsAgainst: 0, touches: 0, smashes: 0, faults: 0, longestRally: 0, botWins: [0, 0, 0], tournaments: 0, tournamentWins: 0, seconds: 0, botWatchSeconds: 0, bestStreak: 0, streak: 0, shutouts: 0, comebacks: 0, turboWins: 0, bo3Wins: 0, cleanWins: 0, maxSmashGame: 0, secret: {}, gold: 0, xp: 0 };
}

/** The stats of profile `id` in `all`; a profile without a stored entry starts from defaults, kept in `all`. */
export function statsIn(all: Record<string, ProfileStats>, id: string): ProfileStats { return all[id] || (all[id] = newProfileStats()); }

/** 8 chars base36, one rng draw (same as legacy Math.random().toString(36).slice(2, 10)). */
export function newId(rng: Rng): string { return rng.next().toString(36).slice(2, 10); }

/** Random color from `pool` (default: all) not in `exclude`; one rng draw. */
export function freeColor(exclude: readonly string[], rng: Rng, pool: readonly ColorName[] = Object.keys(COLORS) as ColorName[]): ColorName {
  const keys = pool.filter(k => !exclude.includes(k));
  return keys[Math.floor(rng.next() * keys.length)] || 'Orange';
}

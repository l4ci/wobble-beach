import type { PlayTile } from '../config/play-tiles';
import type { PlayHistoryMode, Settings } from '../config/types';
import { visibleFeatures } from './features';

type History = Pick<Settings, 'playCounts' | 'lastPlayedMode' | 'lastPlayTile'>;
export type AgainMode = Exclude<PlayHistoryMode, 'event'>;

/** The modes that two people play on one device: a phone without a second input device locks them (#79, #3164). */
export const needsTwoPeople = (mode: string): boolean => mode === '2p' || mode === 'tournament';

/**
 * The mode the home screen's Again button repeats (#3080): the last played one, or null when there is none, when it was the weekly event
 * (it has its own button) or when it cannot be played here (`career: false`: Purist or no career port; `twoPlayers: false`: a phone
 * without a second input device).
 */
export function againMode({ lastPlayedMode: mode }: Pick<History, 'lastPlayedMode'>, { career = true, twoPlayers = true } = {}): AgainMode | null {
  return !mode || mode === 'event' || (mode === 'career' && !career) || (!twoPlayers && needsTwoPeople(mode)) ? null : mode;
}

/**
 * The tile the PLAY panel opens on (#3084): the one of the last start. A save from before it knows the mode only, and Online then reads as
 * Quick match. The weekly event has no tile and leaves the one before it; null without any match.
 */
export function lastPlayTile({ lastPlayTile: tile, lastPlayedMode: mode }: Pick<History, 'lastPlayedMode' | 'lastPlayTile'>): PlayTile | null {
  return tile ?? (mode === 'online' ? 'quick' : mode === 'event' ? null : mode);
}

/** A new player's first match (#2160): `due` after onboarding in this page session, `playing` from its start, null otherwise. */
export type FirstMatch = 'due' | 'playing' | null;

/**
 * A new player's first match (#2160): onboarding created the profile in this page session, no match started since, and
 * the career is shown (not Purist). PLAY then starts the first career opponent, an Easy one-set bot, and the fullscreen
 * offer waits until that match started.
 */
export function firstMatchDue(s: Pick<Settings, 'purist'> & { readonly firstMatch: FirstMatch; readonly profile: object | null }): boolean {
  return s.firstMatch === 'due' && !!s.profile && visibleFeatures(s).career;
}

/** Called once per actual match start (`mode` null: a match outside the history that has a tile, the Bonus Run or a playtest); saturating avoids an invalid counter after a very long device lifetime. */
export function recordPlay(history: History, mode: PlayHistoryMode | null, tile: PlayTile | null): void {
  if (tile) history.lastPlayTile = tile;
  if (!mode) return;
  history.playCounts[mode] = Math.min(Number.MAX_SAFE_INTEGER, history.playCounts[mode] + 1);
  // Again starts a mode at once; two against two needs its line-up first, so the button keeps the mode before it (#3327).
  if (!tile?.startsWith('2v2')) history.lastPlayedMode = mode;
}

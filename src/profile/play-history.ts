import { PLAY_HISTORY_MODES, type PlayHistoryMode, type Settings } from '../config/types';
import { visibleFeatures } from './features';

type History = Pick<Settings, 'playCounts' | 'lastPlayedMode'>;
type OrdinaryMode = Exclude<PlayHistoryMode, 'event'>;

/**
 * Last played, the current event, most played. Keep the buttons distinct and fill gaps from played modes first.
 * `career: false` (Purist, no career port) skips Career like the event: its screen does not open there.
 */
export function quickPlayModes({ playCounts, lastPlayedMode }: Partial<History>, { career = true } = {}): readonly [OrdinaryMode, 'event', OrdinaryMode] {
  const offered = (mode: PlayHistoryMode | null | undefined): mode is OrdinaryMode => !!mode && mode !== 'event' && (career || mode !== 'career');
  const played = PLAY_HISTORY_MODES.filter(mode => (playCounts?.[mode] ?? 0) > 0)
    .sort((a, b) => playCounts![b] - playCounts![a]);
  // Reserve both real choices before filling a duplicate: an event in the last slot must not displace the most-played slot.
  const last = offered(lastPlayedMode) ? lastPlayedMode : undefined;
  const mostPlayed = played.find(mode => mode === 'event' || offered(mode));
  const most = offered(mostPlayed) && mostPlayed !== last ? mostPlayed : undefined;
  const used = new Set<PlayHistoryMode>(['event']);
  if (last) used.add(last);
  if (most) used.add(most);
  const candidates = [...played, 'bot', 'online'] as const;
  const next = (): OrdinaryMode => {
    const mode = candidates.find((mode): mode is OrdinaryMode => offered(mode) && !used.has(mode))!;
    used.add(mode);
    return mode;
  };
  return [last ?? next(), 'event', most ?? next()];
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

/** Called once per actual match start; saturating avoids an invalid counter after a very long device lifetime. */
export function recordPlay(history: History, mode: PlayHistoryMode): void {
  history.playCounts[mode] = Math.min(Number.MAX_SAFE_INTEGER, history.playCounts[mode] + 1);
  history.lastPlayedMode = mode;
}

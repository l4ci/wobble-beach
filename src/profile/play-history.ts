import { PLAY_HISTORY_MODES, type PlayHistoryMode, type Settings } from '../config/types';

type History = Pick<Settings, 'playCounts' | 'lastPlayedMode'>;
type OrdinaryMode = Exclude<PlayHistoryMode, 'event'>;

/** Last played, the current event, most played. Keep the buttons distinct and fill gaps from played modes first. */
export function quickPlayModes({ playCounts, lastPlayedMode }: Partial<History>): readonly [OrdinaryMode, 'event', OrdinaryMode] {
  const played = PLAY_HISTORY_MODES.filter(mode => (playCounts?.[mode] ?? 0) > 0)
    .sort((a, b) => playCounts![b] - playCounts![a]);
  // Reserve both real choices before filling a duplicate: an event in the last slot must not displace the most-played slot.
  const last = lastPlayedMode && lastPlayedMode !== 'event' ? lastPlayedMode : undefined;
  const mostPlayed = played[0];
  const most = mostPlayed && mostPlayed !== 'event' && mostPlayed !== last ? mostPlayed : undefined;
  const used = new Set<PlayHistoryMode>(['event']);
  if (last) used.add(last);
  if (most) used.add(most);
  const candidates = [...played, 'bot', 'online'] as const;
  const next = (): OrdinaryMode => {
    const mode = candidates.find((mode): mode is OrdinaryMode => mode !== 'event' && !used.has(mode))!;
    used.add(mode);
    return mode;
  };
  return [last ?? next(), 'event', most ?? next()];
}

/** Called once per actual match start; saturating avoids an invalid counter after a very long device lifetime. */
export function recordPlay(history: History, mode: PlayHistoryMode): void {
  history.playCounts[mode] = Math.min(Number.MAX_SAFE_INTEGER, history.playCounts[mode] + 1);
  history.lastPlayedMode = mode;
}

import { PLAY_HISTORY_MODES, type PlayHistoryMode, type Settings } from '../config/types';

type History = Pick<Settings, 'playCounts' | 'lastPlayedMode'>;
type OrdinaryMode = Exclude<PlayHistoryMode, 'event'>;

/** Last played, the current event, most played. Keep the buttons distinct and fill gaps from played modes first. */
export function quickPlayModes({ playCounts, lastPlayedMode }: Partial<History>): readonly [OrdinaryMode, 'event', OrdinaryMode] {
  const played = PLAY_HISTORY_MODES.filter(mode => (playCounts?.[mode] ?? 0) > 0)
    .sort((a, b) => playCounts![b] - playCounts![a]);
  const candidates = [lastPlayedMode, ...played, 'bot', 'online'] as const;
  const modes: OrdinaryMode[] = [];
  for (const mode of candidates) {
    if (mode && mode !== 'event' && !modes.includes(mode)) modes.push(mode);
    if (modes.length === 2) break;
  }
  return [modes[0], 'event', modes[1]];
}

/** Called once per actual match start; saturating avoids an invalid counter after a very long device lifetime. */
export function recordPlay(history: History, mode: PlayHistoryMode): void {
  history.playCounts[mode] = Math.min(Number.MAX_SAFE_INTEGER, history.playCounts[mode] + 1);
  history.lastPlayedMode = mode;
}

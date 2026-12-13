/**
 * Chrome contract: case id -> named states for the pause screen, tournament overlay, in-match chrome (tilt HUD,
 * game over, menu button, touch controls, control hint), modal/boot chrome, online AFK views and the canvas
 * backdrops (daytimes, seasons, faces) and live HUD announcements. t5-contract.test.ts additionally requires
 * every owner file below to be scanned and to have no open static gap.
 * Cases whose first state is the mount state can be opened with &verify=off for pristine interaction.
 */
export const DAYTIME_IDS = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'] as const;
export const SEASON_IDS = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'] as const;
export const FACE_KINDS = ['neutral', 'jump', 'smash', 'lost', 'cheer'] as const;

export const REQUIRED_CHROME_CASES: Readonly<Record<string, readonly string[]>> = {
  'pause-overview': ['bot', '2p', 'bots', 'online', 'untrusted-color', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets'],
  'pause-online': ['online-leave'],
  'pause-actions': ['give-up', 'leave', 'end-game', 'resume', 'close', 'settings', 'stats'],
  'board-hosts': ['narrow', 'default', 'wide', 'title-text'],
  'tournament-running': ['title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'abort', 'start'],
  'tournament-conflict': ['input-conflict', 'start-disabled'],
  'tournament-finished': ['finished', 'podium', 'stats-box', 'again', 'to-menu'],
  'tournament-double': ['losers-bracket', 'grand-final'],
  'tilt-hud': ['hidden', 'permission-visible', 'granted-hidden'],
  'game-over-buttons': ['bot', '2p', 'tournament', 'keyboard-open', 'pointer-open', 'loser-wins', 'one-set', 'hidden-bots', 'hidden-online', 'hidden-running'],
  'game-over-awards': ['one-award', 'two-awards', 'streak', 'level-up', 'level-gold', 'milestone', 'progression-off', 'no-awards'],
  'menu-button': ['menu', 'in-match', 'close', 'hidden'],
  'touch-sticks': ['sticks', 'jump-button'],
  'control-hint': ['keyboard', 'gamepad', 'tilt', 'stick-jump', 'fixed-layout', 'off'],
  'navigation-leave': ['closed', 'open', 'stay', 'leave'],
  'menu-brand': ['home', 'behind-card', 'hidden'],
  'boot-error': ['alert'],
  'level-ring': ['empty', 'partial', 'large'],
  'online-afk-warning': ['self', 'other', 'both', 'paused-owned', 'hidden'],
  'online-end-afk': ['scored-win', 'scored-loss', 'unscored-untouched', 'unscored-simultaneous'],
  'canvas-hud-live': ['zoom-announcement', 'set-announcement', 'message', 'reason', 'streak-line', 'score-pulse', 'ball-above', 'ball-above-rotated', 'ball-above-score', 'ball-safe-area', 'ball-in-view', 'ball-left-edge', 'ball-right-edge'],
  'canvas-daytimes': [...DAYTIME_IDS],
  'canvas-seasons': [...SEASON_IDS],
  'canvas-faces': [...FACE_KINDS],
};
/** Files whose scanned candidates must be fully mapped by the chrome cases. */
export const CHROME_OWNERS = [
  'index.html', 'src/ui/screens/pause.ts', 'src/ui/screens/tournament-overlay.ts', 'src/ui/screens/tilt-hud.ts',
  'src/ui/screens/game-over.ts', 'src/ui/components/navigation-leave.ts', 'src/config/sky.ts', 'src/storage/replay-codec.ts',
] as const;

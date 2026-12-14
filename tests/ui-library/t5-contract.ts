/**
 * Chrome contract: the canvas backdrop registries (daytimes, seasons, faces) whose every member must be a state of
 * its canvas case, and the chrome owner files t5-contract.test.ts requires to be scanned with no open static gap.
 * declared-states.spec.ts verifies every declared state from the case declarations.
 */
export const DAYTIME_IDS = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'] as const;
export const SEASON_IDS = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'] as const;
export const FACE_KINDS = ['neutral', 'jump', 'smash', 'lost', 'cheer'] as const;

/** Files whose scanned candidates must be fully mapped by the chrome cases. */
export const CHROME_OWNERS = [
  'index.html', 'src/ui/screens/pause.ts', 'src/ui/screens/tournament-overlay.ts', 'src/ui/screens/tilt-hud.ts',
  'src/ui/screens/game-over.ts', 'src/ui/components/navigation-leave.ts', 'src/config/sky.ts', 'src/storage/replay-codec.ts',
] as const;

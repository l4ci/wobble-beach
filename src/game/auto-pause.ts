import type { GameMode } from '../config/rules';

/** Phasen, in denen ein laufendes Spiel steckt (gleiche Liste wie die Pause-Geste). */
const LIVE_PHASES: readonly string[] = ['countdown', 'serve', 'play', 'point', 'setend'];
/** Modi ohne Auto-Pause: Demo ohne Spieler. Ein Online-Modus kommt hier dazu (Gegner wartet nicht). */
const NO_AUTO_PAUSE: readonly GameMode[] = ['bots'];

/** Entscheidet, ob ein Fokus-/Sichtbarkeitsverlust das laufende Spiel pausiert. Browserfrei. */
export function shouldAutoPause(mode: GameMode, phase: string): boolean {
  return LIVE_PHASES.includes(phase) && !NO_AUTO_PAUSE.includes(mode);
}

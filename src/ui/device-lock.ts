/** Browser-Fakten, die über die Sperre des Zwei-Spieler-Modus entscheiden (gesammelt in `deviceEnv()`, ui/context.ts). */
export interface TwoPlayerEnv {
  /** Nur grobe Zeiger: weder `any-pointer:fine` noch `any-hover:hover`. */
  coarseOnly: boolean;
  /** Kürzere Viewport-Seite in CSS-px. */
  shortSide: number;
  /** Anzahl verbundener Gamepads. */
  gamepads: number;
}

/** Unterhalb dieser kurzen Seite (CSS-px) gilt ein Gerät mit grobem Zeiger als Smartphone. */
export const PHONE_SHORT_SIDE = 600;
export const TWO_PLAYER_HINT = '2 Spieler braucht ein Tablet, eine Tastatur oder einen Controller';

/** Der geteilte Zwei-Stick-Bildschirm ist auf Smartphones ohne zweites Eingabegerät unspielbar (#79). */
export function twoPlayerLock(env: TwoPlayerEnv): { locked: boolean; reason: string | null } {
  const locked = env.coarseOnly && env.shortSide < PHONE_SHORT_SIDE && env.gamepads === 0;
  return { locked, reason: locked ? TWO_PLAYER_HINT : null };
}

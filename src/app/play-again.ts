import type { AgainMode } from '../profile/play-history';

/** What repeating the last mode needs; wiring passes the real screens and services. */
export interface PlayAgainDeps {
  /** The mode the button names (`againMode`), read again at the tap; a mode this device cannot play is still named here, `start` refuses it. */
  mode(): AgainMode | null;
  /** Why no match can start now (a match in progress, #2407); null when one can. */
  closed(): string | null;
  notice(text: string): void;
  /** Starts the next career opponent, or opens the career screen when there is none. */
  career(): void;
  online: {
    /** False while offline, without the server or during a search. */
    free(): boolean;
    /** Starts the quick search and shows it. */
    quick(): void;
    /** Shows the Online card, which names the problem and has Retry. */
    card(): void;
  };
  /**
   * Chooses the mode as its tile does and starts with the saved settings; its setup opens when it is a tournament or the controls conflict.
   * False when the device cannot play it: the tile's reason is shown.
   */
  start(mode: Exclude<AgainMode, 'career' | 'online'>): boolean;
}

/** The Again button of the home screen (#3080): repeats the last played mode in one tap. True when something was started or opened. */
export function playAgain(d: PlayAgainDeps): boolean {
  const mode = d.mode(), closed = d.closed();
  if (!mode) return false;
  if (closed) { d.notice(closed); return false; }
  if (mode === 'career') d.career();
  else if (mode !== 'online') return d.start(mode);
  else if (d.online.free()) d.online.quick();
  else d.online.card();
  return true;
}

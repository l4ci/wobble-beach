/** A reading counts once it stood for this many frames after the first: the system reports sizes in between while it brings the app back. */
const HOLD_FRAMES = 3;
/** The watch never ends earlier: an old size can stand still at first and be corrected late. */
const WATCH_MS = 1000;

export interface ReturnWatchPorts {
  /** What the window reports now, as one comparable text, and the reading the page is laid out for. */
  now(): string; laidOut(): string;
  /** The page is scrolled or shifted although nothing asks for it. */
  moved(): boolean; moveBack(): void;
  /** Lay the page out again. */
  changed(): void;
}

/**
 * After a return to the app the size can change without any event (#3314), so the page reads it each frame for about a second and
 * then stops. It reports only a reading that stands and differs; a moved page is moved back once per return, before it counts.
 * `start` on a running watch starts it afresh.
 */
export function createReturnWatch(p: ReturnWatchPorts): { start(): void; stop(): void } {
  let pending: number | null = null, end: number | null = null;
  let last = '', held = 0, movedBack = false;
  function frame(time: number): void {
    end ??= time + WATCH_MS;
    const over = time >= end, reading = p.now();
    held = reading === last ? held + 1 : 0;
    last = reading;
    if (held >= HOLD_FRAMES || over) {
      if (!movedBack && p.moved()) { movedBack = true; held = 0; p.moveBack(); if (over) p.changed(); }
      else if (reading !== p.laidOut()) p.changed();
    }
    pending = over ? null : requestAnimationFrame(frame);
  }
  return {
    start() {
      end = null; last = ''; held = 0; movedBack = false;
      pending ??= requestAnimationFrame(frame);
    },
    stop() { if (pending !== null) cancelAnimationFrame(pending); pending = null; },
  };
}

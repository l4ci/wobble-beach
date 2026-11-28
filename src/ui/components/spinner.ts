import { tList } from '../../i18n';
import { BALL_PANELS, BALL_TOP } from './logo';

/** How long one status line stays up (the boot screen in index.html uses the same value). */
export const SPINNER_INTERVAL_MS = 2800;

/** Index of the next status line: never `last` (when there is a choice), otherwise uniform over the rest. `last` is -1 before the first line. */
export function nextMessageIndex(count: number, last: number, rand: () => number): number {
  if (count <= 1) return 0;
  if (last < 0) return Math.min(count - 1, Math.floor(rand() * count));
  const i = Math.min(count - 2, Math.floor(rand() * (count - 1)));
  return i >= last ? i + 1 : i;
}

let uid = 0;

/**
 * The main ball as spinner, with the status line under it. The ball is decoration (`aria-hidden`);
 * the line is the polite live region. Ids are per instance so several balls may coexist.
 */
function spinnerHtml(): string {
  const n = ++uid, clip = `wb-spin-clip-${n}`, shine = `wb-spin-shine-${n}`;
  const panels = BALL_PANELS.replaceAll('wb-logo-clip', clip);
  const top = BALL_TOP.replaceAll('wb-logo-shine', shine);
  return `<div class="ws"><span class="ws-ball" aria-hidden="true"><span class="spin"><svg viewBox="0 0 100 100" focusable="false"><defs><clipPath id="${clip}"><circle cx="50" cy="50" r="44"/></clipPath></defs>${panels}</svg></span><svg class="top" viewBox="0 0 100 100" focusable="false"><defs><radialGradient id="${shine}" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>${top}</svg></span><div class="ws-msg" role="status" aria-live="polite"></div></div>`;
}

export interface SpinnerHandle {
  /** Starts the rotation (showing a line right away); a second call is a no-op. */
  start(): void;
  /** Stops the rotation; the last line stays. */
  stop(): void;
}

/**
 * Fills `host` with a spinner and returns its controls. Lines come from `loading.messages` in the active language.
 * `live` (optional) is asked on every tick: once it answers false (its screen was hidden or left), the timer stops; `start()` resumes it.
 */
export function mountSpinner(host: HTMLElement, rand: () => number = Math.random, live?: () => boolean): SpinnerHandle {
  host.innerHTML = spinnerHtml();
  const msg = host.querySelector<HTMLElement>('.ws-msg')!;
  let timer: ReturnType<typeof setInterval> | undefined, last = -1;
  function stop(): void { if (timer !== undefined) { clearInterval(timer); timer = undefined; } }
  function next(): void {
    if (live && !live()) { stop(); return; }
    const pool = tList('loading.messages');
    if (!pool.length) return;
    last = nextMessageIndex(pool.length, last, rand);
    const line = document.createElement('span');
    line.textContent = pool[last];
    msg.replaceChildren(line);
  }
  return {
    start() { if (timer !== undefined) return; timer = setInterval(next, SPINNER_INTERVAL_MS); next(); },
    stop,
  };
}

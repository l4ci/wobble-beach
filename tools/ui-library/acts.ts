/** Native interactions shared by state acts. They dispatch real DOM events on the production elements. */
export const click = (selector: string): void => { (document.querySelector(selector) as HTMLElement).click(); };
/**
 * Selects a wardrobe tab by its two levels (#2608): level 1 is New, Seasons, Sets, Ball and Wobble, the second row holds the Wobble
 * categories and, with two seasons running, the seasons. A tab on the second row needs its level-1 entry first.
 */
export function pickTab(tab: string): void {
  if (document.querySelector(`#inv-cats [data-chip="${tab}"]`)) { click(`#inv-cats [data-chip="${tab}"]`); return; }   // upright: one row (#2934)
  const group = ['featured', 'seasons', 'sets', 'ball', 'wobble'].includes(tab) ? tab : tab.startsWith('seasonal:') ? 'seasons' : 'wobble';
  const second = `#inv-subcats:not([hidden]) [data-chip="${tab}"]`;
  if (!document.querySelector(second)) click(`#inv-cats [data-chip="${group}"]`);
  if (document.querySelector(second)) click(second);
}
export const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** Runs setupConfirm's five second countdown 50x faster for the duration of one click, then restores the real timer. */
export async function fastConfirm(armSelector: string): Promise<void> {
  const real = window.setInterval.bind(window);
  window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => real(handler, (ms ?? 0) / 50, ...args)) as typeof window.setInterval;
  try { click(armSelector); await wait(400); } finally { window.setInterval = real as typeof window.setInterval; }
}

/** Waits (polling) until the selector matches, so a queued production timer can run before the state is read. */
export async function until(selector: string, timeout = 5000): Promise<void> {
  for (const start = Date.now(); !document.querySelector(selector) && Date.now() - start < timeout;) await wait(50);
}

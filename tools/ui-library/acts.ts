/** Native interactions shared by state acts. They dispatch real DOM events on the production elements. */
export const click = (selector: string): void => { (document.querySelector(selector) as HTMLElement).click(); };
export const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** Runs setupConfirm's five second countdown 50x faster for the duration of one click, then restores the real timer. */
export async function fastConfirm(armSelector: string): Promise<void> {
  const real = window.setInterval.bind(window);
  window.setInterval = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => real(handler, (ms ?? 0) / 50, ...args)) as typeof window.setInterval;
  try { click(armSelector); await wait(400); } finally { window.setInterval = real as typeof window.setInterval; }
}

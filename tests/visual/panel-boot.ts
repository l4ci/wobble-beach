import { expect, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { PANEL_CLOSE_FALLBACK_MS } from '../../src/ui/panel-close';

// Boot helpers of the panel specs (panel-transition, panel-exits) and the admin session mock shared with admin.spec.ts.

/** The answer of `/api/account` for a signed-in account. */
export const accountJson = (isAdmin: boolean) => ({ accountId: 'server-account', isAdmin, email: 'p@example.com', csrfToken: 'csrf' });

/** The real game with a stored profile, animations on. */
export async function boot(page: Page, preset: Record<string, string> = PRESETS.player) {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(p => { for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v); }, preset);
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

/** The admin card needs the cloud build and an admin session; its statistics fail on purpose, the card itself still opens. */
export async function bootAdmin(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(p => { for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v); }, PRESETS.player);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/account') return route.fulfill({ json: accountJson(true) });
    if (path.startsWith('/api/admin/')) return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/dist-cloud/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await finishAnimations(page);
}

export const settle = async (page: Page, id: string) => {
  await expect(page.locator(`#${id}`)).toHaveJSProperty('hidden', false);
  await finishAnimations(page);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));   // a frame passes between opening and closing, as for a player
  // A card that loads (admin statistics) changes height until its content has arrived: read the box once two reads agree.
  let previous = -1;
  await expect.poll(async () => { const now = await page.evaluate(() => document.getElementById('cardwrap')!.offsetHeight); const same = now === previous; previous = now; return same; }, { message: `${id} keeps changing height` }).toBe(true);
};

/**
 * Keeps the close fallback timer from running: its callbacks are held back, so a spec that pauses a close at a fixed time owes nothing to the real
 * clock. `fireFallback` runs them on purpose.
 */
export const holdFallback = (page: Page) => page.evaluate(ms => {
  const w = window as unknown as { __fallbacks: (() => void)[] };
  w.__fallbacks = [];
  const real = window.setTimeout.bind(window);
  window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (delay === ms && typeof handler === 'function') { w.__fallbacks.push(handler as () => void); return 0; }
    return real(handler, delay, ...args);
  }) as typeof window.setTimeout;
}, PANEL_CLOSE_FALLBACK_MS);
export const fireFallback = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __fallbacks: (() => void)[] };
  const held = w.__fallbacks.splice(0);
  for (const handler of held) handler();
  return held.length;
});

/**
 * Lets a spec decide when the resize observers deliver: `holdResizeObservers` (before boot) wraps them, and they deliver at once until the spec
 * sets `__roHeld`. `releaseResizeObservers` delivers what was kept back and delivers at once again. Kept callbacks still run on release after a `disconnect`.
 */
export const holdResizeObservers = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __roHeld: boolean; __roKept: (() => void)[] };
  w.__roHeld = false;
  w.__roKept = [];
  const Real = window.ResizeObserver;
  window.ResizeObserver = class extends Real {
    constructor(callback: ResizeObserverCallback) {
      super((entries, observer) => { if (w.__roHeld) w.__roKept.push(() => callback(entries, observer)); else callback(entries, observer); });
    }
  };
});
export const releaseResizeObservers = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __roHeld: boolean; __roKept: (() => void)[] };
  w.__roHeld = false;
  for (const deliver of w.__roKept.splice(0)) deliver();
});

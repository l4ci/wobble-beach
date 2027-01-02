/**
 * The day browser tests run on unless a spec names one (#3285): Thursday 19 November 2026, noon UTC. Autumn brings no
 * scenery, 2026 has no theme week, no holiday window is open, and a Thursday has no weekend bonus. It lies in the past, so
 * a time that Node computes from the real clock (a session's expiry) is never over for the page.
 */
import type { BrowserContext, Page } from '@playwright/test';

export const TEST_DAY = Date.parse('2026-11-19T12:00:00Z');

/** Runs in every document before its scripts: `Date` is `offset` ms away from the machine's and goes on; timers stay real. */
export function shiftDate(offset: number): void {
  if (Reflect.get(globalThis, '__wbShiftedDate')) return;   // the first offset of a context holds
  Reflect.set(globalThis, '__wbShiftedDate', true);
  const Real = Date, realNow = Real.now.bind(Real), now = (): number => realNow() + offset;
  Real.now = now;   // a plain property, so a fixture that replaces `Date.now` for a while gets this one back
  globalThis.Date = new Proxy(Real, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget) as object,
    apply: () => new Real(now()).toString(),
  });
}

const started = new WeakSet<BrowserContext>();

/** Starts every page and frame of `context` at the moment `offset` points to. A spec's own `page.clock` calls win. */
export async function startAt(context: BrowserContext, offset: number): Promise<void> {
  if (started.has(context)) return;
  started.add(context);
  // `clock.install()` without a time would take the machine's date.
  const install = context.clock.install.bind(context.clock);
  context.clock.install = options => install({ time: Date.now() + offset, ...options });
  await context.addInitScript(shiftDate, offset);
}

/** Stops the page's clock a moment ahead of its own time, for `runFor` and `fastForward`. */
export async function pauseClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
}

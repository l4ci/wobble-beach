/**
 * The `test` of the visual, UI library and accounts suites (#3162; ESLint refuses Playwright's own there). Every unhandled
 * error and unhandled rejection of every page, in every context the test opens, fails the test, with or without an assertion
 * on the page. A test that provokes an error names its exact text first: `pageErrors.allow('...')`, with the reason.
 * Every page starts on `TEST_DAY` (#3285), not on the machine's date.
 */
import { expect, test as base, type BrowserContext, type WebError } from '@playwright/test';
import { isGameError } from './page-errors';
import { startAt, TEST_DAY } from './test-day';

export * from '@playwright/test';

export interface PageErrors {
  /** Accepts each error with exactly this message in this test. */
  allow(message: string): void;
  /** The message of each error so far, allowed ones included. */
  seen(): string[];
}

export const test = base.extend<{ pageErrors: PageErrors; testDay: number | null; startOnTestDay: void }>({
  /** Set to null, the machine's date stays; a spec that does so names the reason (tests/unit/support/test-day.test.ts). */
  testDay: [TEST_DAY, { option: true }],
  startOnTestDay: [async ({ browser, testDay }, use) => {
    if (testDay === null) return use();
    // One offset for the whole test: a second tab and a reload see the same time.
    const offset = testDay - Date.now();
    const start = (context: BrowserContext): void => { void startAt(context, offset).catch(() => {}); };   // closed at once: nothing to start
    await Promise.all(browser.contexts().map(context => startAt(context, offset)));
    browser.on('context', start);
    await use();
    browser.off('context', start);
  }, { auto: true }],
  pageErrors: [async ({ browser }, use) => {
    const errors: Error[] = [], allowed = new Set<string>();
    const listener = (event: WebError): void => { if (isGameError(event.error())) errors.push(event.error()); };
    const watched: BrowserContext[] = [];
    const watch = (context: BrowserContext): void => { watched.push(context); context.on('weberror', listener); };
    browser.contexts().forEach(watch);   // opened before the test, in a `beforeAll`
    browser.on('context', watch);
    await use({ allow: message => { allowed.add(message); }, seen: () => errors.map(e => e.message) });
    browser.off('context', watch);
    for (const context of watched) context.off('weberror', listener);
    expect(errors.filter(e => !allowed.has(e.message)).map(e => e.stack || e.message), 'unhandled errors of the page').toEqual([]);
  }, { auto: true }],
});

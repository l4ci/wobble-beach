/**
 * The `test` of the visual, UI library and accounts suites (#3162; ESLint refuses Playwright's own there). Every unhandled
 * error and unhandled rejection of every page, in every context the test opens, fails the test, with or without an assertion
 * on the page. A test that provokes an error names its exact text first: `pageErrors.allow('...')`, with the reason.
 */
import { expect, test as base, type BrowserContext, type WebError } from '@playwright/test';
import { isGameError } from './page-errors';

export * from '@playwright/test';

export interface PageErrors {
  /** Accepts each error with exactly this message in this test. */
  allow(message: string): void;
  /** The message of each error so far, allowed ones included. */
  seen(): string[];
}

export const test = base.extend<{ pageErrors: PageErrors }>({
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

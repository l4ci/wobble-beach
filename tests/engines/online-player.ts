import { expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { collectErrors } from '../support/page-errors';
import { isGuestAccountReply, stubApi } from '../support/cloud-api';
import { onboardToHome } from '../support/onboarding';
import { signalingUrl } from './signaling';

// One player of the built app, in its own browser context, on the fresh test-scoped signaling server.
export type Build = 'dist' | 'dist-cloud';
export const appUrl = (build: Build = 'dist') => `/${build}/index.html?wbdebug=1&wbsignal=${encodeURIComponent(signalingUrl())}`;

export interface Side { page: Page; errors: string[] }

/** Contexts `openPage` made; close them before the test-scoped signaling server shuts down (`test.afterEach`). */
const opened: BrowserContext[] = [];
export async function closeOpenedPages(): Promise<void> {
  await Promise.all(opened.splice(0).map(c => c.close()));
}

/** A fresh German browser context with one page that collects errors; nothing loaded yet. */
export async function openPage(browser: Browser, options: BrowserContextOptions = {}, build: Build = 'dist'): Promise<Side> {
  const context = await browser.newContext({ locale: 'de-DE', ...options });
  opened.push(context);
  const page = await context.newPage();   // the texts in the specs are German: a context made by hand gets none of the project's `use` options (locale, viewport), but the trace option of the spec covers it
  // The guest identity query intentionally returns 401; every other console error counts.
  const errors = collectErrors(page, build === 'dist-cloud' ? isGuestAccountReply : undefined);
  // Keep the real Account screen enabled while these peers remain local guests.
  if (build === 'dist-cloud') await stubApi(page, { rest: 200 });
  return { page, errors };
}

/** A fresh browser context on the app with a new profile: onboarding, the `nth` colour, back at the main menu. */
export async function openApp(browser: Browser, name: string, nth = 0, options: BrowserContextOptions = {}, build: Build = 'dist', beforeLoad?: (page: Page) => Promise<void>): Promise<Side> {
  const side = await openPage(browser, options, build);
  const { page } = side;
  await beforeLoad?.(page);
  await page.goto(appUrl(build));
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await onboardToHome(page, name, nth);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]').length)).toBeGreaterThan(0);
  return side;
}

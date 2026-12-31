import type { Page } from '@playwright/test';
import { expect, test } from '../support/test';

// #3162: the shared fixture sees the errors of every page a test opens, with no listener in the test.

/** Raises an error nothing handles, from a task of the page's own. */
const crash = (page: Page, text: string) => page.evaluate(t => { setTimeout(() => { throw new Error(t); }); }, text);
const reject = (page: Page, text: string) => page.evaluate(t => { void Promise.reject(new Error(t)); }, text);

test('@desktop an error and a rejection of any page, context and popup are seen', async ({ browser, page, pageErrors }) => {
  const texts = ['fixture page', 'fixture rejection', 'second page', 'own context', 'popup'];
  texts.forEach(text => pageErrors.allow(text));   // provoked here on purpose
  await crash(page, texts[0]!);
  await reject(page, texts[1]!);
  await crash(await page.context().newPage(), texts[2]!);
  const own = await browser.newContext();
  await crash(await own.newPage(), texts[3]!);
  const popup = page.waitForEvent('popup');
  await page.evaluate(() => { window.open('about:blank'); });
  await crash(await popup, texts[4]!);
  await expect.poll(() => [...pageErrors.seen()].sort()).toEqual([...texts].sort());
  await own.close();
});

test('@desktop an error no test allows fails it, and an allowance is for the exact text only', async ({ page, pageErrors }) => {
  test.fail();
  pageErrors.allow('not the whole');
  await crash(page, 'not the whole text');
  await expect.poll(() => pageErrors.seen()).toHaveLength(1);
});

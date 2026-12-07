import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n/registry';
import { de } from '../../src/i18n/lang/de';
import { collectErrors } from './errors';
import { dismissFullscreenOffer } from './menu-entry';
import { expectBooted } from './wait-for-state';

// #2090: startup loads only the chosen language table. Each language's first screens must show real text in the
// first painted frame and keep it: no raw key, and no `data-i18n` text that a late fallback table swaps afterwards.
const BUILD = '/dist/index.html';
const KEYS = Object.keys(de).filter(key => key.includes('.'));

type Snapshot = { screen: string; i18n: Record<string, string> };
declare global { interface Window { __firstPaint?: Snapshot } }

/** Runs in the page before any app script: records the start screen's texts in the first frame that shows it. */
function recordFirstPaint(): void {
  const capture = (): Snapshot | undefined => {
    const screen = document.querySelector<HTMLElement>('#m-onboard:not([hidden]), #m-step1:not([hidden])');
    if (!screen) return undefined;
    const i18n: Record<string, string> = {};
    document.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-html]').forEach((el, i) => {
      i18n[`${i}:${el.dataset.i18n ?? el.dataset.i18nHtml ?? ''}`] = el.innerHTML;
    });
    return { screen: screen.id, i18n };
  };
  const tick = () => { const shot = capture(); if (shot) window.__firstPaint = shot; else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const attrs = [...document.querySelectorAll('[title], [aria-label], [placeholder]')]
      .flatMap(el => ['title', 'aria-label', 'placeholder'].map(a => el.getAttribute(a) ?? ''));
    return [document.title, document.body.innerText, ...attrs].join('\n');
  });
}

/** The start screen painted real text first and nothing in it changed later. */
async function expectStableFirstPaint(page: Page, screen: string): Promise<void> {
  await expectBooted(page, screen);
  // The recorder runs in the frame callback after the screen appears, which can trail the hidden-flag check by one frame.
  await expect.poll(() => page.evaluate(() => window.__firstPaint?.screen), { message: 'the first painted start screen' }).toBe(screen.slice(1));
  const first = (await page.evaluate(() => window.__firstPaint))!;
  expect(Object.keys(first.i18n).length, 'data-i18n texts in the first frame').toBeGreaterThan(20);
  // A fallback table would arrive within a round trip after the first paint; give it the network and a few frames.
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 500)));
  const later = await page.evaluate(() => {
    const i18n: Record<string, string> = {};
    document.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-html]').forEach((el, i) => {
      i18n[`${i}:${el.dataset.i18n ?? el.dataset.i18nHtml ?? ''}`] = el.innerHTML;
    });
    return i18n;
  });
  expect(later, 'data-i18n texts after the first paint').toEqual(first.i18n);
  const text = await visibleText(page);
  expect(KEYS.filter(key => text.includes(key)), 'raw text keys on screen').toEqual([]);
  expect(Object.values(first.i18n).filter(html => KEYS.includes(html)), 'raw keys in the first frame').toEqual([]);
}

for (const lang of LANGS) {
  test.describe(`first paint in ${lang}`, () => {
    test.use({ locale: lang });
    test(`startup screens show ${lang} text from the first frame @desktop`, async ({ page }) => {
      const errors = collectErrors(page);
      // A slow network: every table arrives late, so a fallback fetched on a miss lands after the first frame, not before it.
      await page.route(/\/assets\/lang-[^/]*\.js$/, async route => {
        await new Promise(resolve => setTimeout(resolve, 800));
        await route.continue();
      });
      await page.goto(BUILD);
      await page.evaluate(() => localStorage.clear());
      await page.addInitScript(recordFirstPaint);
      await page.reload();
      await expectStableFirstPaint(page, '#m-onboard');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await page.click('#ob-new'); await page.fill('#ob-name', 'Paint');
      await page.click('#ob-go'); await dismissFullscreenOffer(page);
      await expectBooted(page, '#m-step1');
      // A returning visitor's first screen is the menu.
      await page.reload();
      await expectStableFirstPaint(page, '#m-step1');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      expect(errors).toEqual([]);
    });
  });
}

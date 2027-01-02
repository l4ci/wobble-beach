/** Return to the home-screen app (#3314): the phone corrects its size late and without any event. Measured from the maintainer's picture. */
import { expect, test, type Page } from '../support/test';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';

const WIDTH = 951, HEIGHT = 669, STRIP = 82;

async function boot(page: Page) {
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await seedPage(page, { preset: PRESETS.player });
  await page.addInitScript(({ width, height }) => {
    Object.defineProperty(window, 'visualViewport', { configurable: true,
      value: Object.assign(new EventTarget(), { width, height, offsetLeft: 0, offsetTop: 0, scale: 1 }) });
    window.scrollTo = (() => { document.documentElement.dataset.movedBack = '1'; Object.assign(window.visualViewport!, { offsetTop: 0 }); }) as typeof scrollTo;
  }, { width: WIDTH, height: HEIGHT });
  await page.goto('/dist/index.html?wbdebug=1');
  await expect(page.locator('#boot-loading')).toBeHidden({ timeout: BOOT_TIMEOUT_MS });
  await expect(page.locator('#m-dock')).toBeVisible();
}
/** The values the phone reports; `event` false: it says nothing about the change. */
const report = (page: Page, values: { height?: number; offsetTop?: number }, event: boolean) => page.evaluate(({ values, event }) => {
  Object.assign(window.visualViewport!, values);
  if (event) window.visualViewport!.dispatchEvent(new Event('resize'));
}, { values, event });
const back = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const box = (page: Page, selector: string) => page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });

test('a short size that the phone corrects late and silently fills the window again', async ({ page }) => {
  await boot(page);
  await report(page, { height: HEIGHT - STRIP, offsetTop: STRIP }, true);
  await expect.poll(() => box(page, '#c')).toEqual([0, STRIP, WIDTH, HEIGHT - STRIP]);
  // The correction comes some frames after the return, in the page itself so that a slow test run cannot miss the watch.
  await page.evaluate(height => {
    document.dispatchEvent(new Event('visibilitychange'));
    let frames = 0;
    const late = (): void => { if (++frames < 10) requestAnimationFrame(late); else Object.assign(window.visualViewport!, { height, offsetTop: 0 }); };
    requestAnimationFrame(late);
  }, HEIGHT);
  await expect.poll(() => box(page, '#c')).toEqual([0, 0, WIDTH, HEIGHT]);
  expect(await box(page, 'body')).toEqual([0, 0, WIDTH, HEIGHT]);
});

test('a page left moved down goes back to the top', async ({ page }) => {
  await boot(page);
  await report(page, { offsetTop: STRIP }, true);
  await expect.poll(() => box(page, 'body')).toEqual([0, STRIP, WIDTH, HEIGHT]);
  await back(page);
  await expect.poll(() => box(page, 'body')).toEqual([0, 0, WIDTH, HEIGHT]);
});

test('a return without a change lays nothing out again, and the keyboard keeps its place', async ({ page }) => {
  await boot(page);
  const second = () => page.evaluate(() => new Promise<number>(done => {
    let resizes = 0;
    addEventListener('resize', () => { resizes++; });
    document.dispatchEvent(new Event('visibilitychange'));
    setTimeout(() => done(resizes), 1300);
  }));
  expect(await second()).toBe(0);
  await page.evaluate(() => { const field = document.createElement('input'); document.querySelector('#menu')!.append(field); field.focus(); });
  await report(page, { height: 300, offsetTop: 40 }, true);
  await expect.poll(() => box(page, 'body')).toEqual([0, 40, WIDTH, 300]);
  expect(await second()).toBe(0);
  expect(await box(page, 'body')).toEqual([0, 40, WIDTH, 300]);
  expect(await page.evaluate(() => document.documentElement.dataset.movedBack)).toBeUndefined();
});

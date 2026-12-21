import { expect, test, type Page } from '@playwright/test';
import type { FixtureEvent } from '../../tools/ui-library/types';
import { openVerifiedFrame } from './verified-frame';

/** In-game zoom-out (#1559): the Settings entry, the zoom bar and the shared bottom bar, each state verified (settings-zoom's own states are verified by declared-states.spec.ts). */

const STATES: [string, string[]][] = [['zoom-bar', ['default', 'lower-end']], ['control-bar', ['replay', 'zoom']]];
for (const [id, states] of STATES) for (const state of states) test(`${id} ${state} verifies`, async ({ page }) => {
  await openVerifiedFrame(page, id, state);
});

/** Fixture events the frame posts (preview, save, close). */
async function recordEvents(page: Page): Promise<() => Promise<FixtureEvent[]>> {
  await page.addInitScript(() => window.addEventListener('message', event => {
    if (event.source !== window || event.data?.channel !== 'wb-ui-library' || event.data.type !== 'event') return;
    const list = (Reflect.get(window, '__events') ?? []) as FixtureEvent[];
    list.push(event.data.event); Reflect.set(window, '__events', list);
  }));
  return () => page.evaluate(() => (Reflect.get(window, '__events') ?? []) as FixtureEvent[]);
}
const zoomEvents = (events: FixtureEvent[]) => events.filter(e => e.name.startsWith('zoom.'));

test('the entry closes Settings, the slider previews live, Cancel restores without saving and returns to the entry', async ({ page }) => {
  const events = await recordEvents(page);
  await openVerifiedFrame(page, 'settings-zoom', 'entry');
  await page.click('#settings-zoom');
  await expect(page.locator('#m-settings')).toBeHidden();
  await expect(page.locator('#m-zoom')).toBeVisible();
  await expect(page.locator('#zoom-slider')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#zoom-slider')).toHaveValue('0.99');
  await page.click('#zoom-cancel');
  await expect(page.locator('#m-zoom')).toBeHidden();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-zoom')).toBeFocused();
  // Events arrive by postMessage, after the click returns.
  await expect.poll(async () => zoomEvents(await events())).toEqual([{ name: 'zoom.preview', value: 1 }, { name: 'zoom.preview', value: 0.99 }, { name: 'zoom.preview', value: null }]);
});

test('Save stores the moved value; Save without a move keeps the stored value; Escape on the slider cancels', async ({ page }) => {
  const events = await recordEvents(page);
  await openVerifiedFrame(page, 'zoom-bar', 'default');
  const slider = page.locator('#zoom-slider');
  await slider.fill('0.7');
  await expect(page.locator('#zoom-value')).toHaveText(/^70\s?%$/);
  await page.click('#zoom-save');
  await expect(page.locator('#settings-zoom-value')).toHaveText(/^70\s?%$/);
  await page.click('#settings-zoom');
  await page.click('#zoom-save');
  await page.click('#settings-zoom');
  await slider.fill('0.6');
  await slider.press('Escape');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-zoom-value')).toHaveText(/^70\s?%$/);
  await expect.poll(async () => zoomEvents(await events()).filter(e => e.name === 'zoom.save')).toEqual([{ name: 'zoom.save', value: 0.7 }]);
});

/** #1723: a primary button of the shared control bar has the yellow primary look; a plain button keeps the plain fill. */
const YELLOW = /^linear-gradient\(rgb\(255, 240, 154\), rgb\(/;
const backgroundImage = (page: Page, selector: string) => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundImage);
test('the primary button of the control bar is yellow; Cancel keeps the plain look', async ({ page }) => {
  await openVerifiedFrame(page, 'zoom-bar', 'default');
  expect(await backgroundImage(page, '#zoom-save')).toMatch(YELLOW);
  expect(await backgroundImage(page, '#zoom-cancel')).toBe('none');
  await openVerifiedFrame(page, 'control-bar', 'replay');
  expect(await backgroundImage(page, '#replay-toggle')).toMatch(YELLOW);
});

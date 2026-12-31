import { expect, test } from '@playwright/test';
import { collectPageErrors } from '../support/page-errors';
import { seedPage } from './boot-page';
import { settleHome } from './menu-entry';
import { PRESETS } from './presets';

declare global { interface Window { contexts: AudioContext[] } }

/** Page script: keeps every audio context the game makes. */
function keepContexts(): void {
  window.contexts = [];
  const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor() { super(); window.contexts.push(this); } };
}

test('a hidden tab pauses the sound engine and a return starts it again without a tap (#3170) @desktop', async ({ page }) => {
  const errors = collectPageErrors(page);
  await seedPage(page, { preset: PRESETS.playerGold }, keepContexts);
  await page.goto('/dist/index.html');
  await settleHome(page);
  const states = () => page.evaluate(() => window.contexts.map(c => c.state));
  const tab = (hidden: boolean) => page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.mouse.click(2, 2);
  await expect.poll(states).toEqual(['running']);
  await tab(true);
  await expect.poll(states).toEqual(['suspended']);
  await tab(false);
  await expect.poll(states).toEqual(['running']);
  expect(errors).toEqual([]);
});

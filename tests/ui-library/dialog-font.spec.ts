import { expect, test, type Locator } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #2016: these production roots live outside #menu, so its body font cannot reach them.
const samples = [
  { id: 'fullscreen-offer', state: 'shown', body: '#fullscreen-offer-body', buttons: '#fullscreen-offer button' },
  { id: 'save-conflict', state: 'selection', body: '#save-conflict .board-body > p', buttons: '#save-conflict button' },
  { id: 'save-conflict', state: 'confirm', body: '#save-conflict .board-body > p', buttons: '#save-conflict button' },
  { id: 'referral-offer', state: 'named', body: '#referral-offer-body', buttons: '#referral-offer button' },
  { id: 'navigation-leave', state: 'open', body: '#navigation-leave-body', buttons: '#navigation-leave button' },
  { id: 'game-over-awards', state: 'two-awards', body: '#gameover .award .who', buttons: '#gameover .board-foot button' },
  { id: 'tilt-hud', state: 'permission-visible', body: '#tilthud', buttons: '#tiltperm' },
  { id: 'control-hint', state: 'keyboard', body: '#ctrlhint .hintbox, #ctrlhint .key, #help' },
  { id: 'control-hint', state: 'gamepad', body: '#ctrlhint .padonly' },
  { id: 'control-hint', state: 'tilt', body: '#ctrlhint .tiltonly' },
] as const;

// WebKit serializes multi-word family names without Chromium's quotes.
const fontStack = (element: Locator) => element.evaluate(el => getComputedStyle(el).fontFamily
  .split(',').map(family => family.trim().replace(/["']/g, '')));

for (const sample of samples) {
  test(`${sample.id} ${sample.state}: body and buttons use Fredoka, ribbons keep Luckiest Guy`, async ({ page }) => {
    await openVerifiedFrame(page, sample.id, sample.state);
    for (const selector of [sample.body, ...('buttons' in sample ? [sample.buttons] : [])]) {
      const elements = page.locator(selector);
      expect(await elements.count(), selector).toBeGreaterThan(0);
      for (const element of await elements.all()) {
        expect(await fontStack(element), selector).toEqual(['Fredoka', 'Fredoka Fallback', 'system-ui', 'sans-serif']);
      }
    }
    for (const ribbon of await page.locator('.board > .ptitle > h1').all()) {
      expect(await fontStack(ribbon)).toEqual(['Luckiest Guy', 'Luckiest Guy Fallback', 'Impact', 'sans-serif']);
    }
  });
}

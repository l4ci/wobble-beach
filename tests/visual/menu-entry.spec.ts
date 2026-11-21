import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

type Probe = { flyDoneAtPress?: boolean };

test('openPlay presses the play entry only after its home nav entrance has finished (#1313) @desktop', async ({ page }) => {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.addInitScript(() => {
    // A long entrance delay stands in for a loaded machine: a press before the entrance ends becomes certain, not a race.
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.fly{animation-delay:1.5s!important}';
      document.head.append(style);
    });
    addEventListener('pointerdown', e => {
      const fly = (e.target as Element).closest('#m-playbig')?.closest('.fly');
      if (fly) (window as Probe).flyDoneAtPress = fly.getAnimations().every(a => a.playState === 'finished');
    }, true);
  });
  await page.goto('/dist/index.html');
  await openPlay(page);
  expect(await page.evaluate(() => (window as Probe).flyDoneAtPress)).toBe(true);
});

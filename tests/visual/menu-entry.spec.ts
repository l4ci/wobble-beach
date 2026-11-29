import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { clickHomeEntry, dismissFullscreenOffer, openPlay } from './menu-entry';
import { expectBooted } from './wait-for-state';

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

test('clickHomeEntry presses a home entry only after the entrance that follows onboarding has finished (#1738) @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    // As above: a long entrance delay makes the press-before-release-after-the-slide race certain.
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.fly{animation-delay:1.5s!important}';
      document.head.append(style);
    });
    addEventListener('pointerdown', e => {
      const fly = (e.target as Element).closest('#m-ach1')?.closest('.fly');
      if (fly) (window as Probe).flyDoneAtPress = fly.getAnimations().every(a => a.playState === 'finished');
    }, true);
  });
  await page.goto('/dist/index.html');
  await expectBooted(page, '#m-onboard');
  await page.click('#ob-new');
  await page.fill('#ob-name', 'Fresh start');
  await page.click('#ob-go');
  await dismissFullscreenOffer(page);
  await clickHomeEntry(page, '#m-ach1');
  expect(await page.evaluate(() => (window as Probe).flyDoneAtPress)).toBe(true);
  await expect(page.locator('#st-tabs')).toBeVisible();
});

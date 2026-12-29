import { seedPage } from './boot-page';
import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { clickHomeEntry, openPlay, settleHome } from './menu-entry';
import { expectBooted } from './wait-for-state';
import { onboard } from '../support/onboarding';

type Probe = { flyDoneAtPress?: boolean };

test('openPlay presses the play entry only after its home nav entrance has finished (#1313) @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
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
      const fly = (e.target as Element).closest('#m-quests')?.closest('.fly');
      if (fly) (window as Probe).flyDoneAtPress = fly.getAnimations().every(a => a.playState === 'finished');
    }, true);
  });
  await page.goto('/dist/index.html');
  await expectBooted(page, '#m-onboard');
  await onboard(page, 'Fresh start');
  await clickHomeEntry(page, '#m-quests');
  expect(await page.evaluate(() => (window as Probe).flyDoneAtPress)).toBe(true);
  await expect(page.locator('#goals-tabs')).toBeVisible();
});

// Under gate load WebKit once left the home nav's 660 ms fly-in unfinished for the whole 5 s expect budget, so
// `openPlay` failed before the spec under test began (#2342). A fly-in slower than that budget stands in for the
// starved animation clock: the helper must still open the play screen.
test('openPlay opens the play screen while the home nav fly-in is still running (#2342) @desktop @mobile', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoPlayers, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.addStyleTag({ content: '#m-step1 .home-nav.fly{animation-duration:60s!important}' });
  await openPlay(page);
  await expect(page.locator('#m-sub')).toBeVisible();
});

// The entrance holds every home button at its start offset before the slide, so Playwright's own stability check passes there (#2752).
for (const entry of ['#m-inv1', '#m-profile1', '#m-playbig']) {
  test(`settleHome ends the home entrance before a tap on ${entry} (#2752) @mobile`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player });
    await page.addInitScript(() => {
      // As above: a long entrance delay makes a tap in the still phase certain.
      addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = '.fly{animation-delay:1.5s!important}';
        document.head.append(style);
      });
      addEventListener('pointerdown', e => {
        const fly = (e.target as Element).closest('.fly');
        if (fly) (window as Probe).flyDoneAtPress = fly.getAnimations().every(a => a.playState === 'finished');
      }, true);
    });
    await page.goto('/dist/index.html');
    await settleHome(page);
    await page.locator(entry).tap();
    expect(await page.evaluate(() => (window as Probe).flyDoneAtPress)).toBe(true);
    if (entry === '#m-profile1') await expect(page.locator('#m-profiles')).toBeVisible();   // its menu opens over the home screen
    else if (entry === '#m-playbig') await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);   // the PLAY panel stands on the home screen (#3084)
    else await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
  });
}

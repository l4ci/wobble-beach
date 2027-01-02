import { showTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test } from '../support/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

const modes = ['bot', 'bots', '2p', 'tournament'] as const;

for (const [mode, screen] of [['bot', '#m-step2'], ['tournament', '#m-tour'], ['career', '#m-career']] as const) {
  test(`Play entrance #1898: a first-frame press opens ${mode} after the tile moves @desktop`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player });
    await page.goto('/dist/index.html');
    await openPlay(page);
    const point = await (await showTile(page, mode === 'career' ? '#mode-career' : `.modebtn[data-mode="${mode}"]`)).evaluate(el => {
      const root = el.closest<HTMLElement>('#m-sub')!;
      root.hidden = true;
      void root.offsetWidth;
      root.hidden = false;
      for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 0; }
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: Math.min(box.bottom - 16, innerHeight - 40) };   // the scaled menu's lowest tile enters from below the window (#2584)
    });
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.locator('#m-sub').evaluate(root => { for (const a of root.getAnimations({ subtree: true })) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); });
    await page.mouse.up();
    await expect(page.locator(screen)).toBeVisible();
  });
}

test('Play entrance #1898: releasing off a settled tile still cancels @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player });
  await page.goto('/dist/index.html');
  await openPlay(page);
  await finishAnimations(page);
  await (await showTile(page, '.modebtn[data-mode="bot"]')).hover();
  await page.mouse.down();
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-step2')).toBeHidden();
});

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('mode tiles carry one picture of their own and a name, and still open setup @desktop @mobile', async ({ page }, info) => {
      await seedPage(page, { preset: PRESETS.player });
      await page.goto('/dist/index.html');
      await openPlay(page);
      await finishAnimations(page);
      await expect(page.locator('.modebtn[data-mode] .mode-scene[data-ready]')).toHaveCount(4);
      const drawn = new Set<string>();
      for (const mode of modes) {
        const card = page.locator(`.modebtn[data-mode="${mode}"]`);
        await expect(card.locator('.mode-name')).not.toHaveText('');
        await expect(card).toHaveAttribute('title', /\S/);
        drawn.add(await card.locator('.mode-scene').evaluate(el => (el as HTMLCanvasElement).toDataURL()));
        if ((mode === '2p' || mode === 'tournament') && info.project.use.hasTouch) {
          await expect(card).toBeHidden();   // the Local tab shows its message instead (#3329)
          continue;
        }
        await showTile(page, `.modebtn[data-mode="${mode}"]`);
        if (info.project.use.hasTouch) await card.tap(); else await card.click();
        const target = mode === 'tournament' ? '#m-tour' : '#m-step2';
        await expect(page.locator(target)).toHaveJSProperty('hidden', false);
        await expect(page.locator(target).getByRole('button').first()).toBeVisible();
        await page.click(mode === 'tournament' ? '#t-back' : '#m-back');
        await finishAnimations(page);
      }
      expect(drawn.size, 'every mode tile has its own picture').toBe(modes.length);
    });
  });
}

import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay } from './menu-entry';

const modes = ['bot', 'bots', '2p', 'tournament', 'online'] as const;

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('mode tiles carry one line icon and a name, no wobble pictures, and still open setup @desktop @mobile', async ({ page }, info) => {
      await page.addInitScript(preset => {
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.goto('/dist/index.html');
      await openPlay(page);
      await finishAnimations(page);
      await expect(page.locator('.modebtn .mode-art')).toHaveCount(5);
      await expect(page.locator('.modebtn canvas, .modebtn .pic')).toHaveCount(0);
      const drawn = new Set<string>();
      for (const mode of modes) {
        const card = page.locator(`.modebtn[data-mode="${mode}"]`);
        await expect(card.locator('.mode-art svg.mode-icon')).toHaveCount(1);
        await expect(card.locator('.mode-art')).toHaveText('');
        await expect(card.locator('.mode-name')).not.toHaveText('');
        await expect(card).toHaveAttribute('title', /\S/);
        drawn.add(await card.locator('.mode-art svg').innerHTML());
        if (mode === '2p' && info.project.use.hasTouch) {
          await expect(card).toHaveAttribute('aria-disabled', 'true');
          continue;
        }
        if (info.project.use.hasTouch) await card.tap(); else await card.click();
        const target = mode === 'online' ? '#m-online' : mode === 'tournament' ? '#m-tour' : '#m-step2';
        await expect(page.locator(target)).toHaveJSProperty('hidden', false);
        await expect(page.locator(target).getByRole('button').first()).toBeVisible();
        await page.click(mode === 'online' ? '#ol-back' : mode === 'tournament' ? '#t-back' : '#m-back');
        await finishAnimations(page);
      }
      expect(drawn.size, 'every mode tile has its own icon').toBe(modes.length);
    });
  });
}

for (const [width, height] of [[390, 844], [375, 667], [320, 568], [844, 390]] as const) {
  test(`play screen at ${width}x${height}: banner and five tiles fit, nothing scrolls @desktop @mobile`, async ({ page }) => {
    await page.addInitScript(preset => {
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    }, PRESETS.player);
    await page.setViewportSize({ width, height });
    await page.goto('/dist/index.html');
    await openPlay(page);
    await finishAnimations(page);
    await page.evaluate(() => document.fonts.ready);
    const facts = await page.locator('#m-sub').evaluate(root => {
      const cards = root.querySelector<HTMLElement>('.cards')!;
      const boxes = [...root.querySelectorAll('.modebtn, #weekly-event-toggle')].map(e => e.getBoundingClientRect());
      const back = root.querySelector('.back')!.getBoundingClientRect();
      return { scrolls: cards.scrollHeight > cards.clientHeight + 1, count: boxes.length,
        cut: boxes.some(b => b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight), belowControls: Math.min(...boxes.map(b => b.top)) >= back.bottom };
    });
    expect(facts).toEqual({ scrolls: false, count: 6, cut: false, belowControls: true });
    const geometry = await page.locator('#m-sub .cards').evaluate(cards => {
      const area = cards.getBoundingClientRect();
      const tiles = [...cards.querySelectorAll('.modebtn, #weekly-event-toggle')].map(el => el.getBoundingClientRect());
      return { viewportHeight: innerHeight, contentHeight: cards.scrollHeight, availableHeight: cards.clientHeight,
        contentExtent: Math.max(...tiles.map(b => b.bottom)) - area.top,
        tilesNeedingScroll: tiles.filter(b => b.top < area.top - 1 || b.bottom > area.bottom + 1).length };
    });
    console.log('MODES #1096', `${width}x${height}`, JSON.stringify(geometry));
    expect(geometry.availableHeight, 'the content row remains usable').toBeGreaterThan(0);
    expect(geometry.tilesNeedingScroll, 'all six entries are inside the scroll area at once').toBe(0);
  });
}

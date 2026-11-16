import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

const modes = [
  ['bot', 2], ['bots', 2], ['2p', 2],
  ['tournament', 4], ['online', 2],
] as const;

for (const locale of ['de-DE', 'en-US']) {
  test.describe(locale, () => {
    test.use({ locale });
    test('mode cards paint real players and one decorative line icon; cards still open setup @desktop @mobile', async ({ page }, info) => {
      await page.addInitScript(preset => {
        for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
      }, PRESETS.player);
      await page.goto('/dist/index.html');
      await page.click('#m-playbig');
      await finishAnimations(page);
      console.log('mode-card overlays:', await page.locator('.modebtn .mode-art').count());
      await expect(page.locator('.modebtn .mode-art')).toHaveCount(5);
      const drawn = new Set<string>();
      for (const [mode, players] of modes) {
        const card = page.locator(`.modebtn[data-mode="${mode}"]`);
        await expect(card.locator('.blob')).toHaveCount(0);
        await expect(card.locator('.mode-art svg.mode-icon')).toHaveCount(1);
        await expect(card.locator('.mode-art')).toHaveText('');
        drawn.add(await card.locator('.mode-art svg').innerHTML());
        await expect(card.locator('.pic')).toHaveAttribute('aria-hidden', 'true');
        // Each player's region contains a painted body, a shade and dark facial details.
        // Sampling the actual canvas catches blank canvases and CSS-only replacements.
        const painted = await card.locator('canvas').evaluate((canvas: HTMLCanvasElement, count) => {
          const { width, height } = canvas;
          const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
          return Array.from({ length: count }, (_, player) => {
            const colors = new Set<string>();
            let opaque = 0, dark = 0;
            for (let y = height * .45 | 0; y < height; y++) {
              for (let x = width * player / count | 0; x < width * (player + 1) / count; x++) {
                const i = (y * width + x) * 4;
                if (data[i + 3] !== 255) continue;
                opaque++;
                colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
                if (Math.max(data[i], data[i + 1], data[i + 2]) < 90) dark++;
              }
            }
            return { opaque, dark, colors: colors.size };
          });
        }, players);
        for (const body of painted) {
          expect(body.opaque).toBeGreaterThan(400);
          expect(body.dark).toBeGreaterThan(4);
          expect(body.colors).toBeGreaterThan(4);
        }
        await card.scrollIntoViewIfNeeded();
        const overlay = await card.locator('.mode-art').boundingBox();
        const picture = await card.locator('.pic').boundingBox();
        expect(overlay!.x).toBeGreaterThanOrEqual(picture!.x);
        expect(overlay!.x + overlay!.width).toBeLessThanOrEqual(picture!.x + picture!.width);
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
      expect(drawn.size, 'every mode card has its own icon').toBe(modes.length);
    });
  });
}

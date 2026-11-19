import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

const cases = [
  ['wardrobe-categories', 'chip-order', '#inv-cats .ci svg'],
  ['wardrobe-colors', 'price:Pink', '.inv-lock svg'],
  ['wardrobe-random-ball', 'random-ball', '.inv-dice svg'],
  ['wardrobe-variant-bar', 'bar-level-lock', '#inv-vbar small svg'],
  ['shop-featured-in-season', 'featured-tab', '#shop-cats .ci svg'],
  ['game-over-awards', 'streak', '.awline.streak svg'],
  ...['text', 'achievement', 'warning', 'purchase', 'quest'].map(kind => ['feedback-toast', `${kind}-toast`, '#toast .ic svg']),
];
for (const width of [1280, 390]) for (const daytime of ['noon', 'night'] as const) {
  for (const [id, state, selector] of cases) test(`${id} ${state} ${width} ${daytime}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await openVerifiedFrame(page, id, state, daytime);
    const glyphs = page.locator(selector);
    expect(await glyphs.count()).toBeGreaterThan(0);
    for (const glyph of await glyphs.all()) {
      if (selector === '.inv-lock svg') await expect(glyph).toHaveAccessibleName('gesperrt');
      else await expect(glyph).toHaveAttribute('aria-hidden', 'true');
      const size = await glyph.boundingBox();
      expect(size!.width).toBeGreaterThanOrEqual(10);
      expect(size!.height).toBeGreaterThanOrEqual(10);
      const ink = await glyph.evaluate(el => ({ actual: getComputedStyle(el).color, parent: getComputedStyle(el.parentElement!).color }));
      expect(ink.actual).toBe(ink.parent);
    }
    const content = page.locator(id === 'feedback-toast' ? '#toast' : id === 'game-over-awards' ? '#gameover' : id.startsWith('shop') ? '#m-shop' : '#m-inventory');
    expect(await content.innerText()).not.toMatch(/\p{Extended_Pictographic}/u);
    if (id === 'feedback-toast') {
      await expect(page.locator('#toast .toast-item')).toHaveAccessibleName(/Schließen/);
    }
    await page.screenshot({ path: test.info().outputPath(`${id}-${state}-${width}-${daytime}.png`) });
  });
}

test('rendered verification survives later fixture events', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'achievement-toast');
  await page.evaluate(() => new Promise<void>(resolve => {
    const receive = (event: MessageEvent) => {
      if (event.data?.event?.name !== 'later') return;
      window.removeEventListener('message', receive); resolve();
    };
    window.addEventListener('message', receive);
    window.postMessage({ channel: 'wb-ui-library', type: 'event', event: { name: 'later' } }, location.origin);
  }));
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__iconPreview')?.type)).toBe('rendered');
});

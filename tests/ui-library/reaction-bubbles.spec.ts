import { expect, test } from '@playwright/test';
import { REACTION_IDS } from '../../src/config/reactions';
import { openCase } from './open-case';

// #2940: the emojis differ between systems, so no reference image holds them. This measures the real ones instead.
test('each reaction emoji and sign is large in its bubble and stays inside', async ({ page }) => {
  await openCase(page, 'canvas-reaction-bubbles', { frame: true, query: 'verify=off' });
  await expect(page.locator('canvas[data-reaction-bubble][data-drawn="true"]')).toHaveCount(12);
  const measured = await page.locator('canvas[data-reaction-bubble]').evaluateAll(all => (all as HTMLCanvasElement[]).map(canvas => {
    const { width: w, height: h } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h);
    const extent = (hit: (r: number, g: number, b: number, a: number) => boolean) => {
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let i = 0; i < w * h; i++) if (hit(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3])) {
        x0 = Math.min(x0, i % w); x1 = Math.max(x1, i % w); y0 = Math.min(y0, Math.floor(i / w)); y1 = Math.max(y1, Math.floor(i / w));
      }
      return { x0, y0, x1, y1 };
    };
    const spread = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);
    // The box and its grey border have no colour; the emoji's own colours and the sign's blue ink do.
    return { id: canvas.dataset.reactionBubble!, bubble: extent((_r, _g, _b, a) => a > 0), ink: extent((r, g, b, a) => a > 200 && spread(r, g, b) > 24) };
  }));
  expect(measured.map(m => m.id)).toEqual(['emoji', 'sign'].flatMap(kind => REACTION_IDS.map(id => `${kind}-${id}`)));
  const SCALE = 3, TAIL = 9 * SCALE;
  for (const { id, bubble, ink } of measured) {
    const foot = bubble.y1 - TAIL;
    expect(ink.x0, `${id} left`).toBeGreaterThan(bubble.x0 + 2 * SCALE); expect(ink.x1, `${id} right`).toBeLessThan(bubble.x1 - 2 * SCALE);
    expect(ink.y0, `${id} top`).toBeGreaterThan(bubble.y0 + 2 * SCALE); expect(ink.y1, `${id} foot`).toBeLessThan(foot - 2 * SCALE);
    if (id.startsWith('emoji')) expect(Math.max(ink.y1 - ink.y0, ink.x1 - ink.x0), `${id} size`).toBeGreaterThan(24 * SCALE);
  }
});

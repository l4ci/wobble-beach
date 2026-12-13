import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('registry ball thumbnails match the game renderer at default and resized resolutions', async ({ page }) => {
  const frame = await openCase(page, 'registry-balls', { query: 'view=whole&verify=on' });
  const result = await frame.locator('body').evaluate(async () => {
    const stylesPath = '/src/render/ball-styles.ts', ballPath = '/src/render/ball.ts';
    const { BALL_STYLES, ballThumb } = await import(stylesPath) as typeof import('../../src/render/ball-styles');
    const { drawBall } = await import(ballPath) as typeof import('../../src/render/ball');
    const mismatches: string[] = [];
    let checked = 0;
    for (const [id, style] of Object.entries(BALL_STYLES)) {
      for (const size of [32, 64, 128]) {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const h = size / 2;
        drawBall(canvas.getContext('2d')!, { x: h, y: h, ang: 0.4, vx: 0, vy: 0, lastHitBy: -1, grounded: false }, h - 4, null, style);
        const expected = canvas.toDataURL();
        const actual = size === 64 ? ballThumb(style) : ballThumb(style, size);
        if (actual !== expected) mismatches.push(`${id}@${size}`);
        if (size === 64 && document.querySelector<HTMLImageElement>(`[data-registry-member="${id}"] img`)?.src !== expected) mismatches.push(`${id}@registry`);
        checked++;
      }
    }
    return { checked, mismatches };
  });
  console.log(`ball thumbnail parity: ${result.checked} renders checked, ${result.mismatches.length} mismatches`);
  expect(result.checked).toBeGreaterThan(0);
  expect(result.mismatches).toEqual([]);
});

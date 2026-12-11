import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('ball impact specimens use canonical renderer for each contact and recovery', async ({ page }) => {
  const frame = await openCase(page, 'canvas-ball-impact');
  const canvases = frame.locator('canvas[data-impact][data-drawn="true"]');
  await expect(canvases).toHaveCount(6);
  const pixels = await canvases.evaluateAll(nodes => nodes.map(node => ({ state: (node as HTMLCanvasElement).dataset.impact, image: (node as HTMLCanvasElement).toDataURL() })));
  expect(pixels.find(p => p.state === 'round')!.image).toBe(pixels.find(p => p.state === 'recovered')!.image);
  for (const state of ['player', 'ground', 'wall', 'net']) expect(pixels.find(p => p.state === state)!.image).not.toBe(pixels[0].image);
});
test('smash shake is deterministic and reduced motion and recovered are stationary', async ({ page }) => {
  const frame = await openCase(page, 'canvas-smash-shake');
  await expect(frame.locator('canvas[data-shake][data-drawn="true"]')).toHaveCount(4);
  await expect(frame.locator('canvas[data-shake="smash"]')).toHaveAttribute('data-offset-x', '3');
  for (const state of ['normal', 'reduced-motion', 'recovered']) await expect(frame.locator(`canvas[data-shake="${state}"]`)).toHaveAttribute('data-offset-x', '0');
  const alpha = await frame.locator('canvas[data-shake="smash"]').evaluate(node => {
    const canvas = node as HTMLCanvasElement, ctx = canvas.getContext('2d')!;
    return [ctx.getImageData(0, 0, 1, 1).data[3], ctx.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data[3]];
  });
  expect(alpha).toEqual([255, 255]);
});

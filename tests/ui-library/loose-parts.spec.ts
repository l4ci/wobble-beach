import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('the scarf tail swings with each movement and the swung states differ from rest (#2302)', async ({ page }) => {
  const frame = await openCase(page, 'canvas-loose-parts');
  const canvases = frame.locator('canvas[data-loose][data-drawn="true"]');
  await expect(canvases).toHaveCount(6);
  const pixels = await canvases.evaluateAll(nodes => nodes.map(node => ({ state: (node as HTMLCanvasElement).dataset.loose, image: (node as HTMLCanvasElement).toDataURL() })));
  const image = (state: string) => pixels.find(p => p.state === state)!.image;
  for (const state of ['run-forward', 'run-back', 'rise', 'fall']) expect(image(state), state).not.toBe(image('rest'));
  expect(image('run-forward')).not.toBe(image('run-back'));
});

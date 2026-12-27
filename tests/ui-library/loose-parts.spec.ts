import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('the scarf tail and the animal limbs swing with each movement and the swung states differ from rest (#2302, #2997)', async ({ page }) => {
  const frame = await openCase(page, 'canvas-loose-parts');
  const canvases = frame.locator('canvas[data-loose][data-drawn="true"]');
  await expect(canvases).toHaveCount(12);
  const pixels = await canvases.evaluateAll(nodes => nodes.map(node => ({ state: (node as HTMLCanvasElement).dataset.loose, image: (node as HTMLCanvasElement).toDataURL() })));
  const image = (state: string) => pixels.find(p => p.state === state)!.image;
  for (const state of ['run-forward', 'run-back', 'rise', 'fall', 'hit']) expect(image(state), state).not.toBe(image('rest'));
  expect(image('run-forward')).not.toBe(image('run-back'));
  for (const state of ['run-forward', 'run-back', 'fall', 'hit']) expect(image(`animals-${state}`), `animals-${state}`).not.toBe(image('animals-rest'));
  expect(image('animals-run-forward')).not.toBe(image('animals-run-back'));
});

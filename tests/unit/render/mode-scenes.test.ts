import { expect, it, vi } from 'vitest';
import { drawModeScene } from '../../../src/render/mode-scenes';

it('leaves the canvas alone when a newer picture was asked for while the parts loaded (#2812)', async () => {
  const canvas = { width: 1, height: 1, getContext: vi.fn(() => null) };
  await drawModeScene(canvas as unknown as HTMLCanvasElement, 'career', { item: 'crown', fill: '#fff' }, () => false);
  expect(canvas).toMatchObject({ width: 1, height: 1 });
  expect(canvas.getContext).not.toHaveBeenCalled();
});

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as fit from '../../../src/render/skins/fit';
import { drawItemThumb, drawSetThumb } from '../../../src/render/skins/thumbnail';
import { partForItem } from '../../../src/render/skins/registry';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { PALETTES } from '../../../src/data/colors';
import { itemById } from '../../../src/data/items';
import { recordingCanvas } from '../fx/recording-canvas';

beforeAll(() => vi.stubGlobal('Path2D', class { moveTo() {} ellipse() {} lineTo() {} closePath() {} addPath() {} }));
afterAll(() => vi.unstubAllGlobals());

const fills = (calls: [string, ...unknown[]][], color: string) => calls.filter(c => c[0] === 'fillStyle' && c[1] === color).length;
const pathFills = (calls: [string, ...unknown[]][], color: string) => calls.filter((c, i) =>
  c[0] === 'fillStyle' && c[1] === color && calls[i + 1]?.[0] === 'fill' && calls[i + 1].length > 1).length;

describe('drawItemThumb', () => {
  it('cap:rot: exactly one part with the variant colour', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'cap:rot', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(1);
  });
  it('head shape plain: no part drawn, but the body', () => {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'plain', PALETTES.Blau);
    expect(fills(calls, itemById('cap:rot')!.tint!.fill)).toBe(0);
    expect(fills(calls, PALETTES.Blau.base)).toBe(1);
  });
  it('partForItem: part items have a part, head shapes do not', () => {
    expect(partForItem('cap:rot')?.id).toBe('cap');
    expect(partForItem('plain')).toBeUndefined();
  });
});

it('preserves the chosen head crop for body-clipped cheek ink with a wider fit envelope', () => {
  const envelope = vi.spyOn(fit, 'fitFrameFor').mockReturnValue({ x0: -31, y0: -10, x1: 31, y1: 17 });
  try {
    const { ctx, calls } = recordingCanvas();
    drawItemThumb(ctx, 64, 'freckles', PALETTES.Orange);
    expect(calls.find(c => c[0] === 'scale')).toEqual(['scale', 0.820513, 0.820513]);
    expect(calls[3][1]).toBeCloseTo(0);
    expect(calls[3][2]).toBe(72);
  } finally { envelope.mockRestore(); }
});

it('set colour overrides the player palette and draws the snow texture', () => {
  const { ctx, calls } = recordingCanvas();
  drawSetThumb(ctx, 64, ['carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann'], PALETTES.Blau);
  expect(fills(calls, PALETTES.Schneemann.base)).toBe(1);
  expect(fills(calls, PALETTES.Blau.base)).toBe(0);
  expect(fills(calls, '#c9dce7')).toBe(1);
});

it('draws the set ball in the lower right at one quarter of the picture width', () => {
  const { ctx, calls } = recordingCanvas();
  drawSetThumb(ctx, 64, ['carrotnose', 'ball:snowball'], PALETTES.Blau);
  expect(fills(calls, '#dde7f2')).toBe(1);
  expect(calls).toContainEqual(['translate', 54, 54]);
  expect(calls).toContainEqual(['arc', 0, 0, 8, 0, 6.283185]);
});

it('uses the player palette and draws no ball for wearable-only sets', () => {
  const first = recordingCanvas();
  drawSetThumb(first.ctx, 64, ['santahat', 'santabeard', 'santaoutfit'], PALETTES.Blau);
  expect(fills(first.calls, PALETTES.Blau.base)).toBe(1);
  expect(fills(first.calls, '#dde7f2')).toBe(0);
});

// These inks belong to the body pattern, rather than the set's wearable artwork.
it.each([
  ['leprechaun', '#2a8a3c', '#1f6e2f'],
  ['easterbunny', '#ff9ec4', '#e87fa8'],
  ['gingerbread', '#e0383e', '#bf262c'],
])('draws the %s set body pattern in both light and shade', (id, ink, shade) => {
  const { ctx, calls } = recordingCanvas();
  drawSetThumb(ctx, 64, COSMETIC_SETS.find(set => set.id === id)!.items, PALETTES.Blau);
  expect(pathFills(calls, ink)).toBeGreaterThan(0);
  expect(pathFills(calls, shade)).toBeGreaterThan(0);
});

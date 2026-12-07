import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { COLORS, COLOR_NAMES, PALETTES, paletteFor, type ColorName } from '../../../src/data/colors';
import { cosmeticById, itemInSeason } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { drawBlob } from '../../../src/render/blob';
import { renderItemImage } from '../../../src/render/skins/item-image';
import { resolveSkin } from '../../../src/render/skins/registry';
import { mkBlob } from '../../../src/sim/blob';
import { recordingCanvas } from '../fx/recording-canvas';

class RecordedPath {
  ellipses: number[][] = [];
  starts = 0;
  moveTo() { this.starts++; }
  ellipse(...args: number[]) { this.ellipses.push(args); }
}
beforeAll(() => vi.stubGlobal('Path2D', RecordedPath));
afterAll(() => vi.unstubAllGlobals());

function body(colorEffects = true, name: ColorName = 'Schneemann') {
  const palette = PALETTES[name];
  const r = recordingCanvas();
  drawBlob(r.ctx, mkBlob(100, palette.base, palette.shade, ''), 0, {
    palette, colorEffects, skin: resolveSkin({ id: 'bumps', parts: [] }), face: 'neutral',
    shadow: null, frame: 0, phase: 'menu', look: { x: 200, y: 200 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
  });
  return r.calls;
}

it('registers a distinct saved snow colour at its own price in winter only', () => {
  expect(COLOR_NAMES).toContain('Schneemann');
  const item = cosmeticById('color:Schneemann');
  expect(item).toMatchObject({ kind: 'color', color: 'Schneemann', price: priceOf('color:Schneemann'), season: 'winter' });
  expect(itemInSeason(item, ['winter'])).toBe(true);
  expect(itemInSeason(item, ['christmas'])).toBe(false);
  expect(itemInSeason(item, [])).toBe(false);
});

it('uses a snowy white surface with dark readable face ink, distinct from white paint', () => {
  const palette = PALETTES.Schneemann;
  expect(palette).toMatchObject({ material: 'snow', gloss: false });
  expect(paletteFor(COLORS.Schneemann[0])).toBe(palette);
  expect(palette.base).not.toBe(PALETTES.Weiß.base);
  const rgb = (hex: string) => hex.slice(1).match(/../g)!.map(v => parseInt(v, 16));
  const luminance = (hex: string) => rgb(hex).map(v => v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const background of [palette.base, palette.shade, palette.patch]) {
    expect(Math.min(...rgb(background))).toBeGreaterThanOrEqual(200);
    expect((luminance(background) + 0.05) / (luminance(palette.line) + 0.05)).toBeGreaterThanOrEqual(3);
  }
});

it('clips stable snow grains to the body and disables the material with colorEffects', () => {
  const calls = body();
  const grains = calls.findIndex(([op, path]) => op === 'fill' && path instanceof RecordedPath && path.ellipses.length >= 20);
  expect(grains).toBeGreaterThan(0);
  expect(calls.slice(0, grains).some(([op]) => op === 'clip')).toBe(true);
  for (const [op, path] of calls) if (op === 'fill' && path instanceof RecordedPath && path.ellipses.length >= 20) {
    expect(path.starts, 'grains must start separate subpaths, avoiding filled connecting polygons').toBe(path.ellipses.length);
  }
  expect(body()).toEqual(calls);
  for (const plain of [body(false), body(true, 'Weiß')]) {
    expect(plain.some(([op, path]) => op === 'fill' && path instanceof RecordedPath && path.ellipses.length >= 20)).toBe(false);
    expect(plain.some(([op]) => op.endsWith('.addColorStop'))).toBe(false);
  }
  expect(body(false).find(([op]) => op === 'fillStyle')?.[1]).toBe(PALETTES.Schneemann.base);
});

it('renders known color items through the canonical full-figure catalog renderer', () => {
  const r = recordingCanvas();
  r.ctx.getImageData = () => ({ data: new Uint8ClampedArray(160 * 160 * 4) }) as ImageData;
  const doc = { createElement: () => r.canvas } as unknown as Document;
  expect(renderItemImage('color:Schneemann', doc)).toBe(r.canvas);
  expect(r.calls.some(([op, path]) => op === 'fill' && path instanceof RecordedPath && path.ellipses.length >= 20)).toBe(true);
  expect(() => renderItemImage('color:unknown', doc)).toThrow('Unbekanntes Item');
});

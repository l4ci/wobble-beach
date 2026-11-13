import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PALETTES, COLOR_NAMES, COLOR_PRICES } from '../../../src/data/colors';
import { cosmeticById } from '../../../src/data/items';
import { drawBlob } from '../../../src/render/blob';
import { drawItemThumb } from '../../../src/render/skins/thumbnail';
import { resolveSkin } from '../../../src/render/skins/registry';
import { mkBlob } from '../../../src/sim/blob';
import { recordingCanvas, type Call } from '../fx/recording-canvas';

beforeAll(() => vi.stubGlobal('Path2D', class { ellipse() {} }));
afterAll(() => vi.unstubAllGlobals());
const stops = (calls: Call[]) => calls.filter(([op]) => op.endsWith('.addColorStop')).map(([, ...args]) => args);
function body(name: keyof typeof PALETTES, colorEffects = true) {
  const palette = PALETTES[name], blob = mkBlob(100, palette.base, palette.shade, '');
  const r = recordingCanvas();
  const env = { palette, colorEffects, skin: resolveSkin({ id: 'bumps', parts: [] }), face: 'neutral' as const,
    shadow: null, frame: 0, phase: 'menu' as const, ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false }, look: { x: 200, y: 200 } };
  drawBlob(r.ctx, blob, 0, env);
  return r.calls;
}

it('uses one metallic reflection for Gold bodies and all four level items, distinct from yellow', () => {
  const gold = stops(body('Gold'));
  expect(gold.length).toBeGreaterThanOrEqual(5);
  expect(new Set(gold.map(([, color]) => color)).size).toBeGreaterThanOrEqual(4);
  for (const part of ['headband', 'cap', 'wizard', 'crown']) {
    const r = recordingCanvas(); drawItemThumb(r.ctx, 64, `${part}:gold`, PALETTES.Orange);
    expect(stops(r.calls), part).toEqual(gold);
    const yellowId = part === 'crown' ? part : `${part}:gelb`;
    expect(cosmeticById(yellowId), yellowId).toBeDefined();
    const yellow = recordingCanvas(); drawItemThumb(yellow.ctx, 64, yellowId, PALETTES.Orange);
    expect(stops(yellow.calls), `${part}:gelb`).toEqual([]);
  }
  expect(stops(body('Gelb'))).toEqual([]);
});

it('Purist colours keep their plain base and lose all gloss without changing the stored palettes', () => {
  for (const name of COLOR_NAMES) {
    const plain = body(name, false);
    expect(stops(plain), name).toEqual([]);
    expect(plain.find(([op]) => op === 'fillStyle')?.[1], name).toBe(PALETTES[name].base);
    // The shade is the only Path2D fill; the gloss ellipse must be absent.
    expect(plain.filter(([op, path]) => op === 'fill' && path instanceof Path2D), name).toHaveLength(1);
  }
  expect(PALETTES.Gold.gloss).toBe(true);
  expect(stops(body('Gold')).length).toBeGreaterThan(0);
});

it('prices Gold at 1000 in the wardrobe registry, above every other colour', () => {
  expect(cosmeticById('color:Gold')?.price).toBe(1000);
  expect(COLOR_PRICES.Gold).toBe(1000);
  expect(COLOR_PRICES.Gold).toBeGreaterThan(Math.max(...COLOR_NAMES.filter(n => n !== 'Gold').map(n => COLOR_PRICES[n])));
});

it('reflects near-white light and deep bronze with a sharp environment band', () => {
  const bands = stops(body('Gold')).map(([at, color]) => ({
    at: Number(at),
    rgb: String(color).slice(1).match(/../g)!.map(hex => parseInt(hex, 16)),
  }));
  expect(bands.some(({ rgb: [r, g, b] }) => r <= 107 && g <= 63 && b <= 10), 'deep bronze core').toBe(true);
  expect(bands.some(({ rgb: [r, g, b] }) => r >= 248 && g >= 248 && b >= 220), 'near-white warm specular').toBe(true);
  expect(bands.some((band, i) => {
    const previous = bands[i - 1];
    return previous && band.at - previous.at <= 0.025 &&
      Math.abs(band.rgb[1] - previous.rgb[1]) >= 80;
  }), 'hard reflection transition').toBe(true);
});

it('keeps the metal rim inside the silhouette and omits it for plain colours', () => {
  const metal = body('Gold');
  const rim = metal.findIndex(([op, value]) => op === 'strokeStyle' && value === '#fff8dc');
  expect(rim, 'warm silhouette rim').toBeGreaterThan(0);
  expect(metal.slice(0, rim).some(([op]) => op === 'clip'), 'rim clipped to body').toBe(true);
  expect(metal.slice(rim + 1).some(([op, value]) => op === 'strokeStyle' && value === PALETTES.Gold.line), 'outer contour retained').toBe(true);
  for (const calls of [body('Gold', false), body('Gelb')]) {
    expect(calls.some(([op, value]) => op === 'strokeStyle' && value === '#fff8dc')).toBe(false);
  }
});

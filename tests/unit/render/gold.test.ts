import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PALETTES, COLOR_NAMES, COLOR_PRICES } from '../../../src/data/colors';
import { cosmeticById } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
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

it('keeps Gold bodies and all four level items metallic, distinct from yellow', () => {
  const gold = stops(body('Gold'));
  expect(gold.length).toBeGreaterThanOrEqual(5);
  expect(new Set(gold.map(([, color]) => color)).size).toBeGreaterThanOrEqual(4);
  const reference = recordingCanvas(); drawItemThumb(reference.ctx, 64, 'cap:gold', PALETTES.Orange);
  const itemGold = stops(reference.calls);
  for (const part of ['headband', 'cap', 'wizard', 'crown']) {
    const r = recordingCanvas(); drawItemThumb(r.ctx, 64, `${part}:gold`, PALETTES.Orange);
    expect(stops(r.calls), part).toEqual(itemGold);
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

it('prices Gold by the price rule in the wardrobe registry, above every other colour', () => {
  expect(cosmeticById('color:Gold')?.price).toBe(priceOf('color:Gold'));
  expect(COLOR_PRICES.Gold).toBe(priceOf('color:Gold'));
  expect(COLOR_PRICES.Gold).toBeGreaterThan(Math.max(...COLOR_NAMES.filter(n => n !== 'Gold').map(n => COLOR_PRICES[n])));
});

it('keeps the approved items near-white and deep bronze with a sharp reflection', () => {
  const item = recordingCanvas(); drawItemThumb(item.ctx, 64, 'cap:gold', PALETTES.Orange);
  const bands = stops(item.calls).map(([at, color]) => ({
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

// Sample the emitted canvas paint independently of its stop positions: the face
// needs readable ink even when the reflection parameters change.
function reflectedRgb(calls: Call[], x: number, y: number): number[] {
  const [, x0, y0, x1, y1] = calls.find(([op]) => op === 'createLinearGradient')!;
  const dx = Number(x1) - Number(x0), dy = Number(y1) - Number(y0);
  const t = Math.max(0, Math.min(1, ((x - Number(x0)) * dx + (y - Number(y0)) * dy) / (dx * dx + dy * dy)));
  const bands = stops(calls).map(([at, color]) => ({ at: Number(at), rgb: String(color).slice(1).match(/../g)!.map(hex => parseInt(hex, 16)) }));
  const upper = bands.findIndex(band => band.at >= t);
  if (upper === 0) return bands[0].rgb;
  const a = bands[upper - 1], b = bands[upper];
  return a.rgb.map((v, i) => v + (b.rgb[i] - v) * (t - a.at) / (b.at - a.at));
}
function luminance(rgb: number[]): number {
  const linear = rgb.map(v => v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
it('keeps the face and hanging mouth cosmetics on readable light gold', () => {
  const calls = body('Gold');
  const ink = luminance([0x73, 0x57, 0]);
  for (let x = -18; x <= 18; x += 3) for (let y = -80; y <= -44; y += 2) {
    const background = luminance(reflectedRgb(calls, x, y));
    const contrast = (Math.max(background, ink) + 0.05) / (Math.min(background, ink) + 0.05);
    expect(contrast, `face background at ${x},${y}`).toBeGreaterThanOrEqual(3);
  }
  const shadows = stops(calls).map(([, color]) => luminance(String(color).slice(1).match(/../g)!.map(hex => parseInt(hex, 16))));
  expect(Math.min(...shadows), 'body-wide shadow value').toBeGreaterThanOrEqual(0.2);
});

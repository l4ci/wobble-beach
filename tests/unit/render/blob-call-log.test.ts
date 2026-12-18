import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { PALETTES, type ColorName } from '../../../src/data/colors';
import { drawBlob } from '../../../src/render/blob';
import { resolveSkin } from '../../../src/render/skins/registry';
import { mkBlob } from '../../../src/sim/blob';
import { recordingCanvas } from '../fx/recording-canvas';

/** Path2D that records its own construction, so the digest also covers band, gloss and texture paths. */
class LoggedPath {
  log: string[] = [];
  constructor() { return new Proxy(this, { get: (t, op: string) => op === 'log' || op === 'toJSON' ? t[op as 'log'] : (...a: number[]) => { t.log.push(`${op}(${a.map(v => v.toFixed(4)).join(',')})`); } }); }
  toJSON() { return this.log.join(';'); }
}
beforeAll(() => vi.stubGlobal('Path2D', LoggedPath));
afterAll(() => vi.unstubAllGlobals());

/** The 30 body colours that existed before the pattern layer (#1273). */
const PRE_PATTERN: readonly ColorName[] = [
  'Bordeaux', 'Rot', 'Koralle', 'Pfirsich', 'Orange', 'Braun', 'Sand', 'Gold', 'Senf', 'Gelb', 'Oliv', 'Limette', 'Grün', 'Dunkelgrün', 'Mint',
  'Türkis', 'Petrol', 'Hellblau', 'Blau', 'Navy', 'Lavendel', 'Lila', 'Beere', 'Magenta', 'Pink', 'Rosa', 'Weiß', 'Schneemann', 'Grau', 'Schwarz',
];
const STATES = [{ wob: 0, sway: 0, shrinkT: 0 }, { wob: 0.3, sway: 0, shrinkT: 0 }, { wob: -0.28, sway: 12, shrinkT: 0 }, { wob: 0, sway: -12, shrinkT: 55 }];

function log(name: ColorName): string {
  const palette = PALETTES[name], r = recordingCanvas();
  // The pinned log only contains the three contours shipped before patterns.
  for (const shape of ['plain', 'bumps', 'spiky']) for (const idx of [0, 1]) for (const colorEffects of [true, false]) for (const state of STATES) {
    const blob = mkBlob(150, palette.base, palette.shade, '');
    Object.assign(blob.cos, state);
    drawBlob(r.ctx, blob, idx, {
      palette, colorEffects, skin: resolveSkin({ id: shape, parts: [] }), face: 'neutral',
      shadow: null, frame: 0, phase: 'menu', look: { x: 200, y: 200 },
      ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
    });
  }
  return JSON.stringify(r.calls);
}

/** FNV-1a 32 bit: a short pin for a long call log. */
const digest = (s: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
};

// Pinned on de9cb87f8, before the pattern layer: plain, gold and snow bodies must draw exactly as before.
const PINNED = '39d26ced';

it('draws every pre-pattern colour with the same canvas calls as before the pattern layer', () => {
  expect(log('Orange')).toContain('ellipse(');   // band and gloss paths are part of the log
  expect(log('Gold')).toContain('addColorStop');
  const all = PRE_PATTERN.map(name => `${name}:${digest(log(name))}`).join(' ');
  expect(digest(all)).toBe(PINNED);
});

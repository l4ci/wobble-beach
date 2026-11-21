import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLOR_NAMES, PALETTES, PATTERN_IDS, texturedColor, type Palette } from '../../../src/data/colors';
import { drawBlob } from '../../../src/render/blob';
import { PATTERNS } from '../../../src/render/patterns';
import { resetPatternCache } from '../../../src/render/patterns/draw';
import { hash01, jitterGrid } from '../../../src/render/patterns/scatter';
import { patternSwatchCss } from '../../../src/render/patterns/swatch';
import { ell, path, poly, type PatternSpec } from '../../../src/render/patterns/types';
import { resolveSkin } from '../../../src/render/skins/registry';
import { mkBlob } from '../../../src/sim/blob';
import { recordingCanvas, type Call } from '../fx/recording-canvas';

class RecordedPath {
  ops: string[] = [];
  constructor(d?: string) { if (d) this.ops.push(`d:${d}`); }
  moveTo(...a: number[]) { this.ops.push(`M${a}`); }
  lineTo(...a: number[]) { this.ops.push(`L${a}`); }
  closePath() { this.ops.push('Z'); }
  ellipse(...a: number[]) { this.ops.push(`E${a}`); }
  addPath(p: RecordedPath) { this.ops.push(...p.ops); }
}
beforeAll(() => vi.stubGlobal('Path2D', RecordedPath));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => resetPatternCache());

const FIXTURE: PatternSpec = { layers: [
  { fill: '#111111', shade: '#000000', shapes: [ell(-20, -30, 5, 3, 0.4), poly(-10, -10, 0, -20, 10, -10)] },
  { fill: '#eeeeee', shade: '#cccccc', shapes: [path('M-20 -80L-15 -85L-10 -80Z')] },
] };
const GRADIENT: PatternSpec = { layers: [], gradient: { fill: [[0, '#ff0000'], [1, '#0000ff']], shade: [[0, '#aa0000'], [1, '#0000aa']] } };
const registry = PATTERNS as Record<string, PatternSpec>;
registry.fixture = FIXTURE; registry.gradient = GRADIENT;
const palette = (pattern: string): Palette => ({ ...PALETTES.Orange, base: '#123456', pattern: pattern as never });

function draw(p: Palette, idx = 0, colorEffects = true, sway = 0): Call[] {
  const r = recordingCanvas(), blob = mkBlob(100, p.base, p.shade, '');
  blob.cos.sway = sway;
  drawBlob(r.ctx, blob, idx, {
    palette: p, colorEffects, skin: resolveSkin({ id: 'bumps', parts: [] }), face: 'neutral',
    shadow: null, frame: 0, phase: 'menu', look: { x: 200, y: 200 },
    ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
  });
  return r.calls;
}
const patternFills = (calls: Call[]) => calls.filter(([op, p]) => op === 'fill' && p instanceof RecordedPath && p.ops.some(o => o.startsWith('d:M-20') || o.startsWith('M-15')));

describe('pattern layer', () => {
  it('has one spec per pattern id', () => {
    expect(Object.keys(PATTERNS).filter(k => k !== 'fixture' && k !== 'gradient').sort()).toEqual([...PATTERN_IDS].sort());
    for (const name of COLOR_NAMES) if (PALETTES[name].pattern) expect(texturedColor(name)).toBe(true);
  });

  it('fills the pattern inside the body clip, lit and then shaded, mirrored for side 1', () => {
    const calls = draw(palette('fixture'));
    const fills = patternFills(calls);
    expect(fills).toHaveLength(4);   // two layers, lit and shade
    const first = calls.indexOf(fills[0]!);
    expect(calls.slice(0, first).some(([op]) => op === 'clip')).toBe(true);
    expect(calls.slice(0, first).some(([op, ...a]) => op === 'scale' && a[0] === 1 && a[1] === 1)).toBe(true);
    const side1 = draw(palette('fixture'), 1);
    expect(side1.some(([op, ...a]) => op === 'scale' && a[0] === -1 && a[1] === 1)).toBe(true);
    // The pattern ends before the outline: the contour stroke stays on top
    expect(calls.map(([op]) => op).lastIndexOf('stroke')).toBeGreaterThan(calls.indexOf(fills[3]!));
  });

  it('shears with the lean and draws the same calls every time', () => {
    const lean = draw(palette('fixture'), 0, true, 12);
    const shear = lean.find(([op]) => op === 'transform');
    expect(shear?.[3]).toBeLessThan(0);   // ux / uy: positive lean over a negative head height
    expect(draw(palette('fixture'), 0, true, 12)).toEqual(lean);
  });

  it('uses flat #rrggbb fills only, and none in Purist mode', () => {
    for (const spec of Object.values(registry)) {
      for (const l of spec.layers) { expect(l.fill).toMatch(/^#[0-9a-f]{6}$/); expect(l.shade).toMatch(/^#[0-9a-f]{6}$/); }
      for (const [, c] of [...spec.gradient?.fill ?? [], ...spec.gradient?.shade ?? []]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
    const purist = draw(palette('fixture'), 0, false);
    expect(patternFills(purist)).toHaveLength(0);
    expect(purist.find(([op]) => op === 'fillStyle')?.[1]).toBe('#123456');
  });

  it('paints gradient skins with a body gradient and a shade-band gradient; Purist shows the base', () => {
    const calls = draw(palette('gradient'));
    expect(calls.filter(([op]) => op === 'createLinearGradient')).toHaveLength(2);
    expect(calls.some(([op, ...a]) => op === 'gradient-1.addColorStop' && a[1] === '#aa0000')).toBe(true);
    const purist = draw(palette('gradient'), 0, false);
    expect(purist.some(([op]) => op === 'createLinearGradient')).toBe(false);
  });

  it('builds the swatch from the same shapes, safe inside a double-quoted style attribute', () => {
    const css = patternSwatchCss(FIXTURE, '#123456');
    expect(css).toMatch(/^url\('data:image\/svg\+xml,.*'\) center \/ cover no-repeat, #123456$/);
    expect(css).not.toContain('"');
    expect(decodeURIComponent(css)).toContain('fill="#111111"');
    expect(patternSwatchCss(GRADIENT, '#123456')).toBe('linear-gradient(180deg, #ff0000 0%, #0000ff 100%)');
  });

  it('scatters from a fixed hash, without Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    const a = jitterGrid(7, 12, (x, y) => ell(x, y, 2));
    expect(jitterGrid(7, 12, (x, y) => ell(x, y, 2))).toEqual(a);
    expect(jitterGrid(8, 12, (x, y) => ell(x, y, 2))).not.toEqual(a);
    expect(spy).not.toHaveBeenCalled();
    for (let n = 0; n < 200; n++) { const v = hash01(3, n); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

import { BALL_STYLES } from '../../../src/render/ball-styles';
import { describe, expect, it } from 'vitest';
import { drawHUD, type HudScene } from '../../../src/render/hud';
import { daytimeLook } from '../../../src/render/daytime';
import { createHud } from '../../../src/game/hud-state';
import { newMatchState } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';

/** Observe actual drawHUD calls, including canonical color and visible non-color identifiers. */
function paint(history: [number, number][], maxSets = 3, predicted = false, displayNames: [string, string] = ['A', 'B'], sameColor = false) {
  const result = newMatchState([['#ef7600', '#fff'], ['#007bca', '#fff']], ['A', 'B']);
  result.phase = 'setend'; result.setScores = history;
  if (sameColor) { result.blobs[1].color = result.blobs[0].color; }
  const preview = structuredClone(result);
  if (predicted) { preview.setScores = [[15, 0]]; preview.blobs[0].color = '#bad'; preview.blobs[1].color = '#bad'; }
  const s: HudScene = { ballStyle: BALL_STYLES['ball:logo'],
    match: predicted ? preview : result, resultMatch: result,
    view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 800, y1: 600, dpr: 1 },
    rules: { mode: 'online', ballR: 14, sets: maxSets, twoHumans: true, levelName: '', level: 1 },
    hud: createHud(), names: displayNames, levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: seededRng(1),
  };
  const fills: string[] = [], texts: string[] = [], outlines: string[] = [];
  const ink: { text: string; x: number; y: number; font: string }[] = [];
  const ctx = new Proxy({ font: '', fillStyle: '', strokeStyle: '', measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16) }; },
    fill() { fills.push(this.fillStyle); }, stroke() { outlines.push(this.strokeStyle); },
    fillText(t: string, x: number, y: number) { texts.push(t); ink.push({ text: t, x, y, font: this.font }); },
  }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  drawHUD(ctx, s);
  return { fills, texts, outlines, ink };
}

describe('set diamonds in drawHUD', () => {
  it('preserves the existing name columns and fitting when adding participant identifiers', () => {
    const names: [string, string] = ['ABCDEFGHIJKLMNOPQRST', 'UVWXYZABCDEFGHIJKLMN'];
    const nameInk = (sets: number) => paint([], sets, false, names).ink.filter(p => /[A-Z]{5}/.test(p.text));
    expect(nameInk(3)).toEqual(nameInk(1));
  });

  it('keeps unplayed outlines distinguishable against the deep-night sky', () => {
    const luminance = (hex: string) => {
      const raw = hex.slice(1), full = raw.length === 3 ? [...raw].map(c => c + c).join('') : raw;
      const rgb = full.match(/../g)!.map(v => parseInt(v, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    };
    const background = luminance(daytimeLook('deepnight').sky[0][1]);
    const contrasts = paint([]).outlines.map(color => {
      const foreground = luminance(color);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
    console.log(`unplayed deep-night contrast: ${Math.min(...contrasts).toFixed(3)}:1`);
    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(3);
  });

  it.each([0, 1, 2, 3])('paints all three slots with %i completed sets, preserving order', n => {
    const history: [number, number][] = [[15, 7], [8, 15], [16, 14]];
    const { fills, outlines, texts } = paint(history.slice(0, n));
    expect(outlines).toHaveLength(3);
    expect(fills).toEqual(['#ef7600', '#007bca', '#ef7600'].slice(0, n));
    // Different colors: no digits in diamonds, no name badges (#339).
    expect(texts.filter(t => t === '1' || t === '2')).toEqual([]);
  });
  it.each([0, 1, 2, 3])('same colors: digits and badges appear with %i completed sets', n => {
    const history: [number, number][] = [[15, 7], [8, 15], [16, 14]];
    const { texts } = paint(history.slice(0, n), 3, false, ['A', 'B'], true);
    expect(texts.filter(t => t === '1' || t === '2')).toEqual([...['1', '2', '1'].slice(0, n), '1', '2']);
  });
  it('same colors in a single-set match show no badges', () => {
    expect(paint([[15, 4]], 1, false, ['A', 'B'], true).texts.filter(t => t === '1' || t === '2')).toEqual([]);
  });
  it('keeps the empty tail on straight-set finishes and resets on rematch', () => {
    expect(paint([[15, 0], [15, 4]]).outlines).toHaveLength(3);
    expect(paint([]).fills).toEqual([]);
  });
  it('uses confirmed winners and colors, never the guest local side or predicted preview', () => {
    expect(paint([[2, 15]], 3, true).fills).toEqual(['#007bca']);
  });
  it('shows no row or participant badges for single sets', () => {
    const p = paint([[15, 4]], 1);
    expect(p.outlines).toHaveLength(0);
    expect(p.texts.filter(t => t === '1' || t === '2')).toEqual([]);
  });
  it('supports all five slots and does not assign ties', () => {
    const p = paint([[15, 7], [8, 15], [15, 6], [4, 15], [17, 15]], 5);
    expect(p.outlines).toHaveLength(5);
    expect(p.fills).toEqual(['#ef7600', '#007bca', '#ef7600', '#007bca', '#ef7600']);
    expect(paint([[15, 15]]).fills).toEqual([]);
  });
});

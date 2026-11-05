import { describe, expect, it } from 'vitest';
import { hudMetrics, isCompactDesktop, type HudCapabilities } from '../../../src/render/hud-layout';
import { LABEL_LINE_H } from '../../../src/render/text';
import { reasonY } from '../../../src/render/hud';

const desktop: HudCapabilities = { width: 1280, height: 800, finePointer: true, hover: true, anyCoarsePointer: false, maxTouchPoints: 0 };

describe('isCompactDesktop: capability matrix (#280)', () => {
  it.each([
    ['1280x800 mouse', desktop, true],
    ['1920x1080 mouse', { ...desktop, width: 1920, height: 1080 }, true],
    ['844x390 phone landscape', { ...desktop, width: 844, height: 390, finePointer: false, hover: false, anyCoarsePointer: true, maxTouchPoints: 5 }, false],
    ['932x430 phone with external mouse', { ...desktop, width: 932, height: 430, anyCoarsePointer: true, maxTouchPoints: 5 }, false],
    ['1366x768 touch laptop', { ...desktop, width: 1366, height: 768, anyCoarsePointer: true, maxTouchPoints: 10 }, false],
    ['1024x768 tablet', { ...desktop, width: 1024, height: 768, finePointer: false, hover: false, anyCoarsePointer: true, maxTouchPoints: 5 }, false],
    ['1280x500 short window', { ...desktop, height: 500 }, false],
    ['800x700 narrow window', { ...desktop, width: 800, height: 700 }, false],
    ['touch points without media match', { ...desktop, maxTouchPoints: 2 }, false],
    ['unknown input', {}, false],
  ] as [string, Partial<HudCapabilities>, boolean][])('%s -> %s', (_n, caps, expected) => {
    expect(isCompactDesktop(caps)).toBe(expected);
  });
});

describe('hudMetrics: preserved mobile geometry', () => {
  it('full layout keeps every legacy value', () => {
    expect(hudMetrics(false)).toEqual({
      scoreSize: 50, pulseY: 24, nameY: 54, nameMaxW: 104, lineH: 17,
      label: { start: 17, min: 12, wrapStart: 15, wrapMin: 10, lineH: 17 }, reasonGap: 9,
    });
  });
  it('compact desktop is smaller on score and names, same columns', () => {
    const c = hudMetrics(true), f = hudMetrics(false);
    expect(c.scoreSize).toBeLessThan(f.scoreSize);
    expect(c.label.start).toBeLessThan(f.label.start);
    expect(c.nameMaxW).toBe(f.nameMaxW);
  });
  it('reasonY: full single line stays 80, compact is higher up', () => {
    expect(reasonY(LABEL_LINE_H)).toBe(80);
    expect(reasonY(hudMetrics(true).lineH, hudMetrics(true))).toBeLessThan(80);
  });
});

import { drawHUD, type HudScene } from '../../../src/render/hud';
import { createHud } from '../../../src/game/hud-state';
import { newMatchState } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';

function sizes(compactDesktop: boolean | undefined, name = 'VOLKER'): { score: number; name: number } {
  const match = newMatchState([['#ef7600', '#fff'], ['#007bca', '#fff']], ['A', 'B']);
  match.phase = 'play'; match.score = [12, 3];
  const s: HudScene = {
    match, view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 800, y1: 600, dpr: 1 },
    rules: { mode: '2p', ballR: 14, sets: 1, twoHumans: true, levelName: '', level: 1 },
    hud: createHud(), names: [name, 'B'], levels: [null, null], countries: [null, null], showLevel: false, streak: undefined, rng: seededRng(1), compactDesktop,
  };
  const out = { score: 0, name: 0 };
  const ctx = new Proxy({ font: '', fillStyle: '', measureText(t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16) }; },
    fillText(t: string) { const size = parseFloat(this.font); if (t === '12') out.score = size; if (t.toUpperCase().includes(name.toUpperCase())) out.name = size; },
  }, { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
  drawHUD(ctx, s);
  return out;
}

describe('drawHUD: desktop only (#280)', () => {
  it('default and mobile keep 50px score and 17px names', () => {
    expect(sizes(undefined)).toEqual({ score: 50, name: 17 });
    expect(sizes(false)).toEqual({ score: 50, name: 17 });
  });
  it('compact desktop draws smaller score and names', () => {
    const c = sizes(true);
    expect(c.score).toBeLessThan(50);
    expect(c.name).toBeLessThan(17);
    expect(c.score).toBeGreaterThanOrEqual(40);
  });
});

import { BALL_STYLES } from '../../../src/render/ball-styles';
import { describe, expect, it } from 'vitest';
import { hudMetrics, hudSize, type HudSize, isCompactDesktop, isPhone, type HudCapabilities } from '../../../src/render/hud-layout';
import { LABEL_LINE_H, drawFittedLabel } from '../../../src/render/text';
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
    expect(hudMetrics('full')).toEqual({
      scoreSize: 50, pulseY: 24, nameY: 54, nameMaxW: 104, lineH: 17,
      label: { start: 17, min: 12, wrapStart: 15, wrapMin: 10, lineH: 17 }, reasonGap: 9,
    });
  });
  it('compact desktop is smaller on score and names, same columns', () => {
    const c = hudMetrics('compact'), f = hudMetrics('full');
    expect(c.scoreSize).toBeLessThan(f.scoreSize);
    expect(c.label.start).toBeLessThan(f.label.start);
    expect(c.nameMaxW).toBe(f.nameMaxW);
  });
  it('reasonY: full single line stays 80, compact is higher up', () => {
    expect(reasonY(LABEL_LINE_H)).toBe(80);
    expect(reasonY(hudMetrics('compact').lineH, hudMetrics('compact'))).toBeLessThan(80);
  });
});

import { drawHUD, type HudScene } from '../../../src/render/hud';
import { createHud } from '../../../src/game/hud-state';
import { newMatchState } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';

function sizes(hudSize: HudSize | undefined, name = 'VOLKER'): { score: number; name: number } {
  const match = newMatchState([['#ef7600', '#fff'], ['#007bca', '#fff']], ['A', 'B']);
  match.phase = 'play'; match.score = [12, 3];
  const s: HudScene = { ballStyle: BALL_STYLES['ball:logo'],
    match, view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 800, y1: 600, dpr: 1 },
    rules: { mode: '2p', ballR: 14, sets: 1, twoHumans: true, levelName: '', level: 1 },
    hud: createHud(), names: [name, 'B'], levels: [null, null], countries: [null, null], showLevel: false, streak: undefined, rng: seededRng(1), hudSize,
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
    expect(sizes('full')).toEqual({ score: 50, name: 17 });
  });
  it('compact desktop draws smaller score and names', () => {
    const c = sizes('compact');
    expect(c.score).toBeLessThan(50);
    expect(c.name).toBeLessThan(17);
    expect(c.score).toBeGreaterThanOrEqual(40);
  });
});

const phone: HudCapabilities = { width: 390, height: 844, finePointer: false, hover: false, anyCoarsePointer: true, maxTouchPoints: 5 };

describe('isPhone: capability matrix (#579)', () => {
  it.each([
    ['390x844 phone portrait', phone, true],
    ['844x390 phone landscape', { ...phone, width: 844, height: 390 }, true],
    ['599x900 largest phone short side', { ...phone, width: 599, height: 900 }, true],
    ['768x1024 tablet portrait', { ...phone, width: 768, height: 1024 }, false],
    ['1024x768 tablet', { ...phone, width: 1024, height: 768 }, false],
    ['1366x768 touch laptop', { ...phone, width: 1366, height: 768, finePointer: true, hover: true }, false],
    ['390x844 without touch', { ...phone, anyCoarsePointer: false, maxTouchPoints: 0 }, false],
    ['small desktop window with mouse', { ...phone, width: 500, height: 500, finePointer: true, hover: true, anyCoarsePointer: false, maxTouchPoints: 0 }, false],
    ['unknown input', {}, false],
    ['size only', { width: 390, height: 844 }, false],
  ] as [string, Partial<HudCapabilities>, boolean][])('%s -> %s', (_n, caps, expected) => {
    expect(isPhone(caps)).toBe(expected);
  });
  it('hudSize picks one class; unknown falls back to full', () => {
    expect(hudSize(phone)).toBe('phone');
    expect(hudSize(desktop)).toBe('compact');
    expect(hudSize({ ...phone, width: 768, height: 1024 })).toBe('full');
    expect(hudSize({})).toBe('full');
  });
});

describe('hudMetrics: phone (#579)', () => {
  it('score about 15% smaller, names about 20% larger, columns unchanged', () => {
    const p = hudMetrics('phone'), f = hudMetrics('full');
    expect(p.scoreSize).toBe(42);
    expect(p.label.start).toBe(20);
    expect(p.nameMaxW).toBe(f.nameMaxW);
  });
  it('reasonY sits below the larger names and the shifted anchors keep the score clear', () => {
    const p = hudMetrics('phone');
    expect(reasonY(p.lineH, p)).toBeGreaterThanOrEqual(p.nameY + p.label.start);
    expect(p.nameY).toBeGreaterThanOrEqual(p.scoreSize);
  });
  it('drawHUD draws 42px score and 20px names on phone', () => {
    expect(sizes('phone')).toEqual({ score: 42, name: 20 });
  });
  it('a long label wraps to two lines at most and reasonY clears them', () => {
    const p = hudMetrics('phone');
    const ctx = new Proxy({ font: '', fillStyle: '#fff', measureText(t: string) { return { width: t.length * 0.5 * (parseFloat(this.font) || 16) }; } },
      { get(target, key) { return Reflect.get(target, key) ?? (() => {}); } }) as unknown as CanvasRenderingContext2D;
    const h = drawFittedLabel(ctx, 'Alexander Maximilian (Lv 12)', 0, p.nameY, p.nameMaxW, p.label);
    expect(h).toBeLessThanOrEqual(2 * p.label.wrapStart + 2);
    expect(reasonY(h, p)).toBeGreaterThanOrEqual(p.nameY + h);
  });
});

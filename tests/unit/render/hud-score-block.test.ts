import { describe, expect, it } from 'vitest';
import { scoreBlockBox, scoreBlockRows } from '../../../src/render/hud';
import type { View } from '../../../src/render/view';

/** The letterbox fit `setFit` computes for a window, as a plain view. */
function fit(vw: number, vh: number): View {
  const s = Math.min(vw / 800, vh / 600), ox = (vw - 800 * s) / 2, oy = (vh - 600 * s) / 2;
  return { s, ox, oy, dpr: 1, x0: -ox / s, x1: (vw - ox) / s, y0: -oy / s, y1: (vh - oy) / s };
}

describe('scoreBlockBox (#1719)', () => {
  it('a landscape phone: the block is centred over the court, the corners beside it stay free', () => {
    const box = scoreBlockBox(fit(844, 390), 'phone', 1);
    // s = 0.65, the court from x 162; the block is 2 × 130 HUD units wide at k = 1, the score top at 48 HUD units.
    expect(box.left).toBeCloseTo(162 + (400 - 130) * 0.65, 5);
    expect(box.right).toBeCloseTo(844 - box.left, 5);
    expect(box.top).toBeCloseTo(48 * 0.65, 5);
    // Names on two lines and the reason line under them: nameY 46 + 2 × 20 + gap 9 + 16.
    expect(box.bottom).toBeCloseTo((48 + 46 + 40 + 9 + 16) * 0.65, 5);
  });
  it('a portrait phone: the sky above the court grows the block to nearly the full width', () => {
    const v = fit(320, 568), box = scoreBlockBox(v, 'phone', 1);
    expect(box.left).toBeLessThan(80);
    expect(box.bottom).toBeLessThan(v.oy);        // still above the court
  });
  it('moves down with the score when the set row meets the toolbar', () => {
    const v = fit(320, 568), toolbar = { x: 0, y: 0, right: 320, bottom: 60 };
    const free = scoreBlockBox(v, 'phone', 3), pushed = scoreBlockBox(v, 'phone', 3, toolbar);
    expect(pushed.top).toBeGreaterThanOrEqual(toolbar.bottom + 8 - 1);
    expect(pushed.bottom - pushed.top).toBeCloseTo(free.bottom - free.top, 5);
  });
});

describe('score block under the performance overlay (#3068)', () => {
  const SIZES = [[320, 568], [390, 844], [568, 320], [844, 390], [1280, 800]] as const;
  it('starts under the line on every size, with and without a set row, as one piece', () => {
    for (const [w, h] of SIZES) for (const sets of [1, 3, 5]) for (const line of [20, 63]) {
      const v = fit(w, h), box = scoreBlockBox(v, 'phone', sets, undefined, false, line), free = scoreBlockBox(v, 'phone', sets);
      expect(box.top, `${w}x${h}, ${sets} sets, line ${line}`).toBeGreaterThan(line);
      expect(scoreBlockRows(v, 'phone', sets, undefined, false, line)[0]!.top).toBeCloseTo(box.top, 5);
      expect(box.bottom - free.bottom, 'no further than the line needs').toBeLessThanOrEqual(Math.max(0, line + 4 - free.top) + 1e-6);
      expect([box.left, box.right]).toEqual([free.left, free.right]);
    }
  });
  it('stays where it is without a line, and where the line has room above it', () => {
    for (const [w, h] of SIZES) for (const sets of [1, 3]) expect(scoreBlockBox(fit(w, h), 'phone', sets, undefined, false, 0)).toEqual(scoreBlockBox(fit(w, h), 'phone', sets));
    expect(scoreBlockBox(fit(1280, 800), 'compact', 1, undefined, false, 20)).toEqual(scoreBlockBox(fit(1280, 800), 'compact', 1));
  });
  it('still clears the toolbar when the line pushes the set row into it', () => {
    const toolbar = { x: 0, y: 47, right: 320, bottom: 83 }, box = scoreBlockBox(fit(320, 568), 'phone', 3, toolbar, false, 63);
    expect(box.top).toBeGreaterThan(toolbar.bottom);
  });
});

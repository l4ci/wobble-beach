import { describe, expect, it } from 'vitest';
import { UI_SCALE_CAP, uiScale } from '../../../src/config/ui-scale';

describe('menu UI factor (#2584)', () => {
  it('is 1 where the court fit is 1 or less', () => {
    for (const [w, h] of [[320, 568], [390, 844], [844, 390], [800, 600], [1, 1]]) expect(uiScale(w, h)).toBe(1);
  });
  it('follows the table values: 1280x800, 1920x1080, 2560x1440 (damping 0.6, cap 1.8)', () => {
    expect(uiScale(1280, 800)).toBeCloseTo(1.2, 2);
    expect(uiScale(1920, 1080)).toBeCloseTo(1.48, 2);
    expect(uiScale(2560, 1440)).toBe(UI_SCALE_CAP);
  });
  it('depends on height too: a wide, low window gets 1', () => {
    expect(uiScale(1920, 600)).toBe(1);
    expect(uiScale(1920, 500)).toBe(1);
  });
  it('never exceeds the cap, and never goes below 1', () => {
    expect(uiScale(3840, 2160)).toBe(UI_SCALE_CAP);
    expect(uiScale(7680, 4320)).toBe(UI_SCALE_CAP);
    expect(uiScale(0, 0)).toBe(1);
    expect(uiScale(NaN, 800)).toBe(1);
  });
  it('grows without a jump', () => {
    let last = 1;
    for (let w = 800; w <= 3000; w += 10) { const k = uiScale(w, w * 0.6); expect(k).toBeGreaterThanOrEqual(last); expect(k - last).toBeLessThan(0.05); last = k; }
  });
});

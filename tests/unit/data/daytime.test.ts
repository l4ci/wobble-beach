import { describe, expect, it } from 'vitest';
import { DAYTIMES, pickDaytime } from '../../../src/data/daytime';
import { seededRng } from '../../../src/sim/rng';

describe('pickDaytime', () => {
  it('kennt sechs Tageszeiten in Tagesreihenfolge', () => {
    expect(DAYTIMES).toEqual(['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight']);
  });
  it('bildet den Rng-Wert auf Sechzehntel ab: je 3/16 Tag, je 1/8 Nacht', () => {
    const at = (v: number) => pickDaytime({ next: () => v });
    expect([0, 2.9 / 16].map(at)).toEqual(['dawn', 'dawn']);
    expect([3 / 16, 5.9 / 16].map(at)).toEqual(['noon', 'noon']);
    expect([6 / 16, 8.9 / 16].map(at)).toEqual(['afternoon', 'afternoon']);
    expect([9 / 16, 11.9 / 16].map(at)).toEqual(['dusk', 'dusk']);
    expect([12 / 16, 13.9 / 16].map(at)).toEqual(['night', 'night']);
    expect([14 / 16, 0.999999].map(at)).toEqual(['deepnight', 'deepnight']);
  });
  it('liefert bei vielen Zügen etwa 1/4 Nacht', () => {
    const rng = seededRng(7), n = 20000, counts: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const d = pickDaytime(rng); counts[d] = (counts[d] ?? 0) + 1; }
    const night = (counts.night + counts.deepnight) / n;
    expect(night).toBeGreaterThan(0.23); expect(night).toBeLessThan(0.27);
    for (const d of ['dawn', 'noon', 'afternoon', 'dusk']) expect(counts[d] / n).toBeGreaterThan(0.17);
  });
  it('zieht genau einen Rng-Wert', () => {
    let calls = 0; pickDaytime({ next: () => { calls++; return 0.3; } });
    expect(calls).toBe(1);
  });
});

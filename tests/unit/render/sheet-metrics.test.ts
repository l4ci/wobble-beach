import { describe, expect, it } from 'vitest';
import * as fit from '../../../src/render/skins/fit';

function raster(count: number, opaque: number, rgb = [10, 20, 30]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(count * 4);
  for (let p = 0; p < count; p++) pixels.set([...rgb, p < opaque ? 255 : 0], p * 4);
  return pixels;
}

describe('mirrorMetric', () => {
  it.each([2, 3, 4])('uses XOR/union and rejects >=3%% (%i mismatches)', (difference) => {
    const result = fit.mirrorMetric(raster(100, 100), raster(100, 100 - difference));
    expect(result).toEqual({ xorPixels: difference, unionPixels: 100, fraction: difference / 100 });
    expect(fit.mirrorFails(result.fraction)).toBe(difference >= 3);
  });

  it('counts occupancy regardless of RGB and excludes alpha exactly 40', () => {
    const right = raster(3, 1);
    const left = raster(3, 2, [240, 240, 240]);
    right[7] = 40;
    right[11] = 41;
    expect(fit.mirrorMetric(right, left)).toEqual({ xorPixels: 2, unionPixels: 3, fraction: 2 / 3 });
  });
});

describe('colorChangeMetric', () => {
  it.each([29, 30, 31])('uses the base pixel denominator and rejects <=30%% (%i changed)', (changed) => {
    const base = raster(200, 100);
    const variant = raster(200, 200);
    for (let p = 0; p < changed; p++) variant[p * 4] += 31;
    const result = fit.colorChangeMetric(base, variant);
    expect(result).toEqual({ changedPixels: changed, basePixels: 100, fraction: changed / 100 });
    expect(fit.colorChangeFails(result.fraction)).toBe(changed <= 30);
  });

  it('uses RGB L1 strictly above 30 and base alpha strictly above 40', () => {
    const base = raster(5, 5);
    const variant = raster(5, 5);
    variant.set([20, 30, 40, 255], 0); // L1 = 30: unchanged.
    variant.set([20, 30, 41, 255], 4); // L1 = 31: changed.
    base[11] = 40;
    variant.set([255, 255, 255, 255], 8); // Outside base mask.
    base[15] = 41;
    variant[12] += 31;
    variant[19] = 41; // Alpha change alone does not count.
    expect(fit.colorChangeMetric(base, variant)).toEqual({ changedPixels: 2, basePixels: 4, fraction: .5 });
  });
});

describe('overlapMetric', () => {
  it.each([1, 2, 3])('uses reference area and rejects only >2%% (%i intersections)', (intersection) => {
    const result = fit.overlapMetric(raster(200, intersection), raster(200, 100));
    expect(result).toEqual({ intersectionPixels: intersection, referencePixels: 100, fraction: intersection / 100 });
    expect(fit.faceOverlapFails(result.fraction)).toBe(intersection > 2);
  });

  it('applies alpha >40 on both masks and permits a fully hidden subject', () => {
    const subject = raster(4, 4);
    const reference = raster(4, 4);
    subject[3] = 40;
    subject[7] = 41;
    reference[11] = 40;
    reference[15] = 41;
    expect(fit.overlapMetric(subject, reference)).toEqual({ intersectionPixels: 2, referencePixels: 3, fraction: 2 / 3 });
    expect(fit.overlapMetric(raster(4, 0), reference)).toEqual({ intersectionPixels: 0, referencePixels: 3, fraction: 0 });
  });
});

describe('invalid rasters', () => {
  it.each(['mirrorMetric', 'colorChangeMetric'] as const)('%s rejects either empty mask, including alpha 40', (metric) => {
    const empty = raster(2, 0);
    empty[3] = 40;
    const full = raster(2, 2);
    expect(() => fit[metric](empty, full)).toThrow(/empty/i);
    expect(() => fit[metric](full, empty)).toThrow(/empty/i);
  });

  it('rejects an empty overlap reference', () => {
    expect(() => fit.overlapMetric(raster(2, 2), raster(2, 0))).toThrow(/empty/i);
  });

  it.each(['mirrorMetric', 'colorChangeMetric', 'overlapMetric'] as const)('%s requires matching RGBA buffers', (metric) => {
    expect(() => fit[metric](raster(2, 2), raster(1, 1))).toThrow(/same.*length/i);
    expect(() => fit[metric](new Uint8ClampedArray(5), new Uint8ClampedArray(5))).toThrow(/RGBA/i);
    expect(() => fit[metric](new Uint8ClampedArray(), new Uint8ClampedArray())).toThrow(/empty/i);
  });
});

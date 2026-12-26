import { describe, expect, it } from 'vitest';
import { LATENCY_PROFILES, measureLatency } from './latency-measurement';

describe('prediction at high and rising RTT (#1880)', () => {
  it('does not report corrections when the input delay covers latency', () => {
    const result = measureLatency(LATENCY_PROFILES[1], 600);
    expect(result.results.every(p => p.corrections === 0 && p.stalls === 0)).toBe(true);
    expect(result.largestCorrectionPx).toBe(0);
  });

  it('does not count ordinary movement as correction distance', () => {
    const result = measureLatency(LATENCY_PROFILES[3], 600, true);
    expect(result.results.every(p => p.ticks > 500 && p.maxProvisionalTicks > 0)).toBe(true);
    expect(result.largestCorrectionPx).toBe(0);
    expect(result.correctionsPerMinute).toBe(0);
    expect(result.drained).toBe(true);
  });

  it('fails as soon as the peers desync', () => {
    expect(() => measureLatency(LATENCY_PROFILES[0], 600, false, [1, 2])).toThrow(/desync at \d+/);
  });

  for (const profile of LATENCY_PROFILES) {
    it(`measures ${profile.name} for one minute`, () => {
      const result = measureLatency(profile);
      console.info(`[#1880] ${JSON.stringify(result)}`);
      expect(result.common).toBeGreaterThan(3000);
      expect(result.checksums[0]).toBeDefined();
      expect(result.checksums[0]).toBe(result.checksums[1]);
      expect(result.results.every(p => !p.over)).toBe(true);
      expect(result.drained).toBe(true);
      expect(result.results.every(p => p.maxProvisionalTicks <= 8)).toBe(true);
      expect(result.stalls).toBe(0);
      expect(result.results.every(p => p.waitMs === 0)).toBe(true);
      if (profile.initialRtt >= 200 || profile.name.includes('to')) {
        expect(result.correctionsPerMinute).toBeGreaterThan(0);
        expect(result.largestCorrectionPx).toBeGreaterThan(0);
      }
    });
  }
});

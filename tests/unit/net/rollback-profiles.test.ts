import { expect, it } from 'vitest';
import { runProfile, type Profile } from '../../engines/rollback-profile';
for (const speed of [.75, 1, 1.25, 1.5]) for (const profile of ['P0', 'P1', 'P2', 'P3', 'P4'] as Profile[]) {
  it(`260 ${profile} at ${speed}: bounded presentation and actual replay convergence`, () => {
    const r = runProfile(profile, speed);
    expect(r.ticks).toBeGreaterThanOrEqual(1000);
    expect(r.maxLead).toBeLessThanOrEqual(8);
    expect(r.sums).toEqual(r.replaySums); expect(r.sums[0]).toBe(r.sums[1]);
    expect(r.states).not.toContain('desync');
    if (profile === 'P0' || profile === 'P1') {
      expect(r.stalls).toEqual([0, 0]);
      for (const ms of r.reactionMs) expect(ms).toBeLessThanOrEqual((r.delay + 1) * r.tickMs);
    }
    if (profile === 'P2') { expect(r.maxLead).toBe(8); expect(r.waitPhases).toEqual([1, 1]); }
    if (profile === 'P4') expect(r.stats[0]?.maxFrameGapMs).toBeGreaterThanOrEqual(250);
    for (const s of r.stats) { expect(s?.maxConfirmedSteps).toBeLessThanOrEqual(9); expect(s?.maxPreviewSteps).toBeLessThanOrEqual(8); expect(s?.maxProvisionalTicks).toBeLessThanOrEqual(8); }
  });
}

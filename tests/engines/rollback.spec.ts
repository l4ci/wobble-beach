import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { runProfile, correctionFixtures, type Profile } from './rollback-profile';
const HARNESS = '/tests/visual/__out__/engines/index.html';
test('260 rollback profiles and contact/RNG corrections agree with Node', async ({ page, browserName }, info) => {
  test.setTimeout(120_000);
  await page.goto(HARNESS);
  const metrics: unknown[] = [];
  for (const speed of [.75, 1, 1.25, 1.5]) for (const profile of ['P0', 'P1', 'P2', 'P3', 'P4'] as Profile[]) {
    const node = runProfile(profile, speed);
    const r = await page.evaluate(({ profile, speed }) => window.__wbRollback(profile, speed), { profile, speed });
    expect(r.sums).toEqual(node.sums); expect(r.sums).toEqual(r.replaySums); expect(r.sums[0]).toBe(r.sums[1]);
    expect(r.maxLead).toBeLessThanOrEqual(8); expect(r.ticks).toBeGreaterThanOrEqual(1000);
    if (profile === 'P0' || profile === 'P1') { expect(r.stalls).toEqual([0, 0]); for (const ms of r.reactionMs) expect(ms).toBeLessThanOrEqual((r.delay + 1) * r.tickMs); }
    if (profile === 'P2') expect(r.waitPhases).toEqual([1, 1]);
    const sorted = r.durations.sort((a, b) => a - b), percentile = (q: number) => sorted[Math.floor((sorted.length - 1) * q)]!;
    metrics.push({ profile, speed, delay: r.delay, stalls: r.stalls, reactionMs: r.reactionMs, maxLead: r.maxLead,
      maxConfirmedSteps: Math.max(...r.stats.map(s => s!.maxConfirmedSteps)), maxPreviewSteps: Math.max(...r.stats.map(s => s!.maxPreviewSteps)), maxProvisionalTicks: Math.max(...r.stats.map(s => s!.maxProvisionalTicks)),
      p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) });
  }
  const corrections = await page.evaluate(() => window.__wbCorrections());
  expect(corrections).toEqual(correctionFixtures());
  for (const c of corrections) {
    expect(c.sum).toBe(c.replay); expect(c.rng).toBe(c.refRng);
    if (c.kind === 'contact') { expect(c.predictedHit).toBe(-1); expect(c.events).toContain('hit'); }
    if (c.kind === 'net' || c.kind === 'wall') expect(c.events).toContain(c.kind);
    if (c.kind === 'rng-transition') expect(c.rng).not.toBe(c.initialRng);
  }
  const baseline: unknown[] = [];
  if (process.env.ROLLBACK_BASELINE === '1') {
    await page.goto('/tests/visual/__out__/rollback-baseline/index.html');
    for (const speed of [.75, 1, 1.25, 1.5]) for (const profile of ['P0', 'P1', 'P2', 'P3', 'P4'] as Profile[]) {
      const r = await page.evaluate(({ profile, speed }) => window.__wbRollback(profile, speed), { profile, speed });
      expect(r.sums).toEqual(r.replaySums);
      const sorted = r.durations.sort((a, b) => a - b), percentile = (q: number) => sorted[Math.floor((sorted.length - 1) * q)]!;
      baseline.push({ profile, speed, delay: r.delay, stalls: r.stalls, reactionMs: r.reactionMs, maxLead: r.maxLead, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) });
    }
  }
  const report = { baseline, browser: browserName, machine: { cpu: cpus()[0]?.model, platform: platform(), release: release() }, metrics };
  writeFileSync(info.outputPath('rollback-performance.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
});

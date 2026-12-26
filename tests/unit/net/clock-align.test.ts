import { describe, expect, it } from 'vitest';
import type { ExperienceScenario } from '../../engines/online-experience';
import { createClockAlign, SLOWDOWN, startDelayMs } from '../../../src/net/clock-align';
import { modelExperience, type ModelOptions } from './experience-model';

/**
 * #2925: the host begins when it sends `start`, the guest when that message arrives, so the host leads for the whole match and only
 * the host has to guess. Unlike `experience.test.ts`, both sides start apart here, as in the game.
 */
const link = (rttMs: number): ExperienceScenario => ({ name: `${rttMs} ms`, oneWayMs: [rttMs / 2, rttMs / 2], burstsMs: [], hitchesMs: [] });
/** Screens refresh at different moments and the finger meets the ball elsewhere in each run. */
const RUNS = Array.from({ length: 6 }, (_, i) => ({ phase: i * 63, screenOffsetMs: i * (1000 / 60) / 6 }));
const JITTER_MS = 5;
/** Play per run: short enough for the unit tests of a busy machine; the table of the PR takes a minute and all six. */
const GATE_SECONDS = 6;

function pooled(rttMs: number, align: boolean, turbo = false, options: ModelOptions = {}) {
  const runs = (options.seconds === 60 ? RUNS : RUNS.filter((_, i) => i % 2 === 0)).map(run => modelExperience(link(rttMs), turbo, { apart: true, finger: true, jitterMs: JITTER_MS, seconds: GATE_SECONDS, ...run, ...options, align }));
  const sides = ([0, 1] as const).map(side => {
    const of = runs.map(r => r.results[side]!), minutes = runs.length * (options.seconds ?? GATE_SECONDS) / 60;
    const perMinute = (n: number) => +(n / minutes).toFixed(1);
    return {
      corrections: perMinute(of.reduce((n, r) => n + r.net.corrections, 0)),
      drawn: perMinute(of.reduce((n, r) => n + r.corrections, 0)),
      jumps: perMinute(of.reduce((n, r) => n + r.playerPx.filter(px => px > 30).length, 0)),
      frozenMs: perMinute(of.reduce((n, r) => n + r.stallMs.reduce((a, b) => a + b, 0), 0)),
      worstInputMs: Math.round(Math.max(...of.flatMap(r => r.inputMs))),
    };
  });
  return { runs, host: sides[0]!, guest: sides[1]!, sum: sides[0]!.corrections + sides[1]!.corrections };
}

describe('both sides in step (#2925), model that starts them apart', () => {
  it('without alignment only the host has to correct its picture', () => {
    const { host, guest } = pooled(100, false);
    expect(host.corrections).toBeGreaterThan(500);
    expect(guest.corrections).toBe(0);
  });

  for (const rtt of [80, 100, 120]) it(`at ${rtt} ms both sides together correct at least 40 % less, with no more jumps on either side`, () => {
    const before = pooled(rtt, false), after = pooled(rtt, true);
    expect(after.sum).toBeLessThanOrEqual(before.sum * 0.6);
    for (const side of ['host', 'guest'] as const) expect(after[side].jumps).toBeLessThanOrEqual(before[side].jumps);
  });

  it('at 50 ms neither side jumps or freezes more than before', () => {
    const before = pooled(50, false), after = pooled(50, true);
    expect(after.sum).toBeLessThan(before.sum);
    for (const side of ['host', 'guest'] as const) {
      expect(after[side].jumps).toBeLessThanOrEqual(before[side].jumps);
      expect(after[side].frozenMs).toBeLessThanOrEqual(before[side].frozenMs);
    }
  });

  // Turbo at 100 ms: four shorter ticks cover less time, and in step the guest would get jumps it does not have today.
  it.each([[200, false], [200, true], [100, true]])('at %i ms, Turbo %s, it stays off: every figure is the one of today', (rtt, turbo) => {
    const before = pooled(rtt, false, turbo, { seconds: 3 }), after = pooled(rtt, true, turbo, { seconds: 3 });
    expect([after.host, after.guest]).toEqual([before.host, before.guest]);
  });

  it('a guest that begins a quarter of a second late is caught without a dropped or doubled tick, on either side', () => {
    const run = modelExperience(link(100), false, { apart: true, finger: true, jitterMs: JITTER_MS, guestLateMs: 250, align: true, seconds: 15 });
    expect(run.cadence.map(c => c.slowest)).toEqual([1 - SLOWDOWN, 1]);   // only the leading side runs slower
    for (const c of run.cadence) expect([c.mostPerFrame, c.longestGapFrames <= 2]).toEqual([1, true]);
    expect(Math.abs(run.ticksApart)).toBeLessThanOrEqual(1);
    expect(run.checkpoint.sums[0]).toBeDefined();
    expect(run.checkpoint.sums[0]).toBe(run.checkpoint.sums[1]);
  });

  it('switched off in a running match, nobody runs slower any more', () => {
    const late = { apart: true, finger: true, guestLateMs: 250, align: true, seconds: 10 };
    expect(Math.abs(modelExperience(link(100), false, late).ticksApart)).toBeLessThanOrEqual(1);
    expect(modelExperience(link(100), false, { ...late, alignOffAtMs: 1000 }).ticksApart).toBeGreaterThan(5);
  });

  // The figures of the PR table: WB_EXPERIENCE=1 pnpm exec vitest run tests/unit/net/clock-align.test.ts --disable-console-intercept
  it.runIf(process.env.WB_EXPERIENCE)('measures the table', () => {
    for (const turbo of [false, true]) for (const rtt of [50, 80, 100, 120, 200]) for (const align of [false, true]) {
      const { host, guest } = pooled(rtt, align, turbo, { seconds: 60 });
      console.info(`[#2925] ${JSON.stringify({ rtt, turbo, align, host, guest })}`);
    }
  }, 120_000);
});

describe('clock alignment', () => {
  const TICK = 1000 / 60, timing = { delay: 4, tickMs: TICK };
  /** `lead`: ticks this side is ahead of the other, over a way of 50 ms. */
  function setup(lead: number, inputs = 30) {
    let now = 0;
    const clock = createClockAlign({ ...timing, now: () => now });
    const hear = (lead: number, n: number) => { for (let i = 0; i < n; i++) { now += TICK; clock.ticked(); clock.heard(100 + i, 101 + i + lead + 50 / TICK); } };
    hear(lead, inputs);
    return { clock, hear };
  }

  it('the leading side runs slower, the other one never faster', () => {
    expect(setup(2).clock.pace([100])).toBe(1 - SLOWDOWN);
    expect(setup(-2).clock.pace([100])).toBe(1);
  });
  it('goes on until both agree, and does not start again for the half tick between two screens', () => {
    const { clock, hear } = setup(2);
    expect(clock.pace([100])).toBeLessThan(1);
    hear(0.5, 30); expect(clock.pace([100])).toBeLessThan(1);
    hear(0.2, 30); expect(clock.pace([100])).toBe(1);
    hear(0.5, 30); expect(clock.pace([100])).toBe(1);
  });
  it('one late message or one slow round trip is no lead', () => {
    const { clock, hear } = setup(0);
    hear(15, 5); expect(clock.pace([100, 100, 350])).toBe(1);
  });
  it('waits for half a second of inputs and a round trip, again after a pause', () => {
    expect(setup(2, 29).clock.pace([100])).toBe(1);
    const { clock } = setup(2);
    expect(clock.pace([])).toBe(1);
    clock.reset(); expect(clock.pace([100])).toBe(1);
  });
  it('leaves a link alone whose way the input delay does not cover', () => {
    expect(setup(5).clock.pace([140])).toBe(1);
    expect(startDelayMs(100, timing)).toBe(50);
    expect(startDelayMs(140, timing)).toBe(0);
    expect(startDelayMs(120, { delay: 4, tickMs: TICK / 1.25 })).toBe(0);   // Turbo: the same delay covers less time
  });
});

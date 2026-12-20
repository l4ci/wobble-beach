import { describe, expect, it } from 'vitest';
import { reportRow, SCENARIOS, type ExperienceScenario } from '../../engines/online-experience';
import { modelExperience } from './experience-model';

const [SYMMETRIC, UNEVEN, BURST, HITCH, COMBINED] = SCENARIOS as [ExperienceScenario, ExperienceScenario, ExperienceScenario, ExperienceScenario, ExperienceScenario];
const FRAME_MS = 1000 / 60;
/** One minute meets the ball too rarely for a correction figure: the measurement (`WB_EXPERIENCE=1`) pools ten, 63 ticks apart over the script's 630-tick period. */
const PHASES = Array.from({ length: process.env.WB_EXPERIENCE ? 10 : 1 }, (_, i) => i * 63);

describe('online experience under uneven conditions, model (#2653)', () => {
  it('reports no correction for ordinary movement', () => {
    const { results } = modelExperience(UNEVEN, true, { seconds: 10, idle: true });
    expect(results[0]!.net.maxProvisionalTicks).toBeGreaterThan(0);
    expect(results.map(r => r.corrections)).toEqual([0, 0]);
  });

  it('a press waits for its sample and the whole input buffer, and no longer, when the link keeps up', () => {
    const { results } = modelExperience(SYMMETRIC, false, { seconds: 10 });
    for (const r of results) {
      expect(r.inputMs.length).toBeGreaterThan(20);
      for (const ms of r.inputMs) expect(ms).toBeCloseTo((r.net.delay + 1) * FRAME_MS, 5);
      expect([r.stallMs.length, r.corrections, r.net.corrections]).toEqual([0, 0, 0]);
    }
  });

  it('uneven delay reaches only the peer behind the slow direction', () => {
    const { results } = modelExperience(UNEVEN, false, { seconds: 30 });
    expect(results[0]!.net.corrections).toBeGreaterThan(0);
    expect(results[1]!.net.corrections).toBe(0);
  });

  it('a burst loses messages and both peers predict through it', () => {
    const run = modelExperience(BURST, false, { seconds: 12 });
    expect(run.lost).toBeGreaterThan(0);
    expect(run.results.every(r => r.net.maxProvisionalTicks > 0)).toBe(true);
  });

  it('a hitch freezes the picture of its own peer only', () => {
    const { results } = modelExperience(HITCH, false, { seconds: 16 });
    expect(results[0]!.net.maxFrameGapMs).toBeGreaterThanOrEqual(240);
    expect(results[1]!.net.maxFrameGapMs).toBeCloseTo(FRAME_MS, 5);
  });

  for (const turbo of [false, true]) for (const scenario of SCENARIOS) {
    it(`measures ${scenario.name}, ${turbo ? 'Turbo' : 'normal speed'}`, () => {
      const runs = PHASES.map(phase => modelExperience(scenario, turbo, { phase }));
      for (const side of [0, 1] as const) console.info(`[#2653] ${JSON.stringify(reportRow('model', scenario, turbo, side, runs.map(r => r.results[side]!)))}`);
      console.info(`[#2653] model ${scenario.name} ${turbo ? 'Turbo' : 'normal'}: ${runs.map(r => `${r.checkpoint.tick}:${r.checkpoint.sums.map(s => s?.toString(16)).join('=')}`).join(' ')}`);
      for (const run of runs) {
        expect(run.states).not.toContain('desync');
        expect(run.drained).toBe(true);
        expect(run.checkpoint.tick).toBeGreaterThanOrEqual(Math.max(...run.through));
        expect(run.checkpoint.sums[0]).toBeDefined();
        expect(run.checkpoint.sums[0]).toBe(run.checkpoint.sums[1]);
        expect(run.results.every(r => !r.over && r.net.maxProvisionalTicks <= 8)).toBe(true);
      }
    });
  }

  // The trade-off only: the game picks 2 to 4 ticks, and nothing here changes that.
  it.runIf(process.env.WB_EXPERIENCE)('compares input buffers of 2, 4 and 6 ticks', () => {
    for (const turbo of [false, true]) for (const scenario of [UNEVEN, COMBINED]) for (const delay of [2, 4, 6]) {
      const runs = PHASES.map(phase => modelExperience(scenario, turbo, { phase, delay }));
      for (const side of [0, 1] as const) console.info(`[#2653-buffer] ${JSON.stringify(reportRow('model', scenario, turbo, side, runs.map(r => r.results[side]!)))}`);
      expect(runs.every(r => r.drained && r.checkpoint.sums[0] === r.checkpoint.sums[1])).toBe(true);
    }
  }, 30_000);
});

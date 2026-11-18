import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as boundary from '../../../src/profile/canonical-match';
import { awardFor } from '../../../src/profile/economy';
import { replayToFinish, type ReplayRules } from '../../../src/sim/replay';
import { IDLE, decodeFrames, driveLog, encodeFrames, observe, type ConformanceFixture, type Opening } from '../../fixtures/conformance/conformance';

const FILE = new URL('../../fixtures/conformance/matches.json', import.meta.url);
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 } as const;
const rules = (r: Partial<ReplayRules> & Pick<ReplayRules, 'mode'>): ReplayRules => ({ custom, turbo: false, setsMode: 1, ...r });
const loadFixtures = (): ConformanceFixture[] => (JSON.parse(readFileSync(FILE, 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;

/**
 * The recorded matches: one per way a match pays. Drivers steer the human sides by the bot controller of that level. Re-record with
 * `UPDATE_CONFORMANCE=1 pnpm vitest run tests/unit/profile/canonical-match.test.ts`; the recorder refuses a changed result under an
 * unchanged `CANONICAL_VERSION`.
 */
const RECIPES: { name: string; note: string; seed: number; rules: ReplayRules; drivers: [number | null, number | null]; opening: [Opening | null, Opening | null] }[] = [
  { name: 'bot-hard-win', note: 'human (strong driver) beats the hard bot: bot factor 1.5, streak boost, level-up gold', seed: 11, rules: rules({ mode: 'bot', level: 2 }), drivers: [2, null], opening: [{ gold: 40, xp: 380, rewardStreak: 2, rewardLevel: 2 }, null] },
  { name: 'bot-easy-loss', note: 'idle human loses to the easy bot: bot factor 0.5, streak broken', seed: 5, rules: rules({ mode: 'bot', level: 0 }), drivers: [null, null], opening: [{ gold: 0, xp: 0, rewardStreak: 3 }, null] },
  { name: 'online-turbo-bo3', note: 'two humans online, Turbo best of three: target 10, set extra of target 10', seed: 23, rules: rules({ mode: 'online', level: 1, turbo: true, setsMode: 3 }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: '2p-custom-short', note: 'local two players, custom 7 points: short match, scaled XP, streak untouched', seed: 31, rules: rules({ mode: '2p', custom: { ...custom, on: true, points: 7 } }), drivers: [1, 1], opening: [{ gold: 0, xp: 0, rewardStreak: 1 }, { gold: 0, xp: 0 }] },
  { name: 'bots-watch', note: 'bot vs bot pays nothing', seed: 3, rules: rules({ mode: 'bots', level: 1 }), drivers: [null, null], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
];

function record(r: typeof RECIPES[number]): ConformanceFixture {
  const log = driveLog(r.seed, r.rules, r.drivers);
  const draft: ConformanceFixture = { name: r.name, version: boundary.CANONICAL_VERSION, note: r.note, seed: r.seed, rules: r.rules, frames: encodeFrames(log.frames), opening: r.opening, hour: 12, expected: null as never };
  return { ...draft, expected: observe(boundary, draft) };
}

/** A fixture recorded again under the same version must come out identical; a changed result needs a version bump. */
function assertUnchanged(old: ConformanceFixture | undefined, fresh: ConformanceFixture): void {
  if (!old || old.version !== fresh.version) return;
  if (JSON.stringify(old) !== JSON.stringify(fresh)) {
    throw new Error(`conformance fixture "${fresh.name}" changed under ${fresh.version}: bump SIM_VERSION or ECONOMY_VERSION in src/profile/canonical-match.ts`);
  }
}

describe('canonical match boundary', () => {
  it('pays a re-simulated bot match what awardFor pays for its end state', () => {
    const log = driveLog(11, rules({ mode: 'bot', level: 2 }), [2, null]);
    const out = boundary.resimulate(log), end = replayToFinish(log);
    expect(out.finish?.winner).toBe(end.winner);
    expect(out.ticks).toBe(log.frames.length);
    const m = end.state, common = { winner: end.winner!, sets: m.sets, setScores: m.setScores, smashes: m.stats.smashes, target: 15, pointsToWin: 15, mode: 'bot' as const, botLevel: 2 };
    expect(out.finish?.awards).toEqual([awardFor({ ...common, side: 0 }), awardFor({ ...common, side: 1 })]);
    expect(out.finish?.result).toMatchObject({ winner: end.winner, level: 2, mode: 'bot', turbo: false, setsMode: 1, houseRules: false });
  });

  it('stops in the game-over tick: frames after it are never stepped', () => {
    const log = driveLog(5, rules({ mode: 'bot', level: 0 }), [null, null]);
    const longer = { ...log, frames: [...log.frames, ...Array.from({ length: 600 }, () => [IDLE, IDLE] as const)] };
    const a = boundary.resimulate(log), b = boundary.resimulate(longer);
    expect(b.ticks).toBe(a.ticks);
    expect(b.checksum).toBe(a.checksum);
  });

  it('a log that ends before the game over pays nothing', () => {
    const log = driveLog(5, rules({ mode: 'bot', level: 0 }), [null, null]);
    const out = boundary.resimulate({ ...log, frames: log.frames.slice(0, 600) });
    expect(out.finish).toBeNull();
    expect(out.ticks).toBe(600);
    expect(boundary.settleSide(boundary.newProfileStats(), out, 0, { hour: 12, inventory: [] })).toBeNull();
  });

  it('derives the played rules as the client does: online takes the effective sets, custom hides Turbo', () => {
    const f = { winner: 0 as const, state: { score: [0, 0] as [number, number], sets: [2, 1] as [number, number], setScores: [], maxDeficit: [0, 0] as [number, number], playSeconds: 1 }, stats: { longest: 0, rally: 0, smashes: [0, 0] as [number, number], faults: [0, 0] as [number, number], touches: [0, 0] as [number, number] } };
    const online = { mode: 'online' as const, rules: { mode: 'online' as const, custom: { ...custom, on: true, sets: 3, points: 11 }, turbo: true, setsMode: 1 as const }, botLevel: 1 };
    expect(boundary.matchResultOf(f, online)).toMatchObject({ turbo: false, setsMode: 3, houseRules: true });
    expect(boundary.gameResultOf(f, online)).toMatchObject({ target: 15, pointsToWin: 11 });
    const turbo = { mode: 'bot' as const, rules: { mode: 'bot' as const, custom, turbo: true, setsMode: 3 as const }, botLevel: 0 };
    expect(boundary.matchResultOf(f, turbo)).toMatchObject({ turbo: true, setsMode: 3, houseRules: false, level: 0 });
    expect(boundary.gameResultOf(f, turbo)).toMatchObject({ target: 10, pointsToWin: 10, botLevel: 0 });
  });
});

describe('conformance fixtures', () => {
  const fixtures = loadFixtures();

  it('cover every recipe, each recorded under the current version and ending in a game over', () => {
    expect(fixtures.map(f => f.name)).toEqual(RECIPES.map(r => r.name));
    for (const fx of fixtures) {
      expect(fx.version, fx.name).toBe(boundary.CANONICAL_VERSION);
      expect(fx.expected.winner, fx.name).not.toBeNull();
    }
  });

  for (const fx of fixtures) {
    it(`${fx.name}: re-simulates to the recorded end state and rewards`, () => {
      expect(observe(boundary, fx)).toEqual(fx.expected);
    });
  }

  it('a fixture of another version fails loudly instead of passing', () => {
    const fx = fixtures[0]!;
    expect(() => observe(boundary, { ...fx, version: 'sim-0.economy-0' })).toThrow(/recorded for sim-0\.economy-0, the boundary is sim-\d+\.economy-\d+/);
  });

  it('the recorder refuses a changed result under an unchanged version', () => {
    const fx = fixtures[0]!;
    expect(() => assertUnchanged(fx, { ...fx, expected: { ...fx.expected, checksum: '0x00000000' } })).toThrow(/bump SIM_VERSION or ECONOMY_VERSION/);
    expect(() => assertUnchanged(fx, { ...fx, version: 'sim-9.economy-9', expected: { ...fx.expected, checksum: '0x00000000' } })).not.toThrow();
  });

  it('frames round-trip through the run-length code', () => {
    const fx = fixtures[0]!;
    expect(encodeFrames(decodeFrames(fx.frames))).toEqual(fx.frames);
  });

  it.runIf(process.env.UPDATE_CONFORMANCE === '1')('records the fixtures again (UPDATE_CONFORMANCE=1)', () => {
    const old = new Map(fixtures.map(f => [f.name, f]));
    const fresh = RECIPES.map(record);
    for (const f of fresh) assertUnchanged(old.get(f.name), f);
    writeFileSync(FILE, `${JSON.stringify({ fixtures: fresh })}\n`);
  });
});

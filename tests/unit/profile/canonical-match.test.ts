import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as boundary from '../../../src/profile/canonical-match';
import { awardFor } from '../../../src/profile/economy';
import { replayToFinish, type FramePair, type ReplayRules } from '../../../src/sim/replay';
import { IDLE, decodeFrames, driveLog, encodeFrames, observe, type ConformanceFixture, type Opening } from '../../fixtures/conformance/conformance';

const FILE = new URL('../../fixtures/conformance/matches.json', import.meta.url);
const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 } as const;
const rules = (r: Partial<ReplayRules> & Pick<ReplayRules, 'mode'>): ReplayRules => ({ custom, turbo: false, setsMode: 1, ...r });
const loadFixtures = (): ConformanceFixture[] => (JSON.parse(readFileSync(FILE, 'utf8')) as { fixtures: ConformanceFixture[] }).fixtures;

/**
 * The recorded matches: one per way a match pays. Drivers steer the human sides by the bot controller of that level. Re-record with
 * `UPDATE_CONFORMANCE=1 pnpm vitest run tests/unit/profile/canonical-match.test.ts`; the recorder refuses a changed result under an
 * unchanged `CANONICAL_VERSION`.
 */
const RECIPES: { name: string; note: string; seed: number; initialFrame?: number; rules: ReplayRules; drivers: [number | null, number | null]; opening: [Opening | null, Opening | null] }[] = [
  { name: 'bot-hard-win', note: 'human (strong driver) beats the hard bot: bot factor 1.5, streak boost, level-up gold', seed: 11, rules: rules({ mode: 'bot', level: 2 }), drivers: [2, null], opening: [{ gold: 40, xp: 380, rewardStreak: 2, rewardLevel: 2 }, null] },
  { name: 'bot-easy-loss', note: 'idle human loses to the easy bot: bot factor 0.5, streak broken', seed: 5, rules: rules({ mode: 'bot', level: 0 }), drivers: [null, null], opening: [{ gold: 0, xp: 0, rewardStreak: 3 }, null] },
  { name: 'online-turbo-bo3', note: 'two humans online, Turbo best of three: target 10, set extra of target 10', seed: 23, rules: rules({ mode: 'online', level: 1, turbo: true, setsMode: 3 }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: '2p-custom-short', note: 'local two players, custom 7 points: short match, scaled XP, streak untouched', seed: 31, rules: rules({ mode: '2p', custom: { ...custom, on: true, points: 7 } }), drivers: [1, 1], opening: [{ gold: 0, xp: 0, rewardStreak: 1 }, { gold: 0, xp: 0 }] },
  { name: 'bots-watch', note: 'bot vs bot pays nothing', seed: 3, rules: rules({ mode: 'bots', level: 1 }), drivers: [null, null], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: 'tournament-match', note: 'tournament match, both sides driven: tournament mode pays like a bot-free human match', seed: 41, rules: rules({ mode: 'tournament', level: 1 }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 5, xp: 30, rewardStreak: 1 }] },
  { name: 'bot-touch-limit-one', note: 'bot match with house rules, one touch per side: custom rules scale the award', seed: 7, rules: rules({ mode: 'bot', level: 1, custom: { ...custom, on: true, touches: 1 } }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-best-of-five', note: 'bot match, best of five: a long match with set breaks', seed: 13, rules: rules({ mode: 'bot', level: 1, setsMode: 5 }), drivers: [2, null], opening: [{ gold: 10, xp: 100 }, null] },
  { name: 'online-modifiers', note: 'two humans online with a high net, a bouncy ball and small wobbles (#1691, #1692, #1693)', seed: 29, rules: rules({ mode: 'online', level: 1, custom: { ...custom, on: true, points: 10, net: 1.3, bounce: 1.2, blob: 0.75 } }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: 'bot-modifiers', note: 'bot match with a low net, a heavy ball and giant wobbles', seed: 37, rules: rules({ mode: 'bot', level: 1, custom: { ...custom, on: true, points: 10, net: 0.7, bounce: 0.8, blob: 1.35 } }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'online-clock-catchup', note: 'two humans online with a 60 s time limit, catch-up and best of three (#1695, #1696): short match', seed: 43, rules: rules({ mode: 'online', level: 1, custom: { ...custom, on: true, sets: 3, time: 60, catchup: true } }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: 'bot-golden-point', note: 'bot match decided by golden point, best of five (#1694): short match, no set gold', seed: 47, rules: rules({ mode: 'bot', level: 1, custom: { ...custom, on: true, sets: 5, golden: true } }), drivers: [2, null], opening: [{ gold: 0, xp: 0, rewardStreak: 2 }, null] },
  { name: 'online-speedup-rally', note: 'two humans online with the speed-up rally, best of three (#1697): custom match, every engine must agree on the faster ball', seed: 53, rules: rules({ mode: 'online', level: 1, custom: { ...custom, on: true, sets: 3, points: 10, speedup: true } }), drivers: [2, 1], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
  { name: 'bot-jump-power', note: 'bot match with the moon jump (#1698): the bot times its jumps for the higher reach', seed: 59, rules: rules({ mode: 'bot', level: 1, custom: { ...custom, on: true, points: 10, jump: 1.25 } }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-initial-frame', note: 'bot match starting at scene frame 12345: a local rematch keeps the scene clock', seed: 17, initialFrame: 12345, rules: rules({ mode: 'bot', level: 1 }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-milestone-item', note: 'a win whose XP crosses level 5 (1600 XP) and grants its milestone item once', seed: 11, rules: rules({ mode: 'bot', level: 2 }), drivers: [2, null], opening: [{ gold: 0, xp: 1560, rewardLevel: 4, inventory: ['bumps'] }, null] },
  { name: 'bot-lobber', note: 'bot match against the lobber personality (#1724): the ticket and the re-simulation carry the personality', seed: 53, rules: rules({ mode: 'bot', level: 1, personality: ['classic', 'lobber'] }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-lobber-easy', note: 'easy lobber precision after the serve fix (#2158): new matches and server re-simulation agree', seed: 83, rules: rules({ mode: 'bot', level: 0, personality: ['classic', 'lobber'] }), drivers: [1, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-wall', note: 'bot match against the wall personality, easy (#1724): no attack jump', seed: 61, rules: rules({ mode: 'bot', level: 0, personality: ['classic', 'wall'] }), drivers: [1, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-smasher', note: 'bot match against the smasher personality, hard (#1724): timed jumps and the lob misread', seed: 67, rules: rules({ mode: 'bot', level: 2, personality: ['classic', 'smasher'] }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-trickster', note: 'bot match against the trickster personality (#1724): a plan draw at every look and the flat-ball misread', seed: 71, rules: rules({ mode: 'bot', level: 1, personality: ['classic', 'trickster'] }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bot-sprinter', note: 'bot match against the sprinter personality, hard (#1724): fast reactions and the deep lob misread', seed: 73, rules: rules({ mode: 'bot', level: 2, personality: ['classic', 'sprinter'] }), drivers: [2, null], opening: [{ gold: 0, xp: 0 }, null] },
  { name: 'bots-personalities', note: 'bot vs bot with two personalities (#1724): each side plays its own', seed: 79, rules: rules({ mode: 'bots', level: 1, personality: ['smasher', 'lobber'] }), drivers: [null, null], opening: [{ gold: 0, xp: 0 }, { gold: 0, xp: 0 }] },
];

function record(r: typeof RECIPES[number]): ConformanceFixture {
  const log = driveLog(r.seed, r.rules, r.drivers, undefined, r.initialFrame);
  const draft: ConformanceFixture = { name: r.name, version: boundary.CANONICAL_VERSION, note: r.note, seed: r.seed, ...(r.initialFrame === undefined ? {} : { initialFrame: r.initialFrame }), rules: r.rules, frames: encodeFrames(log.frames), opening: r.opening, hour: 12, expected: null as never };
  return { ...draft, expected: observe(boundary, draft) };
}

/** `fresh` cut down to the keys `old` has, recursively through objects and arrays: what a re-recording must keep identical. */
function projectOnto(old: unknown, fresh: unknown): unknown {
  if (Array.isArray(old) && Array.isArray(fresh)) return fresh.map((v, i) => i < old.length ? projectOnto(old[i], v) : v);
  if (old && fresh && typeof old === 'object' && typeof fresh === 'object' && !Array.isArray(old) && !Array.isArray(fresh)) {
    return Object.fromEntries(Object.keys(old).filter(k => k in fresh).map(k => [k, projectOnto((old as Record<string, unknown>)[k], (fresh as Record<string, unknown>)[k])]));
  }
  return fresh;
}

/** A fixture recorded again under the same version keeps every field it had; a changed result needs a version bump. New observed fields may appear. */
function assertUnchanged(old: ConformanceFixture | undefined, fresh: ConformanceFixture): void {
  if (!old || old.version !== fresh.version) return;
  if (JSON.stringify(old) !== JSON.stringify(projectOnto(old, fresh))) {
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

  describe('stepped re-simulation', () => {
    const log = driveLog(11, rules({ mode: 'bot', level: 2 }), [2, null]);
    const oneShot = boundary.resimulate(log);
    const counted = (frames: readonly FramePair[]): { it: Iterator<FramePair>; pulled: () => number } => {
      let n = 0, i = 0;
      return { it: { next: () => { n++; return i < frames.length ? { done: false, value: frames[i++]! } : { done: true, value: undefined }; } }, pulled: () => n };
    };

    for (const chunk of [1, 7, 4096]) {
      it(`chunks of ${chunk} frames give the one-shot outcome`, () => {
        const run = boundary.startResimulation(log, log.frames[Symbol.iterator]());
        let out = null, calls = 0;
        while (!(out = run.advance(chunk))) calls++;
        expect(out).toEqual(oneShot);
        expect(calls).toBe(Math.ceil(oneShot.ticks / chunk) - 1);
      });
    }

    it('returns null while frames and budget remain, then the same outcome after the finish', () => {
      const run = boundary.startResimulation(log, log.frames[Symbol.iterator]());
      expect(run.advance(10)).toBeNull();
      expect(run.advance(0)).toBeNull();
      const out = run.advance(Infinity);
      expect(out).toEqual(oneShot);
      expect(run.advance(5)).toBe(out);
    });

    it('never pulls frames after the game over', () => {
      const longer = [...log.frames, ...Array.from({ length: 600 }, () => [IDLE, IDLE] as const)];
      const src = counted(longer), run = boundary.startResimulation(log, src.it);
      expect(run.advance(Infinity)).toEqual(oneShot);
      expect(src.pulled()).toBe(oneShot.ticks);
      run.advance(100);
      expect(src.pulled()).toBe(oneShot.ticks);
    });

    it('an exhausted iterator finishes without a winner', () => {
      const run = boundary.startResimulation(log, log.frames.slice(0, 50)[Symbol.iterator]());
      expect(run.advance(50)).toBeNull();
      expect(run.advance(1)).toMatchObject({ ticks: 50, finish: null });
    });
  });

  it('derives the played rules as the client does: every mode takes the effective sets, custom hides Turbo', () => {
    const f = { winner: 0 as const, state: { score: [0, 0] as [number, number], sets: [2, 1] as [number, number], setScores: [], maxDeficit: [0, 0] as [number, number], playSeconds: 1 }, stats: { longest: 0, rally: 0, smashes: [0, 0] as [number, number], faults: [0, 0] as [number, number], touches: [0, 0] as [number, number] } };
    const online = { mode: 'online' as const, rules: { mode: 'online' as const, custom: { ...custom, on: true, sets: 3, points: 11 }, turbo: true, setsMode: 1 as const }, botLevel: 1 };
    expect(boundary.matchResultOf(f, online)).toMatchObject({ turbo: false, setsMode: 3, houseRules: true });
    expect(boundary.gameResultOf(f, online)).toMatchObject({ target: 15, pointsToWin: 11 });
    const turbo = { mode: 'bot' as const, rules: { mode: 'bot' as const, custom, turbo: true, setsMode: 3 as const }, botLevel: 0 };
    expect(boundary.matchResultOf(f, turbo)).toMatchObject({ turbo: true, setsMode: 3, houseRules: false, level: 0 });
    expect(boundary.gameResultOf(f, turbo)).toMatchObject({ target: 10, pointsToWin: 10, botLevel: 0 });
    // #2712: the sets a match is played with, in every mode: Custom sets with Custom on, else the menu's choice.
    for (const mode of ['bot', '2p', 'tournament', 'online'] as const) {
      const setsOf = (on: boolean, sets: number, setsMode: 1 | 3 | 5) => boundary.matchResultOf(f, { mode, rules: { mode, custom: { ...custom, on, sets }, turbo: false, setsMode }, botLevel: 1 }).setsMode;
      expect([setsOf(true, 3, 1), setsOf(true, 1, 3), setsOf(false, 3, 1), setsOf(false, 1, 3)], mode).toEqual([3, 1, 1, 3]);
    }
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

  it('the recorder accepts a new observed field and still refuses a changed old one', () => {
    const fx = fixtures[0]!, side = fx.expected.settled[0]!;
    const added = { ...fx, extra: 1, expected: { ...fx.expected, newField: 'x', settled: [{ ...side, more: [] }, fx.expected.settled[1]] } } as unknown as ConformanceFixture;
    expect(() => assertUnchanged(fx, added)).not.toThrow();
    const changed = { ...added, expected: { ...added.expected, settled: [{ ...side, gold: side.gold + 1 }, fx.expected.settled[1]] } } as unknown as ConformanceFixture;
    expect(() => assertUnchanged(fx, changed)).toThrow(/bump SIM_VERSION or ECONOMY_VERSION/);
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

describe('canonical boundary: marks and activity for server endings (#1078 slice 3)', () => {
  const fixtures = loadFixtures();
  const logOf = (name: string): { head: { seed: number; initialFrame?: number; rules: ReplayRules }; frames: readonly FramePair[] } => {
    const fx = fixtures.find(f => f.name === name)!;
    return { head: { seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules }, frames: decodeFrames(fx.frames) };
  };

  it('keeps the state at each requested tick, the same as a replay stopped there', () => {
    const { head, frames } = logOf('online-turbo-bo3');
    const out = boundary.startResimulation(head, frames[Symbol.iterator](), [1500, 0, 100, 100, frames.length + 5]).advance(Infinity)!;
    expect(out.marks.map(m => m.tick)).toEqual([0, 100, 1500]);
    for (const m of out.marks) {
      const stopped = boundary.startResimulation(head, frames.slice(0, m.tick)[Symbol.iterator]()).advance(Infinity)!;
      expect(stopped.finish).toBeNull();
      expect(m.checksum).toBe(stopped.checksum);
      expect(m.evidence).toEqual({ sets: stopped.state.sets, score: stopped.state.score, setScores: stopped.state.setScores });
      expect(m.smashes).toEqual(stopped.state.stats.smashes);
      expect(m.lastActive).toEqual(stopped.activity.lastActive);
    }
  });

  it('marks survive stepping in small budgets', () => {
    const { head, frames } = logOf('online-turbo-bo3');
    const whole = boundary.startResimulation(head, frames[Symbol.iterator](), [7, 999, 2048]).advance(Infinity)!;
    const sim = boundary.startResimulation(head, frames[Symbol.iterator](), [7, 999, 2048]);
    let out: boundary.CanonicalOutcome | null = null;
    while (!(out = sim.advance(13)));
    expect(out.marks).toEqual(whole.marks);
    expect(out.checksum).toBe(whole.checksum);
  });

  it('keeps a checksum every 30 ticks and the state at every score change, the same as marks there', () => {
    const { head, frames } = logOf('online-turbo-bo3');
    const out = boundary.startResimulation(head, frames.slice(0, 2400)[Symbol.iterator](), [], 30).advance(Infinity)!;
    const marks = boundary.startResimulation(head, frames.slice(0, 2400)[Symbol.iterator](), Array.from({ length: 80 }, (_, i) => (i + 1) * 30)).advance(Infinity)!.marks;
    expect(out.trail).toEqual(marks.map(m => m.checksum >>> 0));
    expect(out.events.length).toBeGreaterThan(0);
    for (const e of out.events) {
      const before = boundary.startResimulation(head, frames.slice(0, e.tick - 1)[Symbol.iterator]()).advance(Infinity)!;
      const at = boundary.startResimulation(head, frames.slice(0, e.tick)[Symbol.iterator]()).advance(Infinity)!;
      expect(e.checksum).toBe(at.checksum);
      expect(JSON.stringify([before.state.sets, before.state.score])).not.toBe(JSON.stringify([e.evidence.sets, e.evidence.score]));
    }
    expect(boundary.startResimulation(head, frames.slice(0, 2400)[Symbol.iterator]()).advance(Infinity)!.trail).toEqual([]);
  });

  it('reads per-side activity from the frames: the last intentional frame and whether a side sent input at all', () => {
    const { head, frames } = logOf('online-turbo-bo3');
    const cut = 600, quiet = frames.slice(0, 1200).map((p, i) => (i >= cut ? [p[0], IDLE] as const : p));
    const out = boundary.startResimulation(head, quiet[Symbol.iterator]()).advance(Infinity)!;
    expect(out.finish).toBeNull();
    expect(out.activity.seen).toEqual([true, true]);
    expect(out.activity.lastActive[1]).not.toBeNull();
    expect(out.activity.lastActive[1]!).toBeLessThan(cut);
    expect(out.activity.lastActive[0]!).toBeGreaterThanOrEqual(cut);
  });

  it('local two-player: a side that never sent input gets no base award, as the client settles it (#1048)', () => {
    const log = driveLog(31, rules({ mode: '2p', custom: { ...custom, on: true, points: 7 } }), [1, null]);
    const out = boundary.resimulate(log);
    expect(out.finish).not.toBeNull();
    expect(out.finish!.awards[1]).toEqual({ gold: 0, xp: 0 });
    expect(out.finish!.awards[0]!.xp).toBeGreaterThan(0);
    expect(out.activity.seen).toEqual([true, false]);
  });

  it('only local two-player has idle sides: a bot match pays the side that never moved', () => {
    const log = driveLog(5, rules({ mode: 'bot', level: 0 }), [null, null]);
    const out = boundary.resimulate(log);
    expect(out.finish!.awards[0]).toEqual(awardFor({ ...boundary.gameResultOf({ winner: out.finish!.winner, state: out.state, stats: out.state.stats }, { mode: 'bot', rules: log.rules, botLevel: 0 }), side: 0 }));
  });
});

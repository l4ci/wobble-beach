// Conformance fixtures of the canonical match boundary (#1078): recorded matches (seed, rules, input log) with the expected end
// state and rewards. Pure, no `node:fs`: the unit test, the server test (src and Node bundle) and the engines harness (chromium,
// webkit) all run the same `observe` against their own copy of the boundary.
import type { CanonicalOutcome, SettleContext } from '../../../src/profile/canonical-match';
import type { Award } from '../../../src/profile/economy';
import type { Settlement } from '../../../src/profile/settle';
import type { ProfileStats } from '../../../src/config/types';
import type { SeasonId } from '../../../src/config/sky';
import { botControl } from '../../../src/sim/bot';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules, type InputLog, type ReplayRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';

/** What a conformance run needs from the boundary; `src/profile/canonical-match.ts`, its Node bundle and the browser build provide it. */
export interface Boundary {
  CANONICAL_VERSION: string;
  resimulate(log: InputLog): CanonicalOutcome;
  settleSide(st: ProfileStats, outcome: CanonicalOutcome, side: Side, ctx: SettleContext): Settlement | null;
  newProfileStats(): ProfileStats;
}

/** The opening balance a fixture settles one side into; the rest of the stats are fresh. */
export type Opening = Pick<ProfileStats, 'gold' | 'xp'> & Partial<Pick<ProfileStats, 'rewardStreak' | 'rewardLevel'>> & { /** Items owned before the match; default none. */ inventory?: string[] };

/** Per side: the settled balance after the match, or null for a side without an opening. */
export interface SettledSide { award: Award | null; gold: number; xp: number; goldEarned: number; rewardStreak: number; rewardLevel: number; firstWinGold: number; levelGold: number; levelItems: string[]; inventory: string[] }

/** Everything a fixture pins: the finish, the end state's checksum, the base awards and the settled balances. */
export interface Observed {
  version: string;
  ticks: number;
  frame: number;
  checksum: string;
  winner: Side | null;
  score: [number, number];
  sets: [number, number];
  setScores: [number, number][];
  smashes: [number, number];
  awards: [Award | null, Award | null] | null;
  settled: [SettledSide | null, SettledSide | null];
}

/** One run of `[count, side 0, side 1]`; a side is the flags of its frame: `l`eft, `r`ight, `j`ump held, `p`ressed this tick. */
export type FrameRun = [number, string, string];

export interface ConformanceFixture {
  name: string;
  /** The `CANONICAL_VERSION` the fixture was recorded under; any other version fails the run. */
  version: string;
  note: string;
  seed: number;
  /** Scene frame at match start (a local rematch keeps the scene clock); default 0. */
  initialFrame?: number;
  rules: ReplayRules;
  frames: FrameRun[];
  opening: [Opening | null, Opening | null];
  /** Local hour of the settlement (owl secret); fixed, the boundary takes no clock. */
  hour: number;
  /** Seasons live at the settlement (seasonal milestone items); default none. */
  seasons?: SeasonId[];
  expected: Observed;
}

export const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };

function code(f: InputFrame): string {
  if (f.axis !== 0 || f.dragX !== null) throw new Error('conformance frames carry keys only: axis 0, no drag');
  return (f.left ? 'l' : '') + (f.right ? 'r' : '') + (f.jump ? 'j' : '') + (f.jumpPressed ? 'p' : '');
}

function frame(c: string): InputFrame {
  if (!/^l?r?j?p?$/.test(c)) throw new Error(`bad conformance frame "${c}"`);
  return { ...IDLE, left: c.includes('l'), right: c.includes('r'), jump: c.includes('j'), jumpPressed: c.includes('p') };
}

export function encodeFrames(frames: InputLog['frames']): FrameRun[] {
  const runs: FrameRun[] = [];
  for (const [a, b] of frames) {
    const ca = code(a), cb = code(b), last = runs[runs.length - 1];
    if (last && last[1] === ca && last[2] === cb) last[0]++;
    else runs.push([1, ca, cb]);
  }
  return runs;
}

export function decodeFrames(runs: readonly FrameRun[]): InputLog['frames'] {
  return runs.flatMap(([n, a, b]) => { const pair = [frame(a), frame(b)] as const; return Array.from({ length: n }, () => pair); });
}

const hex = (n: number) => `0x${(n >>> 0).toString(16).padStart(8, '0')}`;

/** Re-simulates `fx` on `b` and settles each side with an opening. Throws when the fixture's version is not the boundary's. */
export function observe(b: Boundary, fx: ConformanceFixture): Observed {
  if (fx.version !== b.CANONICAL_VERSION) {
    throw new Error(`conformance fixture "${fx.name}" was recorded for ${fx.version}, the boundary is ${b.CANONICAL_VERSION}: re-record the fixtures (UPDATE_CONFORMANCE=1)`);
  }
  const outcome = b.resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames: decodeFrames(fx.frames) });
  const m = outcome.state;
  const settled = ([0, 1] as const).map(side => {
    const open = fx.opening[side];
    if (!open) return null;
    const { inventory: owned, ...balance } = open;
    const st = { ...b.newProfileStats(), ...balance }, inventory = [...(owned ?? [])];
    const s = b.settleSide(st, outcome, side, { hour: fx.hour, inventory, seasons: fx.seasons ?? [] });
    return { award: s?.award ?? null, gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1, firstWinGold: s?.view?.firstWinGold ?? 0, levelGold: s?.view?.levelGold ?? 0, levelItems: s?.view?.levelItems ?? [], inventory };
  }) as [SettledSide | null, SettledSide | null];
  return {
    version: outcome.version, ticks: outcome.ticks, frame: m.frame, checksum: hex(outcome.checksum), winner: outcome.finish?.winner ?? null,
    score: [...m.score], sets: [...m.sets], setScores: m.setScores.map(s => [s[0], s[1]]), smashes: [...m.stats.smashes],
    awards: outcome.finish?.awards ?? null, settled,
  };
}

/**
 * Plays a match where every side with a driver level is steered by the bot controller of that level, recorded as key frames:
 * legal human input, so a fixture covers real rallies. The driver has its own random stream, so the match's stream sees only
 * what a replay of the recorded frames sees. Stops in the game-over tick, or after `maxTicks`. `prefix`: frames played first,
 * as recorded, before the drivers take over (a match that one seat continues alone).
 */
export function driveLog(seed: number, rules: ReplayRules, drivers: readonly [number | null, number | null], maxTicks = 60 * 60 * 30, initialFrame?: number, prefix: InputLog['frames'] = []): InputLog {
  const cfg = configFromRules(rules), rng = seededRng(seed), steer = seededRng(seed ^ 0x5eed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  if (initialFrame !== undefined) m.frame = initialFrame;
  restartMatch(m, cfg, rng);
  const bots = structuredClone(m.bots), frames: (readonly [InputFrame, InputFrame])[] = [];
  const steered = (i: Side): InputFrame => {
    const level = drivers[i];
    if (level === null || cfg.isBot[i]) return IDLE;
    const c = botControl({ ...m, bots }, i, { ...cfg, level }, steer);
    return { ...IDLE, left: !!c.left, right: !!c.right, jump: c.jumpHold, jumpPressed: c.jump };
  };
  for (let t = 0; t < maxTicks; t++) {
    const pair = t < prefix.length ? prefix[t]! : [steered(0), steered(1)] as const;
    frames.push(pair);
    if (stepMatch(m, cfg, pair, rng).some(e => e.kind === 'gameOver')) break;
  }
  return { seed, ...(initialFrame === undefined ? {} : { initialFrame }), rules, frames };
}

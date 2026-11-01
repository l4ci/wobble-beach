import { describe, expect, it } from 'vitest';
import type { CustomRules } from '../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import type { BotState, MatchState, PlayerInput } from '../../../src/sim/types';
import { cfgFrom, loadGolden } from './helpers';

type Tick = { frame: number; state: string; score: [number, number]; draws: number; ball: number[]; blobs: number[][] };
type Full = Record<string, unknown> & { frame: number; score: [number, number]; bots: BotState[]; blobs: Record<string, unknown>[] };
interface BotsRun {
  seed: number;
  config: { mode: 'bots'; level: number; setsMode: 1 | 3; turbo: boolean; targetScore: number; custom: CustomRules; MAX_TOUCHES: number; BALL_R: number };
  init: Full;
  ticks: Tick[];
  full: Record<string, Full>;
}

const BLOB_KEYS = ['x', 'y', 'vx', 'vy', 'onGround', 'cd', 'wobV', 'swayV'] as const;   // Kosmetik kommt aus b.cos, das Sim-Gesicht ist weg (#2)

/** Same projection as tests/fixtures/gen-golden.mjs `genBots()` `snap(false)`. */
function tick(m: MatchState, draws: number): Tick {
  const b = m.ball;
  return { frame: m.frame, state: m.phase, score: [...m.score], draws, ball: [b.x, b.y, b.vx, b.vy], blobs: m.blobs.map(o => [o.x, o.y, o.vx, o.vy]) };
}

/** Same projection as `snap(true)`. */
function full(m: MatchState, draws: number): Full {
  return {
    frame: m.frame, state: m.phase, score: [...m.score], draws, sets: [...m.sets], touches: [...m.touches], server: m.server, hitStop: m.hitStop, timer: m.timer, countdownN: m.countdownN,
    trailLen: m.trail.length, ball: { ...m.ball },
    blobs: m.blobs.map(b => ({ ...Object.fromEntries(BLOB_KEYS.map(k => [k, b[k]])), ...b.cos })),
    bots: m.bots.map(o => ({ ...o })), stats: JSON.parse(JSON.stringify(m.stats)), maxDeficit: [...m.maxDeficit], playSeconds: m.playSeconds,
  };
}

/** Legacy left landT/atWall undefined (recorded as null) until first written; the port starts them at -1/false. The legacy face is not compared (#2). */
function normalize(s: Full): Full {
  return { ...s, blobs: s.blobs.map(({ face: _face, ...b }) => ({ ...b, landT: b.landT ?? -1, atWall: b.atWall ?? false })) };
}

describe('bots-vs-bots golden', () => {
  const g = loadGolden<BotsRun>('bots-vs-bots.json');
  it('replays a seeded bots-vs-bots run tick by tick (state, RNG draws, point events)', () => {
    const c = g.config;
    const cfg = cfgFrom({ mode: c.mode, custom: c.custom, turbo: c.turbo, targetScore: c.targetScore, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES });
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
    // The legacy draws for the initial bot noise/plan happen before the seeded stream starts: take them from the fixture.
    restartMatch(m, cfg, seededRng(0));
    g.init.bots.forEach((b, i) => Object.assign(m.bots[i], b));
    const rng = seededRng(g.seed);
    let draws = 0;
    const counting = { next: () => { draws++; return rng.next(); } };
    expect(full(m, 0)).toEqual(normalize(g.init));

    const idle: PlayerInput = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    const wins: [number, number] = [0, 0];
    const expectedWins: [number, number] = [0, 0];
    g.ticks.forEach((want, i) => {
      const events = stepMatch(m, cfg, [{ ...idle }, { ...idle }], counting);
      for (const e of events) {
        if (e.kind !== 'point') continue;
        wins[e.winner]++;
        counting.next();   // host side: legacy pointFor draws the zoom quip from the same stream (effects-bridge `quip(list, rand)`)
      }
      const prev = i ? g.ticks[i - 1].score : g.init.score;
      if (want.score[0] > prev[0]) expectedWins[0]++;
      if (want.score[1] > prev[1]) expectedWins[1]++;
      expect(tick(m, draws), `tick ${i + 1}`).toEqual(want);
      const snapshot = g.full[String(i + 1)];
      if (snapshot) expect(full(m, draws), `full snapshot at tick ${i + 1}`).toEqual(normalize(snapshot));
    });
    expect(wins).toEqual(expectedWins);
    expect(wins[0]).toBeGreaterThan(0);
    expect(wins[1]).toBeGreaterThan(0);
  });
});

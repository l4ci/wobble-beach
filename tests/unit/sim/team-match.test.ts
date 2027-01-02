import { describe, expect, it } from 'vitest';
import { GROUND, NET_W } from '../../../src/config/constants';
import { checksumMatch } from '../../../src/sim/checksum';
import { blobBallCollision } from '../../../src/sim/collision';
import type { SimEvent } from '../../../src/sim/events';
import { resetPositions, restartMatch, stepMatch } from '../../../src/sim/match';
import { MOVES } from '../../../src/sim/moves';
import { installMoves } from '../../../src/sim/moves-port';
import { predict } from '../../../src/sim/predict';
import { seededRng } from '../../../src/sim/rng';
import { copyMatch, resetMatchInPlace, restoreMatch, snapshotMatch } from '../../../src/sim/snapshot';
import type { InputFrame, MatchConfig, MatchState, Place, Side } from '../../../src/sim/types';
import { BOTS, freshState, IDLE, IDLE_FOUR, PEOPLE, soloConfig, start, TEAM_W, teamConfig } from './support/team';

installMoves(MOVES);

const NET = TEAM_W / 2;
/** A rally in which only the contacts of the test happen. */
function rally(cfg: MatchConfig = teamConfig(PEOPLE)): { m: MatchState; touch: (p: Place, above?: number) => SimEvent[]; wait: (ticks: number) => void } {
  const { m, rng } = start(cfg);
  expect(m.blobs).toHaveLength(4);
  m.phase = 'play';
  return {
    m,
    touch(p, above = 110) {
      const out: SimEvent[] = [], b = m.blobs[p]!;
      Object.assign(m.ball, { x: b.x, y: b.y - above, vx: 0, vy: 2 });
      blobBallCollision(m, p, cfg, rng, out);
      return out;
    },
    wait(ticks) { for (const b of m.blobs) b.cd = Math.max(0, b.cd - ticks); },
  };
}
const faults = (out: SimEvent[]) => out.filter(e => e.kind === 'point' && e.reason === 'touches');

/** Steps until the serve after the running point; the ball lands on the half of the side that loses. */
function losePoint(m: MatchState, cfg: MatchConfig, loser: Side): void {
  const rng = seededRng(5);
  m.phase = 'play';
  m.blobs.forEach(b => { b.y = GROUND - 400; });
  Object.assign(m.ball, { x: loser === 0 ? 60 : TEAM_W - 60, y: 470, vx: 0, vy: 5 });
  stepMatch(m, cfg, IDLE_FOUR, rng);
  expect(m.phase).toBe('point');
  for (let i = 0; i < 400 && (m.phase as string) !== 'serve'; i++) stepMatch(m, cfg, IDLE_FOUR, rng);
}
/** The place under the ball. */
const server = (m: MatchState): number => m.blobs.findIndex(b => b.x === m.ball.x);

describe('a match with four wobbles (#3000)', () => {
  it('has two wobbles per side, each on its own half of the wider court', () => {
    const { m } = start(teamConfig(BOTS));
    expect(m.blobs).toHaveLength(4);
    expect(m.bots).toHaveLength(4);
    expect(m.blobs.map(b => b.x < NET)).toEqual([true, false, true, false]);
    expect(new Set(m.blobs.map(b => b.x)).size).toBe(4);
  });

  it.each([{ moves: 1 } as const, {}])('is played to its end by four bots, the same way each time (%o)', rules => {
    const play = (seed: number) => {
      const cfg = teamConfig(BOTS, rules), { m, rng } = start(cfg, seed), way = [0, 0, 0, 0], hits = [0, 0, 0, 0];
      let ticks = 0, astray = 0;
      for (; ticks < 72_000; ticks++) {
        const out = stepMatch(m, cfg, IDLE_FOUR, rng);
        m.blobs.forEach((b, p) => { way[p]! += Math.abs(b.vx); if (b.x < NET !== (p % 2 === 0)) astray++; });
        for (const e of out) if (e.kind === 'hit') hits[e.place ?? e.idx]!++;
        if (out.some(e => e.kind === 'gameOver')) break;
      }
      return { phase: m.phase, ticks, astray, hits, moved: way.map(px => px > 1000), sum: checksumMatch(m) };
    };
    const first = play(3);
    expect(first).toMatchObject({ phase: 'over', astray: 0, moved: [true, true, true, true] });
    expect(first.hits.every(n => n > 0)).toBe(true);
    expect(play(3)).toEqual(first);
    expect(play(4).sum).not.toBe(first.sum);
  });

  it('lets a person at each place move only their own wobble', () => {
    const cfg = teamConfig(PEOPLE);
    for (const p of [0, 1, 2, 3]) {
      const { m, rng } = start(cfg), before = m.blobs.map(b => b.x);
      m.phase = 'serve'; m.timer = 45;
      stepMatch(m, cfg, [0, 1, 2, 3].map(q => q === p ? { ...IDLE, axis: 1 } : IDLE) as [typeof IDLE, typeof IDLE], rng);
      expect(m.blobs.map((b, q) => b.x > before[q]!)).toEqual([0, 1, 2, 3].map(q => q === p));
    }
  });

  it('keeps players and ball inside the wider court', () => {
    const cfg = teamConfig(PEOPLE), { m, rng } = start(cfg);
    m.phase = 'serve'; m.timer = 1000;
    const run = [1, -1, -1, 1].map(axis => ({ ...IDLE, axis })) as unknown as [typeof IDLE, typeof IDLE];
    for (let i = 0; i < 300; i++) { m.timer = 1000; m.ball.x = NET; stepMatch(m, cfg, run, rng); }
    expect(m.blobs[0].x).toBeCloseTo(NET - NET_W / 2 - 31);
    expect(m.blobs[1].x).toBeCloseTo(NET + NET_W / 2 + 31);
    expect(m.blobs[2]!.x).toBeCloseTo(31);
    expect(m.blobs[3]!.x).toBeCloseTo(TEAM_W - 31);
    m.phase = 'play';
    Object.assign(m.ball, { x: TEAM_W - 30, y: 100, vx: 10, vy: 0 });
    expect(stepMatch(m, cfg, IDLE_FOUR, rng)).toContainEqual({ kind: 'wall' });
    expect(m.ball).toMatchObject({ x: TEAM_W - 28, vx: -10 });
  });

  it('predicts the ball on the wider court', () => {
    const cfg = teamConfig(PEOPLE), { m } = start(cfg);
    Object.assign(m.ball, { x: TEAM_W - 100, y: 100, vx: 0, vy: 0 });
    expect(predict(m, cfg, 420).x).toBe(TEAM_W - 100);
  });
});

describe('touches of a team (#3000)', () => {
  it('counts three touches together and whistles the fourth, whoever plays it', () => {
    for (const order of [[0, 2, 0, 2], [0, 0, 2, 2], [2, 2, 0, 0]] as const) {
      const { m, touch, wait } = rally();
      for (const p of order.slice(0, 3)) { expect(faults(touch(p))).toEqual([]); wait(8); }
      expect(m.touches).toEqual([3, 0]);
      expect(faults(touch(order[3]))).toMatchObject([{ winner: 1 }]);
      expect(m.score).toEqual([0, 1]);
      expect(m.stats.faults).toEqual([1, 0]);
    }
  });

  it('starts again once the other team has touched the ball', () => {
    const { m, touch, wait } = rally();
    for (const p of [0, 2, 0, 3, 1] as const) { touch(p); wait(8); }
    expect(m.touches).toEqual([0, 2]);
    expect(faults(touch(2))).toEqual([]);
    expect(m.touches).toEqual([1, 0]);
  });

  it('counts two teammates at one ball within 8 ticks as one touch', () => {
    const { m, touch, wait } = rally();
    expect(touch(0)).toContainEqual(expect.objectContaining({ kind: 'hit', idx: 0 }));
    wait(5);
    expect(touch(2).filter(e => e.kind === 'hit')).toEqual([]);
    expect(m.touches).toEqual([1, 0]);
    wait(3);
    expect(touch(2)).toContainEqual(expect.objectContaining({ kind: 'hit', idx: 0, place: 2 }));
    expect(m.touches).toEqual([2, 0]);
  });

  it('counts a touch after one of the other team, however soon it comes', () => {
    const { m, touch, wait } = rally();
    m.touches = [2, 0]; m.ball.lastHitBy = 0;
    touch(0); wait(2); touch(1); wait(2);
    expect(touch(2)).toContainEqual(expect.objectContaining({ kind: 'hit', idx: 0, place: 2 }));
    expect(m.touches).toEqual([1, 0]);
    expect(m.ball.lastHitBy).toBe(0);
    wait(8); touch(3); wait(8); touch(1); wait(8);
    expect(faults(touch(3))).toEqual([]);
    expect(m.touches).toEqual([0, 3]);
  });

  // The teammate joins with `left` ticks of the first touch still to run.
  it.each([7, 2, 1])('keeps one long contact of both teammates one touch (%i ticks left)', left => {
    const cfg = teamConfig(PEOPLE, { moves: 1 }), { m, touch, wait } = rally(cfg);
    for (const b of m.blobs) b.mv!.low = 1;
    touch(0, 60); wait(7 - left);
    for (let i = 0; i < 20; i++) { wait(1); touch(2, 60); }
    expect(m.touches).toEqual([1, 0]);
  });

  it('gives one fault when both teammates meet the ball in the tick of the fourth touch', () => {
    const cfg = teamConfig(PEOPLE), { m, rng } = start(cfg);
    m.phase = 'play'; m.touches = [3, 0]; m.ball.lastHitBy = 0;
    m.blobs[2]!.x = m.blobs[0].x + 10;
    Object.assign(m.ball, { x: m.blobs[0].x + 5, y: GROUND - 110, vx: 0, vy: 2 });
    const out = stepMatch(m, cfg, IDLE_FOUR, rng);
    expect(faults(out)).toHaveLength(1);
    expect(out.filter(e => e.kind === 'hit')).toHaveLength(1);
    expect(m).toMatchObject({ score: [0, 1], touches: [4, 0], stats: { faults: [1, 0] } });
  });
});

describe('the serve of a team (#3000)', () => {
  it('goes to the teammates in turn, for both teams', () => {
    const cfg = teamConfig(PEOPLE), { m } = start(cfg), order = [server(m)];
    for (const loser of [1, 1, 0, 1, 0, 0, 1] as const) { losePoint(m, cfg, loser); order.push(server(m)); }
    expect(order.map(p => p % 2)).toEqual([0, 0, 0, 1, 0, 1, 1, 0]);
    expect(order.filter(p => p % 2 === 0)).toEqual([0, 2, 0, 2, 0]);
    const right = order.filter(p => p % 2 === 1);
    expect(right[0]).not.toBe(right[1]);
    expect(right[2]).toBe(right[0]);
  });

  it('is played by the bot whose turn it is', () => {
    const cfg = teamConfig(BOTS), { m, rng } = start(cfg);
    const served = m.blobs[server(m)]!;
    for (let i = 0; i < 600; i++) {
      const hit = stepMatch(m, cfg, IDLE_FOUR, rng).find(e => e.kind === 'hit');
      if (hit) { expect(m.blobs[hit.place ?? hit.idx]).toBe(served); return; }
    }
    expect.unreachable('nobody served');
  });
});

describe('a two-player match beside team matches (#3000)', () => {
  it('leaves nothing of a team match behind', () => {
    const cfg = soloConfig({ moves: 1 }), fresh = start(cfg).m;
    const reused = start(teamConfig(BOTS, { moves: 1 })).m;
    reused.phase = 'menu';
    resetMatchInPlace(reused);
    start(cfg, 1, reused);
    expect(reused.blobs).toHaveLength(2);
    expect(reused.bots).toHaveLength(2);
    expect(snapshotMatch(reused)).toEqual(snapshotMatch(fresh));
    expect(checksumMatch(reused)).toBe(checksumMatch(fresh));
  });

  it('needs no reset in place for that', () => {
    const cfg = soloConfig(), { m, rng } = start(teamConfig(BOTS));
    restartMatch(m, cfg, rng);
    expect([m.blobs.length, m.bots.length]).toEqual([2, 2]);
    expect(m.blobs.map(b => b.x)).toEqual([200, 600]);
  });

  it('serves for two when the rules of the menu follow a team match', () => {
    const { m, rng } = start(teamConfig(BOTS)), cfg = soloConfig();
    m.score = [1, 0];
    resetPositions(m, cfg, rng);
    m.phase = 'serve'; m.timer = 45;
    expect(() => { for (let i = 0; i < 300; i++) stepMatch(m, cfg, IDLE_FOUR, rng); }).not.toThrow();
    expect([m.blobs.length, m.bots.length]).toEqual([2, 2]);
  });

  it('survives every copy between two and four wobbles', () => {
    const team = teamConfig(BOTS, { moves: 1 }), { m, rng } = start(team);
    for (let i = 0; i < 900; i++) stepMatch(m, team, IDLE_FOUR, rng);
    expect(m.blobs).toHaveLength(4);
    const copied = freshState(), restored = freshState(), snap = snapshotMatch(m);
    copyMatch(copied, m); restoreMatch(restored, JSON.parse(JSON.stringify(snap)) as typeof snap);
    expect(copied).toEqual(m); expect(restored).toEqual(m);
    const plain = start(teamConfig(BOTS)).m;
    copyMatch(copied, plain); restoreMatch(restored, snapshotMatch(plain));
    expect(copied).toEqual(plain); expect(restored).toEqual(plain);
    const two = start(soloConfig()).m;
    copyMatch(copied, two); restoreMatch(restored, snapshotMatch(two));
    expect(copied).toEqual(two); expect(restored).toEqual(two);
  });
});

describe('who jumped, landed or moved (#3000)', () => {
  it('names the place of a teammate, and leaves places 0 and 1 as in a match of two', () => {
    const cfg = teamConfig(PEOPLE, { moves: 1 }), { m, rng } = start(cfg, 1), seen: Record<string, (number | undefined)[]> = {};
    const jump = { ...IDLE, jump: true, jumpPressed: true }, dive = { ...IDLE, axis: 1, right: true, dive: true };
    const step = (p: number, f: InputFrame): void => {
      m.phase = 'play'; Object.assign(m.ball, { x: TEAM_W / 2 + 200, y: -900, vx: 0, vy: 0 });
      for (const e of stepMatch(m, cfg, [0, 1, 2, 3].map(q => q === p ? f : IDLE) as [InputFrame, InputFrame, InputFrame, InputFrame], rng))
        if (e.kind === 'jump' || e.kind === 'land' || e.kind === 'move') (seen[`${e.kind}${p}`] ??= []).push(e.place);
    };
    for (const p of [0, 1, 2, 3]) {
      [80, 700, 400, 1000].forEach((x, q) => { m.blobs[q]!.x = x; });   // apart, so nobody lands on a teammate
      step(p, jump); for (let t = 0; t < 70; t++) step(p, IDLE); step(p, dive); for (let t = 0; t < 40; t++) step(p, IDLE);
    }
    expect(Object.keys(seen).sort()).toEqual(['jump', 'land', 'move'].flatMap(k => [0, 1, 2, 3].map(p => `${k}${p}`)));
    for (const p of [0, 1, 2, 3]) for (const kind of ['jump', 'land', 'move']) {
      expect(seen[`${kind}${p}`]?.length).toBeGreaterThan(0);
      expect(new Set(seen[`${kind}${p}`])).toEqual(new Set([p > 1 ? p : undefined]));
    }
  });
});

describe('touches and smashes of each place (#3327)', () => {
  const counts = (m: MatchState) => ({ touches: m.stats.places!.touches, smashes: m.stats.places!.smashes });

  it('gives a touch to the wobble that made it, and one shared contact to the first one only', () => {
    for (const p of [0, 1, 2, 3] as const) {
      const { m, touch, wait } = rally(), mate = ((p + 2) % 4) as Place, own = [0, 0, 0, 0];
      touch(p); own[p]!++;
      expect(m.stats.places!.touches).toEqual(own);
      m.blobs[mate]!.x = m.blobs[p]!.x; touch(mate);   // joins the touch
      expect(m.stats.places!.touches).toEqual(own);
      wait(8); touch(mate); own[mate]!++;
      expect(m.stats.places!.touches).toEqual(own);
    }
  });

  it('gives a late spike to its place, unless the contact already counted as a smash', () => {
    for (const p of [0, 1, 2, 3] as const) for (const contact of [0, 1]) {
      const cfg = teamConfig(PEOPLE, { moves: 1 }), { m } = start(cfg), b = m.blobs[p]!, { ball } = m, idx = (p & 1) as Side;
      Object.assign(ball, { x: b.x + 30, y: b.y - 90, vx: 12, vy: 4 });
      MOVES.hit(m, p, cfg, 1, 0.6, -0.8, []);
      m.stats.smashes[idx] += contact; m.stats.places!.smashes[p] += contact; b.cd = 8; ball.lastHitBy = idx; b.mv!.late = 1;
      MOVES.passes(m, p, cfg, 1, []);
      expect(m.stats.places!.smashes).toEqual([0, 1, 2, 3].map(q => q === p ? 1 : 0));
      expect(m.stats.smashes[idx]).toBe(1);
    }
  });

  it.each([3, 4, 5])('adds up to the counts of the sides after a whole match (seed %i)', seed => {
    const cfg = teamConfig(BOTS, { moves: 1 }), { m, rng } = start(cfg, seed);
    for (let t = 0; t < 72_000 && !stepMatch(m, cfg, IDLE_FOUR, rng).some(e => e.kind === 'gameOver'); t++);
    expect(m.phase).toBe('over');
    const { touches, smashes } = counts(m);
    expect([touches[0] + touches[2], touches[1] + touches[3]]).toEqual(m.stats.touches);
    expect([smashes[0] + smashes[2], smashes[1] + smashes[3]]).toEqual(m.stats.smashes);
    expect(touches.every(n => n > 0)).toBe(true);
    expect(smashes.reduce((a, b) => a + b)).toBeGreaterThan(0);
  });

  it('exists in a team match only, starts at zero and follows a copy', () => {
    const { m, touch } = rally();
    touch(2);
    const copy = freshState(); copyMatch(copy, m);
    expect(copy.stats).toEqual(m.stats);
    copy.stats.places!.touches[2]++;
    expect(m.stats.places!.touches[2]).toBe(1);
    const sum = checksumMatch(m); m.stats.places!.touches[2] = 9;
    expect(checksumMatch(m)).toBe(sum);
    start(teamConfig(PEOPLE), 1, m);
    expect(counts(m)).toEqual({ touches: [0, 0, 0, 0], smashes: [0, 0, 0, 0] });
    start(soloConfig(), 1, m);
    expect(m.stats).not.toHaveProperty('places');
    copyMatch(copy, m);
    expect(copy.stats).not.toHaveProperty('places');
  });
});

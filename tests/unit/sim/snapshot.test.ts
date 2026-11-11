import { describe, expect, it } from 'vitest';
import { botsLog, rallyLog } from '../../engines/golden-logs';
import { checksumMatch } from '../../../src/sim/checksum';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules, replayMatch, type InputLog } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { copyMatch, restoreMatch, snapshotMatch, type MatchSnapshot } from '../../../src/sim/snapshot';
import type { InputFrame, MatchState } from '../../../src/sim/types';

const SPLIT = 300, END = 600;

/** The detour: humans run left and jump, and every tick burns a draw, because bots ignore inputs and follow the rng. */
const hostile: InputFrame = Object.freeze({ left: true, right: false, axis: 0, jump: true, jumpPressed: true, dragX: null });

function start(log: InputLog) {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(log.seed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  restartMatch(m, cfg, rng);
  const play = (from: number, to: number) => { for (const frame of log.frames.slice(from, to)) stepMatch(m, cfg, frame, rng); };
  const detour = (ticks: number) => { for (let i = 0; i < ticks; i++) { rng.next(); stepMatch(m, cfg, [hostile, hostile], rng); } };
  return { m, rng, play, detour };
}

/** Snapshot at SPLIT, detour, restore through `transport`, then the original ticks. Returns the end state. */
function interrupted(log: InputLog, transport: (s: MatchSnapshot) => MatchSnapshot): MatchState {
  const { m, rng, play, detour } = start(log);
  play(0, SPLIT);
  const snapshot = snapshotMatch(m), rngState = rng.state();
  detour(END - SPLIT);
  expect(checksumMatch(m), 'the detour must leave the original path').not.toBe(checksumMatch(replayMatch(log, END)));
  restoreMatch(m, transport(snapshot)); rng.seek(rngState);
  play(SPLIT, END);
  return m;
}

const viaJson = (s: MatchSnapshot) => JSON.parse(JSON.stringify(s)) as MatchSnapshot;

describe.each([['rally-2p', rallyLog], ['bots', botsLog]] as const)('snapshot/restore on %s', (_name, logOf) => {
  const log = logOf();
  const unbroken = replayMatch(log, END);

  it('continues to the checksum of the unbroken run', () => {
    expect(checksumMatch(interrupted(log, s => s))).toBe(checksumMatch(unbroken));
  });
  it('does the same after a JSON round trip', () => {
    expect(checksumMatch(interrupted(log, viaJson))).toBe(checksumMatch(unbroken));
  });
  it('restores what the checksum leaves out: cosmetics, trail, stats', () => {
    expect(snapshotMatch(interrupted(log, viaJson))).toStrictEqual(snapshotMatch(unbroken));
  });
});

describe('the rng is not part of the snapshot', () => {
  it('a detour that draws from it needs rng.seek to continue identically', () => {
    const log = botsLog();
    const { m, play, detour } = start(log);
    play(0, SPLIT);
    const snapshot = snapshotMatch(m);
    detour(END - SPLIT);
    restoreMatch(m, snapshot);
    play(SPLIT, END);
    expect(checksumMatch(m)).not.toBe(checksumMatch(replayMatch(log, END)));
  });
  it('seek replays the same draws', () => {
    const rng = seededRng(7);
    rng.next();
    const at = rng.state();
    const first = [rng.next(), rng.next()];
    rng.seek(at);
    expect([rng.next(), rng.next()]).toEqual(first);
  });
  it('state survives JSON', () => {
    const rng = seededRng(-5);
    rng.next();
    expect(JSON.parse(JSON.stringify(rng.state()))).toBe(rng.state());
  });
});

describe('restoreMatch', () => {
  it('keeps every object the live getters may hold', () => {
    const { m, play, detour } = start(rallyLog());
    play(0, SPLIT);
    const live = (x: MatchState) => [x.blobs, x.blobs[0], x.blobs[1], x.blobs[0].cos, x.ball, x.trail, x.bots, x.bots[1], x.stats];
    const held = live(m);
    const snapshot = snapshotMatch(m);
    detour(50);
    restoreMatch(m, viaJson(snapshot));
    live(m).forEach((o, i) => expect(o).toBe(held[i]));
  });
  it('shrinks and grows the trail in place', () => {
    const { m } = start(rallyLog());
    m.trail.push({ x: 1, y: 2 });
    const one = snapshotMatch(m);
    m.trail.push({ x: 3, y: 4 }, { x: 5, y: 6 });
    const three = snapshotMatch(m);
    restoreMatch(m, one);
    expect(m.trail).toStrictEqual([{ x: 1, y: 2 }]);
    restoreMatch(m, three);
    expect(m.trail).toStrictEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }]);
  });
  it('can restore one snapshot twice: neither side shares objects with it', () => {
    const { m } = start(rallyLog());
    m.trail.push({ x: 1, y: 2 });
    const snapshot = snapshotMatch(m), frozen = JSON.stringify(snapshot);
    m.ball.x = 11; m.trail[0].x = 12;
    expect(JSON.stringify(snapshot)).toBe(frozen);
    restoreMatch(m, snapshot);
    m.ball.x = 13; m.trail[0].x = 14; m.blobs[0].cos.wob = 15;
    expect(JSON.stringify(snapshot)).toBe(frozen);
    restoreMatch(m, snapshot);
    expect(JSON.stringify(snapshotMatch(m))).toBe(frozen);
  });
});

describe('numbers JSON cannot carry', () => {
  it.each([[-0], [NaN], [Infinity], [-Infinity]])('%d survives the round trip', v => {
    const { m } = start(rallyLog());
    m.ball.vx = v; m.blobs[1].cos.sway = v;
    const before = checksumMatch(m);
    const s = viaJson(snapshotMatch(m));
    m.ball.vx = 1; m.blobs[1].cos.sway = 1;
    restoreMatch(m, s);
    expect(m.ball.vx).toBe(v);
    expect(m.blobs[1].cos.sway).toBe(v);
    expect(checksumMatch(m)).toBe(before);
  });
  it('a name that spells a number stays a string', () => {
    const { m } = start(rallyLog());
    m.blobs[0].name = '-0'; m.blobs[1].name = 'NaN';
    const s = viaJson(snapshotMatch(m));
    m.blobs[0].name = 'x'; m.blobs[1].name = 'y';
    restoreMatch(m, s);
    expect([m.blobs[0].name, m.blobs[1].name]).toEqual(['-0', 'NaN']);
  });
  it('the snapshot is plain JSON', () => {
    const { m, play } = start(rallyLog());
    play(0, SPLIT);
    m.ball.vx = -0;
    const s = snapshotMatch(m);
    expect(viaJson(s)).toStrictEqual(s);
  });
});

describe('copyMatch (the prediction path)', () => {
  const fresh = () => newMatchState([['#111111', '#222222'], ['#333333', '#444444']], ['A', 'B']);

  it('gives the same state as restoreMatch(snapshotMatch(m)) at every 25th tick, into a target left in another state, and shares no object with the source', () => {
    const { m, play } = start(botsLog());
    const viaCopy = fresh(), viaSnapshot = fresh();
    for (let t = 0; t < END; t += 25) {
      play(t, t + 25);
      if (t % 100 === 0) { m.ball.vx = -0; m.blobs[0].cos.sway = NaN; m.blobs[1].cos.sway = -Infinity; }
      copyMatch(viaCopy, m);
      restoreMatch(viaSnapshot, snapshotMatch(m));
      expect(snapshotMatch(viaCopy)).toStrictEqual(snapshotMatch(viaSnapshot));
      expect(checksumMatch(viaCopy)).toBe(checksumMatch(m));
      expect(viaCopy.trail).not.toBe(m.trail);
      expect(viaCopy.blobs[0]).not.toBe(m.blobs[0]);
      expect(viaCopy.trail.length).toBe(m.trail.length);
      for (const [i, p] of m.trail.entries()) expect(viaCopy.trail[i]).not.toBe(p);
    }
  });
  it('keeps -0, NaN and infinities and follows a trail that shrinks and grows', () => {
    const { m, play } = start(rallyLog());
    play(0, SPLIT);
    const target = fresh();
    m.ball.vx = -0; m.ball.vy = NaN; m.blobs[1].cos.sway = Infinity;
    m.trail.length = 3;
    copyMatch(target, m);
    expect(Object.is(target.ball.vx, -0)).toBe(true);
    expect(target.ball.vy).toBeNaN();
    expect(target.blobs[1].cos.sway).toBe(Infinity);
    expect(target.trail).toHaveLength(3);
    m.trail.push({ x: 1, y: 2 }, { x: 3, y: 4 });
    copyMatch(target, m);
    expect(target.trail).toStrictEqual(m.trail);
    m.trail.length = 1;
    copyMatch(target, m);
    expect(target.trail).toHaveLength(1);
  });
});

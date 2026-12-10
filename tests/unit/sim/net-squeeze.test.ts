import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fixture from '../../fixtures/replays/net-squeeze-state.json';
import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP, BLOB_UP_Y, NET_W, NET_X } from '../../../src/config/constants';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { updateBall } from '../../../src/sim/ball';
import { blobBallCollision } from '../../../src/sim/collision';
import { IDLE } from '../../../src/sim/input-frame';
import { newMatchState, stepMatch } from '../../../src/sim/match';
import { configFromRules, type ReplayRules } from '../../../src/sim/replay';
import type { SimEvent } from '../../../src/sim/events';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchState } from '../../../src/sim/types';

// State immediately before the first pass, tick 2518 (41.97 s), extracted by replayMatch.
describe('#2323 net squeeze', () => {
  it('keeps the replay ball on its original side below the net top', () => {
    const m = structuredClone(fixture.state) as unknown as MatchState;
    const cfg = configFromRules({ ...fixture.rules, simVersion: undefined } as ReplayRules);
    expect(m.ball.x).toBeLessThan(NET_X);
    expect(m.ball.y).toBeGreaterThan(cfg.netTop);
    const rng = seededRng(0); rng.seek(fixture.rngState);
    stepMatch(m, cfg, fixture.inputs as [InputFrame, InputFrame], rng);
    expect(m.ball.x).toBeLessThan(NET_X);
  });
  it.each([0, 1] as const)('leaves room for the ball when player %s presses it into the post', side => {
    const cfg = configFromRules({ mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['P1', 'P2']);
    m.phase = 'play';
    m.blobs[side].x = side === 0 ? 250 : 550;
    m.blobs[1 - side].x = side === 0 ? 760 : 40;
    Object.assign(m.ball, { x: side === 0 ? 365 : 435, y: 440, vx: 0, vy: 0 });
    const rng = seededRng(1);
    for (let tick = 0; tick < 80 && m.phase === 'play'; tick++) {
      const inputs: [InputFrame, InputFrame] = [{ ...IDLE }, { ...IDLE }];
      inputs[side] = { ...IDLE, axis: side === 0 ? 1 : -1 };
      stepMatch(m, cfg, inputs, rng);
      if (m.ball.y >= cfg.netTop) expect(Math.abs(m.ball.x - NET_X), `tick ${tick}`).toBeGreaterThanOrEqual(cfg.ballR + NET_W / 2);
      const b = m.blobs[side];
      for (const [cy, r] of [[b.y - BLOB_UP_Y, BLOB_R_UP], [b.y - BLOB_LOW_Y, BLOB_R_LOW]]) {
        expect(Math.hypot(m.ball.x - b.x, m.ball.y - cy), `player overlap at tick ${tick}`).toBeGreaterThanOrEqual(r + cfg.ballR - 1e-8);
      }
    }
  });
});

function pressure(simVersion: number) {
  let crossings = 0, penetrations = 0, contacts = 0, ticks = 0;
  for (let seed = 1; seed <= 256; seed++) for (const side of [0, 1] as const) {
    const setup = seededRng(seed), choose = <T>(values: readonly T[]): T => values[Math.floor(setup.next() * values.length)];
    const custom = seed % 2 ? { ...CUSTOM_DEFAULT } : {
      ...CUSTOM_DEFAULT, on: true, ball: choose([0.7, 1, 1.6]), blob: choose([0.75, 1, 1.35]),
      net: choose([0.7, 1, 1.3]), bounce: choose([0.8, 1, 1.2]), speed: choose([0.75, 1, 1.5]),
    };
    const cfg = configFromRules({ simVersion, mode: '2p', custom, turbo: false, setsMode: 1 });
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['P1', 'P2']);
    const direction = side === 0 ? 1 : -1;
    m.phase = 'play'; m.blobs[side].x = NET_X - direction * (120 + setup.next() * 40);
    m.blobs[1 - side].x = side === 0 ? 760 : 40;
    Object.assign(m.ball, { x: NET_X - direction * (cfg.ballR + NET_W / 2), y: 420 + setup.next() * 20, vx: 0, vy: -setup.next() * 3 });
    const rng = seededRng(seed);
    for (let tick = 0; tick < 180 && m.phase === 'play'; tick++) {
      const x = m.ball.x, y = m.ball.y;
      const inputs: [InputFrame, InputFrame] = [{ ...IDLE }, { ...IDLE }];
      inputs[side] = { ...IDLE, axis: direction, jump: tick > 40 && setup.next() < 0.1 };
      contacts += stepMatch(m, cfg, inputs, rng).filter(e => e.kind === 'hit').length;
      ticks++;
      if (m.ball.y >= cfg.netTop) {
        if (Math.abs(m.ball.x - NET_X) < cfg.ballR + NET_W / 2 - 1e-8) penetrations++;
        if (y >= cfg.netTop && (x < NET_X) !== (m.ball.x < NET_X)) crossings++;
      }
    }
  }
  return { crossings, penetrations, contacts, ticks };
}

it('prevents below-top crossings and post penetration over 256 seeds from both sides', () => {
  const base = pressure(6), current = pressure(7);
  if (process.env.NET_PRESSURE_REPORT) writeFileSync(process.env.NET_PRESSURE_REPORT, JSON.stringify({ base, current }) + '\n');
  expect(base.crossings).toBeGreaterThan(0); // This workload exercises the reported fault.
  expect(current.contacts).toBeGreaterThan(512);
  expect(current.crossings).toBe(0);
  expect(current.penetrations).toBe(0);
});

it.each([
  { x: 360, y: 400, vx: 8, vy: -0.28, expected: [365, 400, -6.4, 0] },
  { x: 440, y: 400, vx: -8, vy: -0.28, expected: [435, 400, 6.4, 0] },
  // Incoming (1,1) hits the round cap at 45 degrees: reflection is (-0.85,-0.85).
  { x: 378, y: 296, vx: 1, vy: 0.72, expected: [375.25126265847086, 293.25126265847086, -0.85, -0.85] },
  { x: 422, y: 296, vx: -1, vy: 0.72, expected: [424.74873734152914, 293.25126265847086, 0.85, -0.85] },
])('preserves ordinary post/cap bounce at $x,$y', ({ expected, ...ball }) => {
  const cfg = configFromRules({ mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
  const old = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['P1', 'P2']);
  old.phase = 'play'; Object.assign(old.ball, ball);
  const current = structuredClone(old), oldEvents: SimEvent[] = [], events: SimEvent[] = [];
  updateBall(old, { ...cfg, simVersion: 6 }, oldEvents);
  updateBall(current, cfg, events);
  expect(events).toEqual([{ kind: 'net' }]);
  expect(events).toEqual(oldEvents);
  expect(current).toEqual(old);
  [current.ball.x, current.ball.y, current.ball.vx, current.ball.vy].forEach((value, i) => expect(value).toBeCloseTo(expected[i], 12));
});

it('resolves a post squeeze without lifting the flat ball for the player', () => {
  const cfg = configFromRules({ mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
  const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['P1', 'P2']);
  m.phase = 'play'; m.blobs[0].x = 355;
  Object.assign(m.ball, { x: 365, y: 440, vx: 0, vy: 0 });
  blobBallCollision(m, 0, cfg, seededRng(1), []);
  expect(m.ball.x).toBe(365);
  // Ordinary circle contact sends this ball downward. The net must not lift it
  // onto the player's upper circle: the pressing player yields room instead.
  expect(m.ball.y).toBeGreaterThan(440);
  expect(m.blobs[0].x).toBeLessThan(355);
  const b = m.blobs[0];
  for (const [cy, r] of [[b.y - BLOB_UP_Y, BLOB_R_UP], [b.y - BLOB_LOW_Y, BLOB_R_LOW]]) {
    expect(Math.hypot(m.ball.x - b.x, m.ball.y - cy)).toBeGreaterThanOrEqual(r + cfg.ballR - 1e-8);
  }
});

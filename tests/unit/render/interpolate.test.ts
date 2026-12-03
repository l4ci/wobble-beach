import { expect, it } from 'vitest';
import { newMatchState } from '../../../src/sim/match';
import { createInterpolator, interpolateMatch, snapshotPositions } from '../../../src/render/interpolate';

function matchAt(frame: number, ballX: number) {
  const m = newMatchState([['#f00', '#faa'], ['#00f', '#aaf']], ['A', 'B']);
  m.phase = 'play'; m.frame = frame;
  m.ball.x = ballX; m.ball.y = 100; m.blobs[0].x = 50; m.blobs[1].x = 300;
  m.trail.push({ x: ballX - 10, y: 100 }, { x: ballX, y: 100 });
  return m;
}

it('draws previous + (current - previous) * alpha for ball, blobs and trail', () => {
  const m = matchAt(10, 100);
  const prev = snapshotPositions(m);
  m.frame = 11; m.ball.x = 110; m.blobs[0].x = 56; m.trail.push({ x: 110, y: 100 });
  const v = interpolateMatch(m, prev, 0.5);
  expect(v.ball.x).toBe(105);
  expect(v.blobs[0].x).toBe(53);
  expect(v.trail.at(-1)!.x).toBe(105);   // the trail ends at the drawn ball
  expect(m.ball.x).toBe(110);            // sim state untouched
});

it('alpha 1 and alpha 0 return the current and the previous tick', () => {
  const m = matchAt(10, 100); const prev = snapshotPositions(m);
  m.frame = 11; m.ball.x = 112;
  expect(interpolateMatch(m, prev, 1).ball.x).toBe(112);
  expect(interpolateMatch(m, prev, 0).ball.x).toBe(100);
});

it('does not blend across a teleport', () => {
  const base = () => { const m = matchAt(10, 100); return { m, prev: snapshotPositions(m) }; };
  // position reset: trail cleared, ball and blobs jump
  let { m, prev } = base();
  m.frame = 11; m.ball.x = 400; m.trail.length = 0; m.phase = 'serve';
  expect(interpolateMatch(m, prev, 0.5).ball.x).toBe(400);
  // replay seek / prediction correction: frame does not advance by exactly one
  ({ m, prev } = base());
  m.frame = 40; m.ball.x = 101;
  expect(interpolateMatch(m, prev, 0.5).ball.x).toBe(101);
  // a different match object (online preview swap)
  ({ m, prev } = base());
  const other = matchAt(11, 108);
  expect(interpolateMatch(other, prev, 0.5).ball.x).toBe(108);
  // a very large jump with consistent frame counter
  ({ m, prev } = base());
  m.frame = 11; m.ball.x = 700;
  expect(interpolateMatch(m, prev, 0.5).ball.x).toBe(700);
});

it('does not blend without a snapshot', () => {
  const m = matchAt(10, 100);
  expect(interpolateMatch(m, null, 0.5)).toBe(m);
});

it('phase reset alone (tiny move) is not blended when entering serve, but is when staying in play', () => {
  const m = matchAt(10, 100); const prev = snapshotPositions(m);
  m.frame = 11; m.ball.x = 102; m.phase = 'serve';
  expect(interpolateMatch(m, prev, 0.5).ball.x).toBe(102);
  const n = matchAt(10, 100); const p2 = snapshotPositions(n);
  n.frame = 11; n.ball.x = 102;
  expect(interpolateMatch(n, p2, 0.5).ball.x).toBe(101);
});

it('a blob jump above 30 px is a teleport even when the ball moved normally', () => {
  const m = matchAt(10, 100); const prev = snapshotPositions(m);
  m.frame = 11; m.ball.x = 104; m.blobs[1].x = 300 + 31;
  const v = interpolateMatch(m, prev, 0.5);
  expect(v).toBe(m);
  m.blobs[1].x = 300 + 29;
  expect(interpolateMatch(m, prev, 0.5).blobs[1].x).toBe(314.5);
});

it('blends a full 10-point trail by age and ends it at the drawn ball', () => {
  const m = matchAt(10, 100); m.trail.length = 0;
  for (let i = 0; i < 10; i++) m.trail.push({ x: 10 * i, y: 0 });
  const prev = snapshotPositions(m);
  m.frame = 11; m.trail.shift(); m.trail.push({ x: 100, y: 0 }); m.ball.x = 110;
  const v = interpolateMatch(m, prev, 0.5);
  expect(v.trail).toHaveLength(10);
  expect(v.trail[0].x).toBe(5);
  expect(v.trail[4].x).toBe((40 + 50) / 2);
  expect(v.trail[9].x).toBe(v.ball.x);
});

it('an ordinary online tick (no correction) still blends from the previous tick', () => {
  const m = matchAt(10, 100); const it = createInterpolator();
  it.beginTick(m, 3);
  m.frame = 11; m.ball.x = 108;
  it.endTick(m, 3);
  expect(it.view(m, 0.5).ball.x).toBe(104);
});

/** A still opponent at x 300 that the prediction moved to 304; the real input arrives on the next tick and the preview is rebuilt with it standing. */
function corrected() {
  const m = matchAt(10, 100); const it = createInterpolator();
  m.ball.vx = 0; m.ball.vy = 0; m.blobs[0].vx = 0; m.blobs[0].vy = 0; m.blobs[1].vx = 0; m.blobs[1].vy = 0;
  it.beginTick(m, 0);
  m.frame = 11; m.blobs[1].x = 304; m.blobs[1].vx = 4; m.trail.push({ x: 100, y: 100 });   // predicted step
  it.endTick(m, 0);
  it.beginTick(m, 0);
  m.frame = 12; m.blobs[1].x = 300; m.blobs[1].vx = 0; m.trail.push({ x: 100, y: 100 });   // rebuilt with the real input
  it.endTick(m, 1);
  /** One more ordinary tick with the opponent still standing. */
  const tick = () => { it.beginTick(m, 1); m.frame++; m.trail.push({ x: 100, y: 100 }); it.endTick(m, 1); };
  return { m, it, tick };
}

it('a small prediction correction is blended into the drawing over 3 ticks, with no jump', () => {
  const { m, it, tick } = corrected();
  expect(it.view(m, 0).blobs[1].x).toBeCloseTo(304);            // the correction tick starts where the last one ended
  expect(it.view(m, 0.999).blobs[1].x).toBeCloseTo(300 + 4 * 2 / 3, 2);
  tick();
  expect(it.view(m, 0).blobs[1].x).toBeCloseTo(300 + 4 * 2 / 3);
  expect(it.view(m, 0.999).blobs[1].x).toBeCloseTo(300 + 4 / 3, 2);
  tick();
  expect(it.view(m, 0).blobs[1].x).toBeCloseTo(300 + 4 / 3);
  expect(it.view(m, 0.999).blobs[1].x).toBeCloseTo(300, 2);
  tick();
  expect(it.view(m, 0.5).blobs[1].x).toBe(300);                  // blend done: the corrected position
  expect(m.blobs[1].x).toBe(300);                                 // sim state untouched
});

it('a correction moves only what it changed, and the trail still ends at the drawn ball', () => {
  const { m, it } = corrected();
  const v = it.view(m, 0.5);
  expect(v.ball.x).toBe(100);
  expect(v.blobs[0].x).toBe(50);
  expect(v.trail.at(-1)).toEqual({ x: v.ball.x, y: v.ball.y });
});

it('alpha 1 (frozen test clock) draws the corrected state as it is', () => {
  const { m, it } = corrected();
  expect(it.view(m, 1)).toBe(m);
});

it('a large prediction correction is still drawn at once', () => {
  const m = matchAt(10, 100); const it = createInterpolator();
  m.blobs[1].vx = 20;
  it.beginTick(m, 3);
  m.frame = 11; m.blobs[1].x = 310; m.blobs[1].vx = -25;   // small step, but the corrected path was 35 px off
  it.endTick(m, 4);
  expect(it.view(m, 0.5)).toBe(m);
});

it('after the rally the fading trail stays where it ended while the ball still blends', () => {
  const m = matchAt(10, 100); m.phase = 'point'; const prev = snapshotPositions(m);
  m.frame = 11; m.ball.x = 110;
  const v = interpolateMatch(m, prev, 0.5);
  expect(v.ball.x).toBe(105);
  expect(v.trail).toBe(m.trail);
});


it('blends rotation and deformation at sub-tick display times without changing the sim', () => {
  const m = matchAt(10, 100);
  m.ball.ang = 6.2;
  Object.assign(m.blobs[0].cos, { wob: 0.8, wobT: 12, sway: -0.4, shrinkT: 8, landT: 6 });
  const prev = snapshotPositions(m);
  m.frame++;
  m.ball.ang = 6.6; // angles are unbounded in the sim; do not wrap at a full turn
  Object.assign(m.blobs[0].cos, { wob: 0.4, wobT: 13, sway: 0.4, shrinkT: 7, landT: 5 });
  const before = structuredClone(m);
  const v = interpolateMatch(m, prev, 0.25);
  expect(v.ball.ang).toBeCloseTo(6.3);
  expect(v.blobs[0].cos.wob).toBeCloseTo(0.7);
  expect(v.blobs[0].cos).toMatchObject({ wobT: 12.25, sway: -0.2, shrinkT: 7.75, landT: 5 });
  expect(v.frame).toBe(10.25);
  expect(m).toEqual(before);
  expect(interpolateMatch(m, prev, 1)).toBe(m);
});

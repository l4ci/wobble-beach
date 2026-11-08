import { expect, it } from 'vitest';
import { newMatchState } from '../../../src/sim/match';
import { interpolateMatch, snapshotPositions } from '../../../src/render/interpolate';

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

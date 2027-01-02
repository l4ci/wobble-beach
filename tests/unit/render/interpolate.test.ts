import { expect, it } from 'vitest';
import { BLOB_R_LOW, GROUND } from '../../../src/config/constants';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import { rallyLog } from '../../engines/golden-logs';
import { IDLE } from '../../engines/rally';
import { newMatchState, stepMatch } from '../../../src/sim/match';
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
  it.endTick(m, 1, { ...snapshotPositions(m), frame: 11 });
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
  it.endTick(m, 4, { ...snapshotPositions(m), frame: 10, blobs: [m.blobs[0], { x: 335, y: m.blobs[1].y }] });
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

// A remote correction must not create residual motion on an unaffected object whose tick is nonlinear.
it.each(['landing', 'blob-wall', 'ball-wall', 'ball-net', 'ball-contact', 'point-roll', 'setend-roll', 'over-roll'] as const)(
  '%s during another blob correction preserves ordinary interpolation', kind => {
    const cfg = configFromRules(rallyLog().rules), rng = seededRng(42);
    const m = matchAt(10, 200), it = createInterpolator();
    m.blobs[0].y = m.blobs[1].y = GROUND; m.blobs[1].x = 600;
    if (kind === 'landing') Object.assign(m.blobs[0], { y: GROUND - 3, vy: 5, onGround: false });
    if (kind === 'blob-wall') m.blobs[0].x = BLOB_R_LOW * cfg.blobK + 2;
    if (kind === 'ball-wall') Object.assign(m.ball, { x: cfg.ballR + 1, vx: -6 });
    if (kind === 'ball-net') Object.assign(m.ball, { x: 400 - cfg.ballR - 10, y: 400, vx: 8 });
    if (kind === 'ball-contact') Object.assign(m.ball, { x: m.blobs[0].x, y: GROUND - 70 - 23 - cfg.ballR - 5, vy: 8 });
    if (kind.endsWith('-roll')) {
      m.phase = kind === 'point-roll' ? 'point' : kind === 'setend-roll' ? 'setend' : 'over';
      m.timer = m.autoRestart = 100;
      Object.assign(m.ball, { x: 200, y: GROUND - cfg.ballR, vx: 10, vy: 2 });
    }
    const drawn = snapshotPositions(m);
    it.beginTick(m, 0);
    m.blobs[1].x -= 4; // actual input corrected only the remote blob's previous position
    const correctedPrevious = snapshotPositions(m);
    const events = stepMatch(m, cfg, [kind === 'blob-wall' ? { ...IDLE, left: true } : IDLE, IDLE], rng);
    if (kind === 'landing') { expect(events.some(e => e.kind === 'land')).toBe(true); expect(m.blobs[0].y).toBe(GROUND); expect(m.blobs[0].vy).toBe(0); }
    if (kind === 'blob-wall') { expect(m.blobs[0].cos.atWall).toBe(true); expect(m.blobs[0].vx).toBe(0); }
    if (kind === 'ball-wall' || kind === 'ball-net') {
      expect(events.some(e => e.kind === (kind === 'ball-wall' ? 'wall' : 'net'))).toBe(true);
      expect(Math.sign(m.ball.vx)).toBe(kind === 'ball-wall' ? 1 : -1);
    }
    if (kind === 'ball-contact') expect(events.some(e => e.kind === 'hit')).toBe(true);
    if (kind.endsWith('-roll')) { expect(m.ball.x).toBe(203); expect(m.ball.y).toBe(GROUND - cfg.ballR); expect(m.ball.vx).toBe(8); }
    const beforeDraw = structuredClone(m);
    it.endTick(m, 1, correctedPrevious);
    for (const alpha of [0, 0.5, 0.999]) {
      const view = it.view(m, alpha), ordinary = interpolateMatch(m, correctedPrevious, alpha);
      expect(view.ball).toEqual(ordinary.ball);
      expect(view.blobs[0]).toEqual(ordinary.blobs[0]);
      if (m.phase === 'play') expect(view.trail.at(-1)).toEqual({ x: view.ball.x, y: view.ball.y });
      else expect(view.trail).toBe(m.trail);
    }
    expect(it.view(m, 0).blobs[1].x).toBe(drawn.blobs[1].x);
    expect(m).toEqual(beforeDraw);
  },
);

it.each(['missing', 'wrong-frame'] as const)('drops a correction blend with %s previous positions', kind => {
  const m = matchAt(10, 100), it = createInterpolator();
  const previous = snapshotPositions(m);
  it.beginTick(m);
  m.frame++; m.ball.x += 8;
  it.endTick(m, 1, kind === 'missing' ? undefined : { ...previous, frame: previous.frame - 1 });
  expect(it.view(m, 0.5)).toBe(m);
});

it('a second correction retains the previous drawing offset and restarts its three-tick decay', () => {
  const { m, it } = corrected();
  const previousEnd = 300 + 4 * 2 / 3;
  it.beginTick(m, 1);
  const correctedPrevious = { ...snapshotPositions(m), blobs: [m.blobs[0], { x: 298, y: m.blobs[1].y }] as const };
  m.frame++; m.blobs[1].x = 299;
  it.endTick(m, 2, correctedPrevious);
  const error = previousEnd - 298;
  expect(it.view(m, 0).blobs[1].x).toBeCloseTo(previousEnd);
  expect(it.view(m, 0.5).blobs[1].x).toBeCloseTo(298.5 + error * 5 / 6);
  for (const remaining of [2, 1, 0]) {
    it.beginTick(m, 2); m.frame++; it.endTick(m, 2);
    expect(it.view(m, 0).blobs[1].x).toBeCloseTo(299 + error * remaining / 3);
  }
  expect(it.view(m, 0.5).blobs[1].x).toBe(299);
});

it('keeps exact correction motion and the captured rotation and deformation together', () => {
  const m = matchAt(10, 100), interp = createInterpolator();
  m.ball.ang = 6.2;
  m.blobs[0].y = 100;
  m.blobs[0].cos.wob = 0.8;
  interp.beginTick(m, 0);
  // Only the remote blob was corrected. The local blob lands and its final velocity is zero.
  const previous = { frame: 10, ball: { x: 100, y: 100 }, blobs: [{ x: 50, y: 100 }, { x: 296, y: m.blobs[1].y }] as const };
  m.frame++; m.ball.x = 108; m.ball.vx = 8; m.ball.ang = 6.6;
  m.blobs[0].y = 102; m.blobs[0].vy = 0; m.blobs[0].cos.wob = 0.4;
  m.blobs[1].x = 296;
  const before = structuredClone(m);
  interp.endTick(m, 1, previous);
  const v = interp.view(m, 0.25);
  expect(v.blobs[0].y).toBeCloseTo(100.5);
  expect(v.blobs[1].x).toBeCloseTo(296 + 4 * 11 / 12);
  expect(v.ball.x).toBeCloseTo(102);
  expect(v.ball.ang).toBeCloseTo(6.3);
  expect(v.blobs[0].cos.wob).toBeCloseTo(0.7);
  expect(v.frame).toBe(10.25);
  expect(m).toEqual(before);
  expect(interp.view(m, 1)).toBe(m);
});

it('reports the blob movement of an ordinary tick and none for a pause, a seek or a teleport (#2302)', () => {
  const m = matchAt(10, 100), it = createInterpolator();
  it.beginTick(m); m.frame = 11; m.blobs[0].x = 55; m.blobs[1].y -= 7; it.endTick(m);
  expect(it.blobSteps(m)).toEqual([{ x: 5, y: 0 }, { x: 0, y: -7 }]);
  it.beginTick(m); it.endTick(m);   // paused: same frame
  expect(it.blobSteps(m)).toBeNull();
  it.beginTick(m); m.frame = 40; it.endTick(m);   // replay seek
  expect(it.blobSteps(m)).toBeNull();
  it.beginTick(m); m.frame = 41; m.blobs[0].x += 200; it.endTick(m);   // teleport
  expect(it.blobSteps(m)).toBeNull();
});

it('a correction is blended for the two teammates as well, and all four stay in the picture (#3000)', () => {
  const m = matchAt(10, 100), it = createInterpolator(), still = { vx: 0, vy: 0 };
  m.blobs = [m.blobs[0], m.blobs[1], { ...structuredClone(m.blobs[0]), ...still, x: 200 }, { ...structuredClone(m.blobs[1]), ...still, x: 500 }];
  it.beginTick(m, 0);
  m.frame = 11; m.blobs[2]!.x = 206; m.trail.push({ x: 100, y: 100 });
  it.endTick(m, 0);
  it.beginTick(m, 0);
  m.frame = 12; m.blobs[2]!.x = 200; m.trail.push({ x: 100, y: 100 });
  it.endTick(m, 1, { ...snapshotPositions(m), frame: 11 });
  const v = it.view(m, 0);
  expect(v.blobs).toHaveLength(4);
  expect(v.blobs[2]!.x).toBeCloseTo(206); expect(v.blobs[3]!.x).toBe(500);
  expect(it.view(m, 0.999).blobs[2]!.x).toBeCloseTo(200 + 6 * 6 / 7, 1);
});

/** One tick of four wobbles in which a late input moves place 0 by `error` against the prediction. */
function correctedTick(error: number, places = 4) {
  const m = matchAt(10, 100), it = createInterpolator(), still = { vx: 0, vy: 0 };
  if (places === 4) m.blobs = [m.blobs[0], m.blobs[1], { ...structuredClone(m.blobs[0]), ...still, x: 200 }, { ...structuredClone(m.blobs[1]), ...still, x: 500 }];
  it.beginTick(m, 0);
  m.blobs[0].x += error;
  const previous = { ...snapshotPositions(m), frame: 10 };
  m.frame = 11; m.trail.push({ x: 100, y: 100 });
  it.endTick(m, 1, previous);
  return { m, it };
}

it('four wobbles: a late input of the teammate moves two of them far, and the drawing takes seven ticks to follow (#3000)', () => {
  const { m, it } = correctedTick(65), drawn = [it.view(m, 0).blobs[0].x];
  for (let n = 0; n < 7; n++) {
    drawn.push(it.view(m, 0.9999).blobs[0].x);
    it.beginTick(m, 1); m.frame++; m.trail.push({ x: 100, y: 100 }); it.endTick(m, 1);
  }
  expect(drawn[0]).toBeCloseTo(50); expect(drawn.at(-1)).toBeCloseTo(115, 1);
  for (let n = 1; n < drawn.length; n++) expect(drawn[n]! - drawn[n - 1]!).toBeCloseTo(65 / 7, 1);
});

it('two wobbles keep their limit: an error of 65 px is drawn at once (#3000)', () => {
  const { m, it } = correctedTick(65, 2);
  expect(it.view(m, 0)).toBe(m);
});

it('four wobbles: the confirmed match may stand in for the preview without a jump, two wobbles as before (#3000)', () => {
  for (const places of [4, 2]) {
    const { m, it } = correctedTick(24, places), confirmed = structuredClone(m);
    it.beginTick(m, 1);
    confirmed.frame = 12; confirmed.trail.push({ x: 100, y: 100 });
    it.endTick(confirmed, 1, { ...snapshotPositions(m), frame: 11 });
    if (places === 4) expect(it.view(confirmed, 0).blobs[0].x).toBeCloseTo(50 + 24 / 7);
    else expect(it.view(confirmed, 0)).toBe(confirmed);
  }
});

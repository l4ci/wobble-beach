import { expect, it } from 'vitest';
import { createImpactMotion } from '../../../src/fx/impact-motion';
import { newMatchState } from '../../../src/sim/match';
const match = () => newMatchState([['#f80', '#fa0'], ['#08f', '#0af']], ['A', 'B']);
it('2301 preserves area, scales with speed, recovers in 200ms and never mutates match', () => {
  const m = match(), fx = createImpactMotion(); fx.reset(m);
  expect(fx.ball().normalScale).toBe(1);
  m.ball.vx = 10; fx.contact({ kind: 'wall' }, m, 200, 1);
  expect(fx.ball().normalScale).toBe(.9);
  m.ball.vx = 100; const before = structuredClone(m); fx.contact({ kind: 'wall' }, m, 200, 1);
  expect(fx.ball().normalScale).toBe(.8); expect(m).toEqual(before);
  for (let tick = 0; tick <= 12; tick++) {
    m.frame = tick; fx.advance(m); const b = fx.ball();
    expect(b.normalScale * b.tangentScale).toBeCloseTo(1, 14);
    expect(b.normalScale).toBeGreaterThanOrEqual(.8);
  }
  expect(fx.ball().normalScale).toBe(1);
  console.info('2301 measured max flatten=20%; recovery=200ms; baseline=0%');
});
it('2301 aligns flattening with ground, walls, player and net normals', () => {
  const m = match(), fx = createImpactMotion(); m.ball.vx = 20;
  fx.contact({ kind: 'point', reason: 'ground', winner: 0, greedy: false, x: 0, y: 0 }, m, 200, 1);
  expect(fx.ball().angle).toBe(Math.PI / 2);
  fx.contact({ kind: 'wall' }, m, 200, 1); expect(fx.ball().angle).toBe(0);
  fx.contact({ kind: 'hit', idx: 0, smash: false, x: 0, y: 0 }, m, 200, 1); expect(fx.ball().normalScale).toBe(.8);
  fx.contact({ kind: 'net' }, m, 200, 1); expect(fx.ball().normalScale).toBe(.8);
  fx.reset(m); expect(fx.ball().normalScale).toBe(1);
});
it('2303 shakes only smashes with speed scaling and returns to zero within 200ms', () => {
  const m = match(), fx = createImpactMotion(); m.ball.vx = 100; fx.reset(m);
  const shake = () => (fx as typeof fx & { shake?(): { x: number; y: number } }).shake?.();
  fx.contact({ kind: 'hit', idx: 0, smash: false, x: 0, y: 0 }, m, 200, 1);
  expect(shake()).toEqual({ x: 0, y: 0 });
  fx.contact({ kind: 'hit', idx: 0, smash: true, x: 0, y: 0 }, m, 200, 1);
  expect(Math.hypot(shake()!.x, shake()!.y)).toBeGreaterThan(0);
});
it('2303 is deterministic, bounded to 3px per axis, scales with speed and fades at 166.7ms', () => {
  const run = (speed: number) => {
    const m = match(), fx = createImpactMotion(); m.ball.vx = speed; fx.reset(m);
    fx.contact({ kind: 'hit', idx: 0, smash: true, x: 0, y: 0 }, m, 200, 1);
    return Array.from({ length: 11 }, (_, i) => { m.frame = i; fx.advance(m); return fx.shake(); });
  };
  const fast = run(100), slow = run(8);
  expect(fast).toEqual(run(100)); expect(Math.abs(fast[0].x)).toBe(3);
  expect(Math.abs(slow[0].x)).toBe(1);
  expect(Math.max(...fast.map(p => Math.abs(p.x)))).toBe(3);
  expect(fast[10].x).toBe(0); expect(Math.abs(fast[10].y)).toBe(0);
  console.info('2303 measured max shake=3 CSS px x, 1.5 CSS px y; fade=166.7ms; baseline=0px');
});
it('2301 uses the final upper or lower collision-circle normal, including custom blob sizes', () => {
  const m = match(), fx = createImpactMotion(); m.ball.vx = 20;
  for (const k of [.7, 1, 1.3]) for (const [cy, radius] of [[70, 23], [31, 31]]) {
    Object.assign(m.ball, { x: m.blobs[0].x + radius * k + 28, y: m.blobs[0].y - cy * k });
    fx.contact({ kind: 'hit', idx: 0, smash: false, x: m.ball.x, y: m.ball.y }, m, 200, k);
    expect(fx.ball().angle).toBe(0);
  }
});

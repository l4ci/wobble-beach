import { expect, it } from 'vitest';
import { drawBall } from '../../../src/render/ball';
import { recordingCanvas } from '../fx/recording-canvas';

it('2301 transforms spin, skin and overlay together, leaving shadow and caller unchanged', () => {
  let depth = 0;
  const { ctx, methods: calls } = recordingCanvas({ keepState: false, handlers: {
    save: () => { depth++; }, restore: () => { depth--; },
    createRadialGradient: () => ({ addColorStop() {} }),
  } });
  const ball = { x: 100, y: 120, ang: .7, vx: 10, vy: 0, grounded: false, lastHitBy: -1 as const };
  drawBall(ctx, ball, 28, { sx: 1, sy: 1 }, { draw: () => { calls.push({ op: 'skin', args: [] }); }, overlay: () => { calls.push({ op: 'overlay', args: [] }); } }, 500, { angle: Math.PI / 2, normalScale: .8, tangentScale: 1.25 });
  const names = calls.map(c => c.op);
  expect(names.indexOf('ellipse')).toBeLessThan(names.indexOf('scale'));
  expect(calls.find(c => c.op === 'scale')?.args).toEqual([.8, 1.25]);
  expect(calls.filter(c => c.op === 'rotate').map(c => c.args[0])).toEqual([Math.PI / 2, -Math.PI / 2, .7, .7]);
  expect(names.indexOf('scale')).toBeLessThan(names.indexOf('skin'));
  expect(names.indexOf('skin')).toBeLessThan(names.indexOf('overlay'));
  expect(depth).toBe(0); expect(names.at(-1)).toBe('restore');
});

import { expect, it } from 'vitest';
import { drawBall } from '../../../src/render/ball';

it('2301 transforms spin, skin and overlay together, leaving shadow and caller unchanged', () => {
  const calls: { name: string; args: unknown[] }[] = [];
  let depth = 0;
  const ctx = new Proxy({}, { get: (_, name: string) => (...args: unknown[]) => {
    calls.push({ name, args });
    if (name === 'save') depth++; if (name === 'restore') depth--;
    if (name === 'createRadialGradient') return { addColorStop() {} };
    return undefined;
  }, set: () => true }) as CanvasRenderingContext2D;
  const ball = { x: 100, y: 120, ang: .7, vx: 10, vy: 0, grounded: false, lastHitBy: -1 as const };
  drawBall(ctx, ball, 28, { sx: 1, sy: 1 }, { draw: () => { calls.push({ name: 'skin', args: [] }); }, overlay: () => { calls.push({ name: 'overlay', args: [] }); } }, 500, { angle: Math.PI / 2, normalScale: .8, tangentScale: 1.25 });
  const names = calls.map(c => c.name);
  expect(names.indexOf('ellipse')).toBeLessThan(names.indexOf('scale'));
  expect(calls.find(c => c.name === 'scale')?.args).toEqual([.8, 1.25]);
  expect(calls.filter(c => c.name === 'rotate').map(c => c.args[0])).toEqual([Math.PI / 2, -Math.PI / 2, .7, .7]);
  expect(names.indexOf('scale')).toBeLessThan(names.indexOf('skin'));
  expect(names.indexOf('skin')).toBeLessThan(names.indexOf('overlay'));
  expect(depth).toBe(0); expect(names.at(-1)).toBe('restore');
});

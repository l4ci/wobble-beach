import { describe, expect, it } from 'vitest';
import { GROUND } from '../../../src/config/constants';
import type { Gimmick } from '../../../src/fx/gimmicks';
import { KITE_BOAT_Y, kiteBoatX } from '../../../src/fx/gimmick-geometry';
import { drawKiteBoats, drawSkyGimmicks } from '../../../src/render/gimmicks';
import { seededRng } from '../../../src/sim/rng';

type Call = { fn: string; args: unknown[] };
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const ctx = new Proxy({}, {
    get: (_t, p: string) => (...args: unknown[]) => { calls.push({ fn: p, args }); },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}
const kite = (dir: 1 | -1): Gimmick => ({ type: 'kite', dir, t: 0, x: 400, y: 100, v: 0.6, done: false, col: ['#f00', '#ff0'] }) as Gimmick;
const stringEnd = (calls: Call[]) => calls.find(c => c.fn === 'quadraticCurveTo')!.args.slice(2) as number[];

describe('Drachen-Boot', () => {
  it('with sea, the line ends at the boat on the horizon edge', () => {
    for (const dir of [1, -1] as const) {
      const g = kite(dir), { ctx, calls } = recorder();
      drawSkyGimmicks(ctx, [g], 'k', seededRng(1), true);
      expect(stringEnd(calls)).toEqual([kiteBoatX(g), KITE_BOAT_Y - 8]);
    }
  });
  it('without sea, the line stays as before, without a boat', () => {
    const g = kite(1), { ctx, calls } = recorder();
    drawSkyGimmicks(ctx, [g], 'k', seededRng(1), false);
    expect(stringEnd(calls)).toEqual([g.x - 260, GROUND + 60]);
    const b = recorder();
    drawKiteBoats(b.ctx, [g], false);
    expect(b.calls).toHaveLength(0);
  });
  it('the boat sits at the despawn edge outside the frame when the kite leaves', () => {
    const x1 = 800;
    const g = { ...kite(1), x: x1 + 220 };
    expect(kiteBoatX(g)).toBeGreaterThan(x1 + 20);
    const l = { ...kite(-1), x: -220 };
    expect(kiteBoatX(l)).toBeLessThan(-20);
  });
  it('draws the boat only with sea', () => {
    const { ctx, calls } = recorder();
    drawKiteBoats(ctx, [kite(1)], true);
    expect(calls.some(c => c.fn === 'translate' && c.args[0] === kiteBoatX(kite(1)))).toBe(true);
  });
});

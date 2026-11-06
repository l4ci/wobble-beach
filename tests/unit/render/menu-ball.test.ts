import { describe, expect, it } from 'vitest';
import { homeBallPlacement, restingMenuBall } from '../../../src/render/menu-ball';

describe('resting menu prop', () => {
  it('has no velocity, angle or dependency on simulation ball state', () => {
    expect(restingMenuBall(106)).toEqual({ ground: 500, ball: { x: 106, y: 472, vx: 0, vy: 0, ang: 0, grounded: true, lastHitBy: -1 } });
  });
  it('uses a lower sand patch when the short portrait menu covers the ground line', () => {
    const width = 320, height = 568;
    const blockers = [
      { left: 0, right: 320, top: 24, bottom: 220 },
      { left: 16, right: 304, top: 250, bottom: 458 },
      { left: 108, right: 304, top: 498, bottom: 552 },
      { left: 16, right: 84, top: 530, bottom: 554 },
    ];
    const prop = homeBallPlacement(width, height, 200, blockers);
    const { s, ox, oy } = prop.transform!;
    const x = prop.ball.x * s + ox, y = prop.ball.y * s + oy, r = 28 * s;
    expect(prop.ground).toBeGreaterThan(500);
    for (const b of blockers) expect(x + r + 8 <= b.left || x - r - 8 >= b.right || y + r + 8 <= b.top || y - r - 8 >= b.bottom).toBe(true);
    expect(prop.ball.y + 28).toBe(prop.ground);
    expect(prop).toEqual(homeBallPlacement(width, height, 200, blockers));
  });
});

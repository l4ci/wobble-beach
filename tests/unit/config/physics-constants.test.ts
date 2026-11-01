import { describe, expect, it } from 'vitest';
import { BALL_G0, BLOB_G0, BLOB_G_HOLD0, BALL_R0, BLOB_JUMP, BLOB_SPEED } from '../../../src/config/constants';
import { effBallR } from '../../../src/config/rules';

// #51 / #52 / #89: Ball Radius 28 (war +10 % = 26.4), Blob Lauf/Sprung +5 %. Gravitation bleibt.
describe('physics base constants', () => {
  it('ball radius base is 28 (legacy 24)', () => { expect(BALL_R0).toBe(28); });
  it('blob run speed is 5 % above legacy 5.2', () => { expect(BLOB_SPEED).toBeCloseTo(5.46, 10); });
  it('blob jump velocity is 5 % above legacy -14.2', () => { expect(BLOB_JUMP).toBeCloseTo(-14.91, 10); });
  it('gravity values are unchanged', () => {
    expect(BALL_G0).toBe(0.28); expect(BLOB_G0).toBe(0.62); expect(BLOB_G_HOLD0).toBe(0.42);
  });
  it('custom ball multiplier 1 yields the new base', () => {
    expect(effBallR({ custom: { ball: 1 } } as never)).toBeCloseTo(28, 10);
  });
});

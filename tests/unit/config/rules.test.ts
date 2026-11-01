import { describe, expect, it } from 'vitest';
import { BALL_R0, BALL_G0, BLOB_G0, BLOB_G_HOLD0 } from '../../../src/config/constants';
import {
  CUSTOM_DEFAULT, blobG, effBallR, effMaxTouches, effTarget, speedFactor, type RuleInputs,
} from '../../../src/config/rules';

const base = (o: Partial<RuleInputs> = {}): RuleInputs => ({
  mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, targetScore: 15, setsMode: 1, ...o,
});

describe('rules', () => {
  it('speedFactor returns 1.25 when turbo and custom off', () => {
    expect(speedFactor(base({ turbo: true }))).toBe(1.25);
    expect(speedFactor(base())).toBe(1);
  });
  it('speedFactor returns custom.speed when mode 2p and custom.on', () => {
    const r = base({ mode: '2p', turbo: true, custom: { ...CUSTOM_DEFAULT, on: true, speed: 1.6 } });
    expect(speedFactor(r)).toBe(1.6);
  });
  it('effTarget returns 10 when turbo', () => {
    expect(effTarget(base({ turbo: true, targetScore: 10 }))).toBe(10);
  });
  it('effTarget returns custom.points when mode 2p and custom.on', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, points: 7 };
    expect(effTarget(base({ mode: '2p', custom, targetScore: 15 }))).toBe(7);
  });
  it('effTarget ignores custom when mode is not 2p', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, points: 7 };
    expect(effTarget(base({ mode: 'bot', custom, targetScore: 15 }))).toBe(15);
  });
  it('effBallR scales BALL_R0 by custom.ball only in 2p', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, ball: 1.5 };
    expect(effBallR(base({ mode: '2p', custom }))).toBe(BALL_R0 * 1.5);
    expect(effBallR(base({ mode: 'bot', custom }))).toBe(BALL_R0);
  });
  it('blobG uses hold gravity', () => {
    expect(blobG(base(), true)).toBe(BLOB_G_HOLD0);
    expect(blobG(base(), false)).toBe(BLOB_G0);
  });
  it('effMaxTouches uses custom.touches only in custom 2p', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, touches: 5 };
    expect(effMaxTouches(base({ mode: '2p', custom }))).toBe(5);
    expect(effMaxTouches(base())).toBe(3);
    expect(BALL_G0).toBe(0.28);
  });
});

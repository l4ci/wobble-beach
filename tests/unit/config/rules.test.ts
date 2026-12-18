import { describe, expect, it } from 'vitest';
import { BALL_R0, BALL_G0 } from '../../../src/config/constants';
import {
  CUSTOM_DEFAULT, customOn, effBallR, effMaxTouches, effTarget, speedFactor, type RuleInputs,
} from '../../../src/config/rules';

const base = (o: Partial<RuleInputs> = {}): RuleInputs => ({
  mode: 'bot', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, ...o,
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
    expect(effTarget(base({ turbo: true }))).toBe(10);
  });
  it('effTarget returns custom.points when mode 2p and custom.on', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, points: 7 };
    expect(effTarget(base({ mode: '2p', custom }))).toBe(7);
  });
  it('effTarget returns custom.points in a Custom tournament (#1667)', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, points: 21 };
    expect(effTarget(base({ mode: 'tournament', custom }))).toBe(21);
    expect(effTarget(base({ mode: 'tournament', custom: { ...custom, on: false } }))).toBe(15);
  });
  it('a Custom tournament takes speed and points from Custom only, also with Turbo on (#1667)', () => {
    const r = base({ mode: 'tournament', turbo: true, custom: { ...CUSTOM_DEFAULT, on: true, speed: 1.5, points: 21 } });
    expect(speedFactor(r)).toBe(1.5);
    expect(effTarget(r)).toBe(21);
    expect(speedFactor(base({ mode: 'tournament', turbo: true }))).toBe(1.25);
  });
  it('customOn is true for bot, bots and tournament with custom.on, false with custom off', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true };
    expect(customOn(base({ mode: 'bot', custom }))).toBe(true);
    expect(customOn(base({ mode: 'tournament', custom }))).toBe(true);
    expect(customOn(base({ mode: 'tournament' }))).toBe(false);
    expect(customOn(base({ mode: 'bots', custom }))).toBe(true);
    expect(customOn(base({ mode: 'bots' }))).toBe(false);
    expect(customOn(base({ mode: 'bot' }))).toBe(false);
  });
  it('effTarget returns custom.points in a bot match', () => {
    expect(effTarget(base({ mode: 'bot', custom: { ...CUSTOM_DEFAULT, on: true, points: 7 } }))).toBe(7);
  });
  it('effBallR scales BALL_R0 by custom.ball, also in a Custom tournament and bot versus bot', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, ball: 1.5 };
    expect(effBallR(base({ mode: '2p', custom }))).toBe(BALL_R0 * 1.5);
    expect(effBallR(base({ mode: 'tournament', custom }))).toBe(BALL_R0 * 1.5);
    expect(effBallR(base({ mode: 'bots', custom }))).toBe(BALL_R0 * 1.5);
  });

  it('effMaxTouches uses custom.touches only in custom 2p', () => {
    const custom = { ...CUSTOM_DEFAULT, on: true, touches: 5 };
    expect(effMaxTouches(base({ mode: '2p', custom }))).toBe(5);
    expect(effMaxTouches(base())).toBe(3);
    expect(BALL_G0).toBe(0.28);
  });
});

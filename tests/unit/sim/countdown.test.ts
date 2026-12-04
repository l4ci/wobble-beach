import { describe, expect, it, vi } from 'vitest';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { GROUND } from '../../../src/config/constants';
import { IDLE } from '../../../src/sim/input-frame';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { configFromRules } from '../../../src/sim/replay';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame } from '../../../src/sim/types';

const active: InputFrame = { ...IDLE, right: true, axis: 1, jump: true, jumpPressed: true, dragX: 350 };
const fresh = (mode: 'bot' | 'bots' | '2p' | 'tournament' | 'online' = '2p') => {
  const cfg = configFromRules({ mode, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 });
  const m = newMatchState([['a', 'b'], ['c', 'd']], ['P1', 'P2']), rng = seededRng(42);
  restartMatch(m, cfg, rng);
  return { m, cfg, rng };
};

describe('opening countdown (#1889)', () => {
  it.each(['bot', 'bots', '2p', 'tournament', 'online'] as const)('%s: ignores human and bot control until the first serve tick', mode => {
    const { m, cfg, rng } = fresh(mode), blobs = structuredClone(m.blobs), bots = structuredClone(m.bots);
    const drive = vi.fn(() => ({ axis: 1, jump: true, jumpHold: true, speed: 1 }));
    for (let tick = 0; tick < 180; tick++) {
      const events = stepMatch(m, cfg, [active, active], rng, drive);
      expect(m.blobs, `tick ${tick + 1}`).toEqual(blobs);
      expect(events.some(e => e.kind === 'jump' || e.kind === 'land' || e.kind === 'hit')).toBe(false);
    }
    expect(drive).not.toHaveBeenCalled();
    expect(m.bots).toEqual(bots);
    expect(m.phase).toBe('serve');
    expect(m.timer).toBe(45);
    expect(m.blobs.map(b => [b.x, b.y, b.onGround])).toEqual([[200, GROUND, true], [600, GROUND, true]]);
    expect(m.ball).toMatchObject({ x: 200, vx: 0, vy: 0, grounded: false });
    expect(m.ball.y).toBeGreaterThanOrEqual(196);
    expect(m.ball.y).toBeLessThanOrEqual(204);
    const events = stepMatch(m, cfg, [active, active], rng, drive);
    expect(m.blobs.every(b => b.x > (b === m.blobs[0] ? 200 : 600) && b.y < GROUND)).toBe(true);
    expect(events.filter(e => e.kind === 'jump')).toHaveLength(2);
  });

  it('does not buffer a jump pressed and released during the countdown, including its last tick', () => {
    const { m, cfg, rng } = fresh();
    for (let tick = 0; tick < 180; tick++) stepMatch(m, cfg, [active, active], rng);
    const events = stepMatch(m, cfg, [IDLE, IDLE], rng);
    expect(events.some(e => e.kind === 'jump')).toBe(false);
    expect(m.blobs.every(b => b.onGround && b.y === GROUND && b.vy === 0)).toBe(true);
  });

  it('uses the same 45-tick idle serve wait after the countdown, a point and a set', () => {
    const ticksToDrop = (phase: 'countdown' | 'point' | 'setend') => {
      const { m, cfg, rng } = fresh();
      if (phase === 'countdown') for (let i = 0; i < 180; i++) stepMatch(m, cfg, [IDLE, IDLE], rng);
      else { m.phase = phase; m.timer = 1; stepMatch(m, cfg, [IDLE, IDLE], rng); }
      let ticks = 0;
      while (m.phase === 'serve' && ticks < 100) { stepMatch(m, cfg, [IDLE, IDLE], rng); ticks++; }
      expect(m.phase).toBe('play');
      expect(m.ball.vy).toBeGreaterThan(0);
      return ticks;
    };
    expect([ticksToDrop('countdown'), ticksToDrop('point'), ticksToDrop('setend')]).toEqual([45, 45, 45]);
  });
});

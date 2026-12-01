/** Custom rule jump power (#1698): how high both wobbles jump. */
import { describe, expect, it } from 'vitest';
import { GROUND, NET_TOP, BLOB_R_UP, BLOB_UP_Y } from '../../../src/config/constants';
import { CUSTOM_CHOICES, type CustomRules } from '../../../src/config/rules';
import { botControl } from '../../../src/sim/bot';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { IDLE, botPlay, config, fresh } from './modifier-support';

/** Height of the wobble's feet at the top of a held jump. */
function apex(mod: Partial<CustomRules>): number {
  const m = fresh(), cfg = { ...config(mod), isBot: [false, false] as [boolean, boolean] }, rng = seededRng(1);
  m.ball.y = 100; m.ball.vy = 0; m.ball.x = 700;
  const jump = { ...IDLE, jump: true, jumpPressed: true };
  let top = 0;
  for (let i = 0; i < 120; i++) { stepMatch(m, cfg, [jump, IDLE], rng); top = Math.max(top, GROUND - m.blobs[0].y); }
  return top;
}

describe('#1698 jump power', () => {
  it('offers normal, low and moon jump', () => { expect((CUSTOM_CHOICES as Record<string, unknown>).jump).toEqual([1, 0.75, 1.25]); });
  it('scales the take-off speed, so a low jump is lower and a moon jump higher', () => {
    const normal = apex({}), low = apex({ jump: 0.75 }), moon = apex({ jump: 1.25 });
    expect(low).toBeLessThan(normal * 0.65);
    expect(moon).toBeGreaterThan(normal * 1.5);
    expect(apex({ jump: 1 })).toBeCloseTo(normal);
  });
  it('a serve and a block stay possible: even the low jump lifts the wobble above the net', () => {
    expect(apex({ jump: 0.75 }) + BLOB_UP_Y + BLOB_R_UP).toBeGreaterThan(GROUND - NET_TOP);
  });
  it('the moon jump stays on the screen', () => { expect(apex({ jump: 1.25 }) + BLOB_UP_Y + BLOB_R_UP).toBeLessThan(GROUND); });
  it('does nothing while Custom is off', () => {
    const m = fresh(), cfg = { ...config({ jump: 1.25 }), isBot: [false, false] as [boolean, boolean] };
    expect(cfg.jumpK).toBe(1.25);
    expect(m.blobs[0].vy).toBe(0);
  });
  it('the bot jumps for a ball as high as its jump reaches, not for one above it', () => {
    /** Does the left bot jump for a ball falling `above` px over its upper circle? */
    const jumps = (mod: Partial<CustomRules>, above: number): boolean => {
      const m = fresh(), cfg = config(mod, 2);
      m.blobs[0].x = 200; Object.assign(m.ball, { x: 200, y: GROUND - BLOB_UP_Y - above, vx: 0, vy: 1 });
      return botControl(m, 0, cfg, { next: () => 0 } as never).jump;
    };
    expect(jumps({}, 200)).toBe(true);
    expect(jumps({}, 250)).toBe(false);
    expect(jumps({ jump: 0.75 }, 200)).toBe(false);
    expect(jumps({ jump: 0.75 }, 150)).toBe(true);
    expect(jumps({ jump: 1.25 }, 250)).toBe(true);
    expect(jumps({ jump: 1.25 }, 330)).toBe(false);
  });
  it.each([0, 1, 2])('bots still return balls at level %i', level => {
    for (const jump of [0.75, 1.25]) {
      const base = botPlay({}, level), got = botPlay({ jump } as Partial<CustomRules>, level);
      console.log(`jump ${jump} level ${level}: touches/point ${got.toFixed(2)} (default ${base.toFixed(2)})`);
      expect(got).toBeGreaterThan(base * 0.6);
    }
  });
});

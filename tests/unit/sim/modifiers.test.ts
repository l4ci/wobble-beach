/** Custom-rule modifiers net height (#1691), bounce (#1692) and wobble size (#1693). */
import { describe, expect, it } from 'vitest';
import { eventRulePredicates, weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_CHOICES, CUSTOM_DEFAULT, customDiffers, samePlayRules, type CustomRules } from '../../../src/config/rules';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import { setLang } from '../../../src/i18n';
import { decodeSettings, defaultSettings } from '../../../src/storage/settings-codec';
import { changedRuleRows } from '../../../src/ui/components/custom-rule-rows';
import { ruleChanges } from '../../../src/ui/components/rule-pills';
import { BLOB_R_LOW, BLOB_UP_Y, BLOB_R_UP, GROUND, NET_TOP, NET_W, NET_X } from '../../../src/config/constants';
import { updateBall } from '../../../src/sim/ball';
import { updateBlob } from '../../../src/sim/blob';
import { blobBallCollision } from '../../../src/sim/collision';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { predict } from '../../../src/sim/predict';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, MatchConfig, MatchState } from '../../../src/sim/types';
import { cfgFrom } from './helpers';

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
type Mod = Partial<Record<'net' | 'bounce' | 'blob' | 'gravity' | 'ball', number>>;
const config = (mod: Mod = {}, level = 1): MatchConfig => ({
  ...cfgFrom({ mode: 'bot', turbo: false, setsMode: 1, level, custom: { ...CUSTOM_DEFAULT, on: true, ...mod } as CustomRules }),
});
const fresh = (): MatchState => { const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']); m.phase = 'play'; return m; };

describe('#1691 net height', () => {
  const shoot = (mod: Mod, y: number) => {
    const m = fresh(); Object.assign(m.ball, { x: NET_X - NET_W / 2 - 28 - 4, y, vx: 8, vy: -0.28 });
    updateBall(m, config(mod), []);
    return m.ball.vx;
  };
  it('a low net lets pass a ball that the normal net stops; a high net stops a ball that passes', () => {
    expect(shoot({}, NET_TOP + 20)).toBeLessThan(0);
    expect(shoot({ net: 0.7 }, NET_TOP + 20)).toBeGreaterThan(0);
    expect(shoot({}, NET_TOP - 40)).toBeGreaterThan(0);
    expect(shoot({ net: 1.3 }, NET_TOP - 40)).toBeLessThan(0);
  });
  it('the bot prediction uses the same net', () => {
    const m = fresh(); Object.assign(m.ball, { x: 300, y: NET_TOP - 40, vx: 8, vy: -2 });
    expect(predict(m, config({ net: 1.3 }), 420).x).toBeLessThan(NET_X);
    expect(predict(m, config(), 420).x).toBeGreaterThan(NET_X);
  });
});

describe('#1692 bounce', () => {
  const wall = (mod: Mod) => {
    const m = fresh(); Object.assign(m.ball, { x: 30, y: 200, vx: -10, vy: 0 });
    updateBall(m, config(mod), []);
    return m.ball.vx;
  };
  const hit = (mod: Mod) => {
    const m = fresh(); const b = m.blobs[0];
    Object.assign(m.ball, { x: b.x, y: GROUND - BLOB_UP_Y - BLOB_R_UP - 10, vx: 0, vy: 5 });
    blobBallCollision(m, 0, config(mod), seededRng(1), []);
    return -m.ball.vy;
  };
  it('a heavy ball keeps less speed at wall and wobble, a bouncy ball more at the wobble', () => {
    expect(wall({ bounce: 0.8 })).toBeCloseTo(8);
    expect(wall({ bounce: 1.2 })).toBeCloseTo(10);   // a wall never adds speed
    expect(hit({ bounce: 0.8 })).toBeCloseTo(hit({}) * 0.8);
    expect(hit({ bounce: 1.2 })).toBeCloseTo(hit({}) * 1.2);
  });
  it('differs from gravity and ball size, which leave the speed after a hit alone', () => {
    expect(hit({ gravity: 1.4 })).toBeCloseTo(hit({}));
    expect(hit({ ball: 1.6 })).toBeCloseTo(hit({}));
    expect(hit({ gravity: 0.55, ball: 0.7, bounce: 0.8 })).toBeCloseTo(hit({}) * 0.8);
  });
});

describe('#1693 wobble size', () => {
  const touches = (mod: Mod, height: number) => {
    const m = fresh(); const b = m.blobs[0];
    Object.assign(m.ball, { x: b.x, y: GROUND - height, vx: 0, vy: 1 });
    blobBallCollision(m, 0, config(mod), seededRng(1), []);
    return m.touches[0];
  };
  it('scales collision', () => {
    expect(touches({}, 120)).toBe(1);
    expect(touches({ blob: 0.75 }, 120)).toBe(0);
    expect(touches({}, 140)).toBe(0);
    expect(touches({ blob: 1.35 }, 140)).toBe(1);
  });
  it('scales the wall and net clamp', () => {
    for (const k of [0.75, 1.35]) {
      const m = fresh(), left = { left: true, right: false, jump: false, jumpHold: false, speed: 1 };
      for (let i = 0; i < 100; i++) updateBlob(m.blobs[0], 0, left, config({ blob: k }), i, []);
      expect(m.blobs[0].x).toBeCloseTo(BLOB_R_LOW * k);
    }
  });
});

/** Bot against bot: touches per point and share of balls that cross the net before the point ends. */
function botPlay(mod: Mod, level: number): { touchesPerPoint: number; points: number } {
  let touches = 0, points = 0;
  for (const seed of [1, 42, 1337]) {
    const cfg: MatchConfig = { ...config(mod, level), isBot: [true, true] };
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), rng = seededRng(seed);
    restartMatch(m, cfg, rng);
    for (let i = 0; i < 60 * 60 * 10 && m.phase !== 'over'; i++) {
      for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) { if (e.kind === 'hit') touches++; if (e.kind === 'point') points++; }
    }
  }
  return { touchesPerPoint: touches / points, points };
}

describe('bots return balls with every modifier choice', () => {
  const cases: Mod[] = [
    ...CUSTOM_CHOICES.net?.slice(1).map(net => ({ net })) ?? [],
    ...CUSTOM_CHOICES.bounce?.slice(1).map(bounce => ({ bounce })) ?? [],
    ...CUSTOM_CHOICES.blob?.slice(1).map(blob => ({ blob })) ?? [],
  ];
  it('offers two non-default choices for each modifier', () => { expect(cases).toHaveLength(6); });
  it.each(cases.flatMap(mod => [0, 1, 2].map(level => ({ mod, level, name: JSON.stringify(mod) }))))(
    '$name level $level', ({ mod, level, name }) => {
      const base = botPlay({}, level), got = botPlay(mod, level);
      console.log(`${name} level ${level}: touches/point ${got.touchesPerPoint.toFixed(2)} (default ${base.touchesPerPoint.toFixed(2)})`);
      expect(got.touchesPerPoint).toBeGreaterThan(base.touchesPerPoint * 0.6);
    });
});

describe('the modifiers reach every rule path', () => {
  const custom = { ...CUSTOM_DEFAULT, on: true, net: 1.3, bounce: 0.8, blob: 1.35 };
  const old = { on: true, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 } as CustomRules;
  const rules = (c: CustomRules) => ({ mode: 'bot' as const, turbo: false, setsMode: 1 as const, custom: c });

  it('rules without the fields, and Custom off, play as the default', () => {
    for (const r of [rules(old), rules({ ...custom, on: false })]) expect(cfgFrom(r)).toMatchObject({ netTop: NET_TOP, bounceK: 1, blobK: 1 });
    expect(samePlayRules(rules(old), rules({ ...CUSTOM_DEFAULT, on: true }))).toBe(true);
    expect(samePlayRules(rules(old), rules(custom))).toBe(false);
    expect(decodeSettings(JSON.stringify({ custom: old }), defaultSettings()).custom).toMatchObject({ net: 1, bounce: 1, blob: 1 });
  });
  it('a changed modifier shows as a pause row and a pill and makes a house rule', () => {
    setLang('en');
    expect(changedRuleRows(custom).map(r => r.value)).toEqual(['High', 'Heavy', 'Giant']);
    expect(ruleChanges(rules(custom)).map(p => p.label)).toEqual(['Net height ×1.3', 'Bounce ×0.8', 'Wobble size ×1.35']);
    expect(ruleChanges(rules({ ...CUSTOM_DEFAULT, on: true }))).toEqual([]);
    for (const mod of [{ net: 0.7 }, { bounce: 1.2 }, { blob: 0.75 }]) expect(customDiffers({ ...CUSTOM_DEFAULT, on: true, ...mod })).toBe(true);
  });
  it('a weekly event rule set can carry them', () => {
    const event = { ...weeklyEventAt(1767571200000), rules: { ...weeklyEventAt(1767571200000).rules, net: 0.7 as const, blob: 1.35 as const } };
    expect(cfgFrom(eventRuleInputs(event, 'bot'))).toMatchObject({ netTop: GROUND - Math.round((GROUND - NET_TOP) * 0.7), blobK: 1.35 });
    expect(eventRulePredicates(event).map(p => p.property)).toEqual(expect.arrayContaining(['net', 'blob']));
  });
});

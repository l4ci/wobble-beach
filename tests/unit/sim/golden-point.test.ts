/** Custom rule golden point (#1694): one point decides the set. */
import { describe, expect, it } from 'vitest';
import { CUSTOM_CHOICES, customDiffers, effDeuce, effTarget, podiumCounts, samePlayRules, CUSTOM_DEFAULT, type CustomRules } from '../../../src/config/rules';
import { fullMatchOf, gameAwards } from '../../../src/profile/economy';
import { gameResultOf } from '../../../src/profile/canonical-match';
import { decodeSettings, defaultSettings } from '../../../src/storage/settings-codec';
import { config, fresh, rulesOf, score } from './modifier-support';

const golden = { golden: true } as Partial<CustomRules>;

describe('#1694 golden point', () => {
  it('is an on/off rule that defaults to off', () => {
    expect((CUSTOM_CHOICES as Record<string, unknown>).golden).toEqual([false, true]);
    expect((CUSTOM_DEFAULT as unknown as Record<string, unknown>).golden).toBe(false);
  });
  it('the first point ends the set, whatever the points and deuce rules say', () => {
    const m = fresh(), cfg = config({ ...golden, points: 21, deuce: true });
    expect(score(m, 1, cfg).some(e => e.kind === 'gameOver')).toBe(true);
    expect(effTarget(rulesOf({ ...golden, points: 21 }))).toBe(1);
    expect(effDeuce(rulesOf({ ...golden, deuce: true }))).toBe(false);
  });
  it('off, or Custom off, plays as before', () => {
    const m = fresh();
    expect(score(m, 1, config()).some(e => e.kind === 'gameOver')).toBe(false);
    expect(effTarget({ ...rulesOf(golden), custom: { ...CUSTOM_DEFAULT, ...golden } })).toBe(15);
  });
  it('is a short custom match: no streak, no prize, scaled XP, no set gold', () => {
    const r = rulesOf(golden);
    expect(fullMatchOf(r)).toBe(false);
    expect(podiumCounts(r.custom)).toBe(false);
    const result = gameResultOf({ winner: 0, state: { score: [1, 0], sets: [1, 0], setScores: [[1, 0]], maxDeficit: [0, 0], playSeconds: 3 }, stats: { longest: 1, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] } }, { mode: 'bot', rules: r, botLevel: 1 });
    const [won] = gameAwards(result, [true, true]);
    expect(won).toMatchObject({ goldSets: 0, xp: 7 });   // 2 for the point + 80/15 flat match XP
  });
  it('counts as a custom match and loads as the default when absent', () => {
    expect(customDiffers({ ...CUSTOM_DEFAULT, on: true, ...golden })).toBe(true);
    expect(samePlayRules(rulesOf(), rulesOf(golden))).toBe(false);
    const old = { on: true, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3 };
    expect(decodeSettings(JSON.stringify({ custom: old }), defaultSettings()).custom).toMatchObject({ golden: false });
  });
});

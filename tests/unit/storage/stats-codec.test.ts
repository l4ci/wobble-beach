import { describe, expect, it } from 'vitest';
import { COUNTER_KEYS, decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { SAVE_REWARD_STREAK_MAX } from '../../../src/config/save-limits';
import { newProfileStats } from '../../../src/profile/model';

describe('stats codec', () => {
  it('defaults old saves to zero watched seconds and preserves fractional watching time', () => {
    expect(decodeStats('{"games":4}')).toMatchObject({ botWatchSeconds: 0 });
    const st = Object.assign(newProfileStats(), { botWatchSeconds: 599.75 });
    expect(decodeStats(encodeStats(st))).toEqual(st);
    for (const botWatchSeconds of [-1, null, '600', Number.MAX_VALUE * 2]) {
      expect(decodeStats(JSON.stringify({ botWatchSeconds }))).toMatchObject({ botWatchSeconds: 0 });
    }
  });
  it('absent, corrupt and non-object input yield defaults', () => {
    for (const raw of [null, '', '{bad', 'null', '5', '"x"', '[1]']) expect(decodeStats(raw), String(raw)).toEqual(newProfileStats());
  });
  it('partial input merges over defaults', () => {
    expect(decodeStats('{"games":4}')).toEqual({ ...newProfileStats(), games: 4 });
  });
  it('round-trips', () => {
    const s = { ...newProfileStats(), games: 9, secret: { owl: 1 } };
    expect(decodeStats(encodeStats(s))).toEqual(s);
  });
  it('gold and xp default to 0 and clamp to integers >= 0', () => {
    expect(decodeStats('{"games":1}')).toMatchObject({ gold: 0, xp: 0 });
    expect(decodeStats('{"gold":-5,"xp":"abc"}')).toMatchObject({ gold: 0, xp: 0 });
    expect(decodeStats('{"gold":12.7,"goldEarned":20,"xp":null}')).toMatchObject({ gold: 12, xp: 0 });
    expect(decodeStats('{"gold":"40","xp":Infinity}'.replace('Infinity', '1e999'))).toMatchObject({ gold: 0, xp: 0 });
    expect(decodeStats('{"gold":40,"goldEarned":40,"xp":250}')).toMatchObject({ gold: 40, xp: 250 });
    expect(decodeStats('{"gold":40,"xp":250}')).toMatchObject({ gold: 0, xp: 250 }); // gold never exceeds goldEarned (absent = 0)
  });
  it('link-join fields stay absent until used and are sanitized', () => {
    expect(decodeStats('{"games":1}')).not.toHaveProperty('linkJoins');
    expect(decodeStats('{"games":1}')).not.toHaveProperty('inviteToken');
    const bad = decodeStats('{"linkJoins":["a",5,"a","b"],"inviteToken":7}');
    expect(bad.linkJoins).toEqual(['a', 'b']);
    expect(bad).not.toHaveProperty('inviteToken');
    const many = JSON.stringify({ linkJoins: Array.from({ length: 30 }, (_, i) => `h${i}`), inviteToken: 'tok' });
    const st = decodeStats(many);
    expect(st.linkJoins).toHaveLength(16);
    expect(st.linkJoins![15]).toBe('h29');
    expect(st.inviteToken).toBe('tok');
  });
  it('rewardStreak stays absent until used so old bodies re-encode byte for byte (297)', () => {
    const old = JSON.stringify({ ...newProfileStats(), games: 3 });
    expect('rewardStreak' in decodeStats(old)).toBe(false);
    expect(encodeStats(decodeStats(old))).toBe(old);
  });
  it('rewardLevel stays absent until used, floors fractions and drops invalid values (943)', () => {
    expect('rewardLevel' in decodeStats('{"gold":0,"xp":0}')).toBe(false);
    expect(decodeStats('{"rewardLevel":4.9}')).toMatchObject({ rewardLevel: 4 });
    for (const v of [-1, 'x', null, true, [], {}, 1e999]) expect('rewardLevel' in decodeStats(JSON.stringify({ rewardLevel: v })), String(v)).toBe(false);
  });
  it('careerStep stays absent until used, so a stats document without it re-encodes to identical bytes (1725)', () => {
    const old = JSON.stringify({ ...newProfileStats(), games: 3, wins: 2 });
    expect('careerStep' in decodeStats(old)).toBe(false);
    expect(encodeStats(decodeStats(old))).toBe(old);
    const used = JSON.stringify({ ...newProfileStats(), careerStep: 7 });
    expect(encodeStats(decodeStats(used))).toBe(used);
  });
  it('reads a stored careerStep below zero, above twenty or not whole as the nearest valid step and drops non-numbers (1725)', () => {
    const step = (v: unknown) => decodeStats(JSON.stringify({ careerStep: v })).careerStep;
    expect([step(-3), step(25), step(3.4), step(3.6), step(0), step(20)]).toEqual([0, 20, 3, 4, 0, 20]);
    for (const v of ['x', '5', null, true, [], {}]) expect('careerStep' in decodeStats(JSON.stringify({ careerStep: v })), String(v)).toBe(false);
  });
  it('2976 runBest stays absent until the first win, and only whole wins a run can have are read', () => {
    const best = (v: unknown) => decodeStats(JSON.stringify({ runBest: v })).runBest;
    expect([best(1), best(7.8), best(1e9), best(999)]).toEqual([1, 7, 999, 999]);
    for (const v of [0, -2, 0.5, 'x', null, true, [], {}]) expect('runBest' in decodeStats(JSON.stringify({ runBest: v })), String(v)).toBe(false);
    const old = JSON.stringify(newProfileStats());
    expect(encodeStats(decodeStats(old))).toBe(old);
  });
  it('rewardStreak floors fractions, saturates at the safe bound and drops invalid values (297)', () => {
    expect(decodeStats('{"rewardStreak":3.7}')).toMatchObject({ rewardStreak: 3 });
    expect(decodeStats('{"rewardStreak":0}')).toMatchObject({ rewardStreak: 0 });
    expect(decodeStats('{"rewardStreak":1e300}')).toMatchObject({ rewardStreak: SAVE_REWARD_STREAK_MAX });
    expect(decodeStats(encodeStats({ ...newProfileStats(), rewardStreak: SAVE_REWARD_STREAK_MAX }))).toMatchObject({ rewardStreak: SAVE_REWARD_STREAK_MAX });
    for (const v of [-1, 'x', null, true, [], {}, 1e999]) expect('rewardStreak' in decodeStats(JSON.stringify({ rewardStreak: v })), String(v)).toBe(false);
  });
  it('282 keeps a valid AFK receipt list and drops anything else', () => {
    const ok = { ...newProfileStats(), afkReceipts: ['7:1', '9:2'] };
    expect(decodeStats(encodeStats(ok))).toEqual(ok);
    expect(decodeStats('{"games":1}')).not.toHaveProperty('afkReceipts');
    for (const bad of ['x', 5, null, {}, []]) expect(decodeStats(JSON.stringify({ afkReceipts: bad })), String(bad)).not.toHaveProperty('afkReceipts');
    expect(decodeStats(JSON.stringify({ afkReceipts: ['a', 3, '', 'a', 'b', 'x'.repeat(200)] })).afkReceipts).toEqual(['a', 'b']);
    const many = Array.from({ length: 20 }, (_, n) => `m:${n}`);
    expect(decodeStats(JSON.stringify({ afkReceipts: many })).afkReceipts).toEqual(many.slice(-8));
  });
  it('709 coerces every counter to a whole non-negative number', () => {
    const xss = '<img src=x onerror=alert(1)>';
    const keys = COUNTER_KEYS;
    for (const bad of [xss, '5', -3, null, true, {}, [], 1e999]) {
      const st = decodeStats(JSON.stringify({ ...Object.fromEntries(keys.map(k => [k, bad])), botWins: [bad, bad, bad], secret: { sun: bad } }));
      for (const k of keys) expect(st[k], `${k}=${String(bad)}`).toBe(0);
      expect(st.botWins).toEqual([0, 0, 0]);
      expect(st.secret).toEqual({ sun: 0 });
    }
    expect(decodeStats('{"games":4.9,"botWins":[1,2.5,3],"secret":{"owl":2.2}}')).toMatchObject({ games: 4, botWins: [1, 2, 3], secret: { owl: 2 } });
  });
  it('2263 COUNTER_KEYS covers every plain-number default except economy and watching time', () => {
    const numeric = Object.entries(newProfileStats()).filter(([, v]) => typeof v === 'number').map(([k]) => k);
    expect([...COUNTER_KEYS].sort()).toEqual(numeric.filter(k => !['gold', 'xp', 'botWatchSeconds'].includes(k)).sort());
  });
  it('709 replaces malformed botWins and secret containers with defaults', () => {
    for (const bad of ['x', 5, null, [1], [1, 2, 3, 4], {}]) expect(decodeStats(JSON.stringify({ botWins: bad })).botWins, String(bad)).toEqual(Array.isArray(bad) && bad.length === 3 ? bad : [0, 0, 0]);
    for (const bad of ['x', 5, null, [1]]) expect(decodeStats(JSON.stringify({ secret: bad })).secret, String(bad)).toEqual({});
  });

  it('1406 an old save without claimed tiers loads unchanged and keeps no field', () => {
    const raw = JSON.stringify({ ...newProfileStats(), games: 10 });
    const st = decodeStats(raw);
    expect(st.achClaims).toBeUndefined();
    expect(encodeStats(st)).toBe(raw);
  });

  it('1406 keeps whole positive claimed tiers and drops damaged entries', () => {
    const st = decodeStats(JSON.stringify({ achClaims: { games: 2, wins: 1.7, bad: -1, nan: 'x', zero: 0, ['x'.repeat(65)]: 1 } }));
    expect(st.achClaims).toEqual({ games: 2, wins: 1 });
    for (const bad of ['x', 5, null, [1], { games: 0 }]) expect(decodeStats(JSON.stringify({ achClaims: bad })).achClaims, JSON.stringify(bad)).toBeUndefined();
  });

  it('keeps the mark of low-gold claims only for claimed achievements, never beyond the claim (#2937)', () => {
    const read = (body: unknown) => decodeStats(JSON.stringify(body)).achLowFrom;
    expect(read({ achClaims: { reactions: 3, sun: 1 }, achLowFrom: { reactions: 2, sun: 0, fish: 0 } })).toEqual({ reactions: 2, sun: 0 });
    expect(read({ achClaims: { reactions: 1 }, achLowFrom: { reactions: 9 } })).toBeUndefined();
    for (const achLowFrom of [undefined, [], 'x', { fish: 0 }]) expect(read({ achClaims: { reactions: 1 }, achLowFrom })).toBeUndefined();
  });
});

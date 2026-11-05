import { describe, expect, it } from 'vitest';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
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
    expect(decodeStats('{"gold":12.7,"xp":null}')).toMatchObject({ gold: 12, xp: 0 });
    expect(decodeStats('{"gold":"40","xp":Infinity}'.replace('Infinity', '1e999'))).toMatchObject({ gold: 0, xp: 0 });
    expect(decodeStats('{"gold":40,"xp":250}')).toMatchObject({ gold: 40, xp: 250 });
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
});

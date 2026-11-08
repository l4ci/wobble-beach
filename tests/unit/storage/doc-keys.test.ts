import { describe, expect, it } from 'vitest';
import { docKey, formatDocKey, localKeyOf, parseDocKey, parseLocalKey } from '../../../src/storage/doc-keys';

describe('doc keys', () => {
  it('keeps the wire and local key spelling', () => {
    expect(docKey.profile('p')).toBe('profile:p');
    expect(docKey.stats('p')).toBe('stats:p');
    expect(docKey.streak(3)).toBe('streak:3');
    expect(localKeyOf({ kind: 'stats', id: 'p' })).toBe('bv.stats.p');
    expect(localKeyOf({ kind: 'streak', level: 3 })).toBe('bv.streak.3');
  });

  it.each(['profile:a:b', 'stats:x y', 'streak:0', 'streak:12'])('round-trips %s', key => {
    const parsed = parseDocKey(key)!;
    expect(parsed).not.toBeNull();
    expect(formatDocKey(parsed)).toBe(key);
  });

  it('round-trips a local key through its document key', () => {
    for (const local of ['bv.stats.p1', 'bv.streak.2']) {
      const parsed = parseLocalKey(local)!;
      expect(localKeyOf(parsed)).toBe(local);
      expect(parseDocKey(formatDocKey(parsed))).toEqual(parsed);
    }
  });

  it.each(['profile:', 'stats:', 'streak:', 'streak:-1', 'streak:1.5', 'streak:02', 'streak:NaN', 'streak:1e1', 'settings:p', 'p'])('rejects document key %j', key => {
    expect(parseDocKey(key)).toBeNull();
  });

  it.each(['bv.stats.', 'bv.streak.02', 'bv.streak.-1', 'bv.streak.NaN', 'bv.settings', 'bv.identities', 'bv.sync'])('is no document for local key %j', key => {
    expect(parseLocalKey(key)).toBeNull();
  });
});

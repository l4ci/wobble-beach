import { describe, expect, it } from 'vitest';
import { decodeStreak, parseStreak } from '../../../src/storage/streak-codec';

describe('decodeStreak', () => {
  it('keeps a valid streak and drops extra fields', () => {
    expect(decodeStreak({ cur: 2, best: 5, extra: 1 })).toEqual({ cur: 2, best: 5 });
    expect(decodeStreak({ cur: 0, best: 0 })).toEqual({ cur: 0, best: 0 });
  });

  it.each([null, undefined, 'x', 7, [], {}, { cur: 'a' }, { cur: 1 }, { cur: 1, best: '3' }, { cur: -1, best: 3 }, { cur: 1.5, best: 3 }, { cur: 1, best: Infinity }, { cur: NaN, best: 1 }])('falls back to zero for %j', raw => {
    expect(decodeStreak(raw)).toEqual({ cur: 0, best: 0 });
    expect(parseStreak(raw)).toBeNull();
  });
});

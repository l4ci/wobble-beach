import { describe, expect, it } from 'vitest';
import { decodeStats, encodeStats } from '../../../src/storage/stats-codec';
import { newProfileStats } from '../../../src/profile/model';

describe('stats codec', () => {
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
});

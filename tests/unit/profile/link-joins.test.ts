import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achTier } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { LINK_JOIN_CAP, mergeLinkJoins, recordLinkJoin } from '../../../src/profile/stats';

const invites = ACH.find(a => a.id === 'invites')!;

describe('recordLinkJoin', () => {
  it('counts a hash once, however often it joins', () => {
    const st = newProfileStats();
    recordLinkJoin(st, 'aa'); recordLinkJoin(st, 'aa');
    expect(st.linkJoins).toEqual(['aa']);
  });
  it('keeps at most the cap, oldest out', () => {
    const st = newProfileStats();
    for (let i = 0; i < LINK_JOIN_CAP + 3; i++) recordLinkJoin(st, `h${i}`);
    expect(st.linkJoins).toHaveLength(LINK_JOIN_CAP);
    expect(st.linkJoins![0]).toBe('h3');
  });
  it('the invites achievement unlocks at 5 distinct joins, not before', () => {
    const st = newProfileStats();
    for (let i = 0; i < 4; i++) recordLinkJoin(st, `h${i}`);
    expect(achTier(invites, st)).toBe(0);
    recordLinkJoin(st, 'h0');
    expect(achTier(invites, st)).toBe(0);
    recordLinkJoin(st, 'h4');
    expect(achTier(invites, st)).toBe(1);
  });
});

describe('mergeLinkJoins', () => {
  const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `h${from + i}`);

  it('puts the older set first and keeps a repeat at its first position', () => {
    expect(mergeLinkJoins(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(mergeLinkJoins(['b', 'a'], ['a', 'b'])).toEqual(['b', 'a']);
  });

  it('treats undefined sets as empty', () => {
    expect(mergeLinkJoins(undefined, undefined)).toEqual([]);
    expect(mergeLinkJoins(undefined, ['a'])).toEqual(['a']);
    expect(mergeLinkJoins(['a'], undefined)).toEqual(['a']);
  });

  it('keeps exactly 16 and drops the oldest at 17', () => {
    expect(mergeLinkJoins(ids(10), ids(6, 10))).toEqual(ids(16));
    expect(mergeLinkJoins(ids(10), ids(7, 10))).toEqual(ids(17).slice(1));
  });
});

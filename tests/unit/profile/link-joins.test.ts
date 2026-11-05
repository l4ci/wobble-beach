import { describe, expect, it } from 'vitest';
import { ACH } from '../../../src/data/achievements';
import { achTier } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';
import { LINK_JOIN_CAP, recordLinkJoin } from '../../../src/profile/stats';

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

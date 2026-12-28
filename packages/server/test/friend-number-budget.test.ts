import { describe, expect, it } from 'vitest';
import { FRIEND_NUMBER_ADDRESS_PER_HOUR, FRIEND_NUMBER_ADDRESS_PER_MINUTE, FRIEND_NUMBER_SEARCHES_PER_MINUTE, friendNumberBudget } from '../src/http/friend-number-budget';

describe('3067 the budget of searches with a player number', () => {
  const setup = () => { let now = 1_000_000; const take = friendNumberBudget(v => `hash(${v})`); return { take: (account: string, ip: string) => take(account, ip, now), advance: (ms: number) => { now += ms; } }; };
  /** Each account searches as often as it may in a minute until `n` searches went through. */
  const spend = (take: (account: string, ip: string) => boolean, n: number, ip: string, from = '') => {
    for (let i = 0; i < n; i++) expect(take(`a${from}${Math.floor(i / FRIEND_NUMBER_SEARCHES_PER_MINUTE)}`, ip), `search ${i + 1}`).toBe(true);
  };

  it('stops all accounts of one address together, and no other address', () => {
    const { take, advance } = setup();
    spend(take, FRIEND_NUMBER_ADDRESS_PER_MINUTE, '203.0.113.7');
    expect(take('fresh', '203.0.113.7')).toBe(false);
    expect(take('fresh', '203.0.113.8')).toBe(true);
    advance(60_001);
    expect(take('fresh', '203.0.113.7')).toBe(true);
  });

  it('holds an address to its hour', () => {
    const { take, advance } = setup();
    let left = FRIEND_NUMBER_ADDRESS_PER_HOUR;
    for (let m = 0; left > 0; m++) { const n = Math.min(left, FRIEND_NUMBER_ADDRESS_PER_MINUTE); spend(take, n, '203.0.113.7', `${m}-`); left -= n; advance(60_001); }
    expect(take('fresh', '203.0.113.7')).toBe(false);
  });

  it('charges nothing for a refused search', () => {
    const { take } = setup();
    spend(take, FRIEND_NUMBER_SEARCHES_PER_MINUTE, '203.0.113.7');
    for (let i = 0; i < FRIEND_NUMBER_ADDRESS_PER_MINUTE; i++) expect(take('a0', '203.0.113.7')).toBe(false);
    expect(take('b', '203.0.113.7')).toBe(true);
  });
});

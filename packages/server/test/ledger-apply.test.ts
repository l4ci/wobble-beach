import { describe, expect, it } from 'vitest';
import { applyEntries, EMPTY_BALANCE, priorUnder, type LedgerBalance, type LedgerEntry } from '../src/ledger';

// The pure balance step every store posts through (#2094): memory and PostgreSQL write what it returns.
const row = (over: Partial<LedgerEntry>): LedgerEntry =>
  ({ ticketId: 'quest:q1', accountId: 'a', profileId: 'p1', source: 'quest', gold: 40, xp: 0, economyVersion: 1, bookedAt: 5, ...over });
const start: LedgerBalance = { gold: 100, xp: 70, goldEarned: 300, rewardStreak: 2, rewardLevel: 3 };

describe('applyEntries', () => {
  const cases: { name: string; balance: LedgerBalance | null; booked: LedgerEntry[]; rows: LedgerEntry[]; added: number; gold: number; goldEarned: number }[] = [
    { name: 'a paid earn adds to gold and goldEarned', balance: start, booked: [], rows: [row({})], added: 1, gold: 140, goldEarned: 340 },
    { name: 'an unpaid source goes in and moves nothing', balance: start, booked: [], rows: [row({ source: 'preopen' }), row({ source: 'held', ticketId: 't1' })], added: 2, gold: 100, goldEarned: 300 },
    { name: 'a spend lowers gold and leaves goldEarned', balance: start, booked: [], rows: [row({ ticketId: null, requestId: 'r1', itemId: 'hat', source: 'purchase', gold: -60 })], added: 1, gold: 40, goldEarned: 300 },
    { name: 'a receipt already booked moves nothing', balance: start, booked: [row({})], rows: [row({ requestId: 'r2' })], added: 0, gold: 100, goldEarned: 300 },
    { name: 'a receipt twice in one post goes in once', balance: start, booked: [], rows: [row({}), row({})], added: 1, gold: 140, goldEarned: 340 },
    { name: 'a request id already booked moves nothing', balance: start, booked: [row({ ticketId: null, requestId: 'r1', source: 'purchase', gold: -5 })], rows: [row({ requestId: 'r1' })], added: 0, gold: 100, goldEarned: 300 },
    { name: 'a request id on another account is not a repeat', balance: start, booked: [row({ accountId: 'b', ticketId: 'quest:q9', requestId: 'r1' })], rows: [row({ requestId: 'r1' })], added: 1, gold: 140, goldEarned: 340 },
    { name: 'no balance yet starts from the empty one', balance: null, booked: [], rows: [row({})], added: 1, gold: 40, goldEarned: 40 },
  ];
  it.each(cases)('$name', ({ balance, booked, rows, added, gold, goldEarned }) => {
    const out = applyEntries(balance, booked, rows);
    expect(out.added).toHaveLength(added);
    expect(out.balance.gold).toBe(gold);
    expect(out.balance.goldEarned).toBe(goldEarned);
    // XP, streak and level are never moved by a posted row.
    const base = balance ?? EMPTY_BALANCE;
    expect([out.balance.xp, out.balance.rewardStreak, out.balance.rewardLevel]).toEqual([base.xp, base.rewardStreak, base.rewardLevel]);
  });

  it('leaves its inputs as they are', () => {
    const b = { ...start }, rows = [row({})];
    applyEntries(b, [], rows);
    expect(b).toEqual(start);
    expect(rows).toEqual([row({})]);
  });
});

describe('priorUnder', () => {
  const read = (e: LedgerEntry): string | null => (e.gold > 0 ? `claim:${e.requestId}` : null);
  it('is null without an entry under the request id', () => expect(priorUnder(null, 'quest', read)).toBeNull());
  it('reads an entry of the own source', () => expect(priorUnder(row({ requestId: 'r1' }), 'quest', read)).toBe('claim:r1'));
  it('is taken for another source under the id', () => expect(priorUnder(row({ requestId: 'r1', source: 'achievement' }), 'quest', read)).toBe('taken'));
  it('is taken when the own source does not read as one', () => expect(priorUnder(row({ requestId: 'r1', gold: 0 }), 'quest', read)).toBe('taken'));
});

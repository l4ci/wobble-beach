import { describe, expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { bookingsOf, memoryLedgerStore, profileEconomyOf } from '../src/ledger';
import type { StoredTicket } from '../src/match-store';
import { ticket, ok } from './ledger-contract';

const t = (id = 'win', mode: 'bot' | 'online' | '2p' = 'bot'): StoredTicket => ({ ...ticket(id, mode, 'p1'), accountId: 'a', opponentAccountId: null, opponentProfileId: null } as StoredTicket);
const win = (id = 'win'): VerifiedResult => {
  const outcome = ok(id);
  if (!outcome.ok || !outcome.result) throw new Error('fixture');
  return { ...outcome.result, version: CANONICAL_VERSION };
};

describe('2165 first-win ledger receipt', () => {
  it('books a separate flat 100 gold receipt for the first completed bot win', () => {
    const b = bookingsOf(t(), win(), () => null, 200)[0]!;
    expect(b.entries.find(e => e.source === 'first-win')).toMatchObject({ ticketId: 'first-win', gold: 100, xp: 0 });
    expect(b.balance?.goldEarned).toBe(b.entries.reduce((n, e) => n + e.gold, 0));
  });
});

it('2165 serial wins and duplicate submissions pay the receipt once per profile', async () => {
  const ledger = memoryLedgerStore();
  for (const id of ['one', 'one', 'two']) ledger.book(t(id), win(id), 200, null);
  expect((await ledger.entries('a')).filter(e => e.source === 'first-win')).toHaveLength(1);
  ledger.book({ ...t('other'), profileId: 'p2' }, win('other'), 200, null);
  expect((await ledger.entries('a')).filter(e => e.source === 'first-win')).toHaveLength(2);
});

it.each([
  ['loss', { winner: 1 }, 'bot', null, false],
  ['afk', { ending: 'afk' }, 'online', null, false],
  ['departure', { ending: 'departure' }, 'online', null, false],
  ['local 2p', {}, '2p', null, false],
  ['held', {}, 'bot', [true, false], false],
  ['preopen', {}, 'bot', null, true],
] as const)('2165 excludes %s without consuming eligibility', (_label, over, mode, held, preopen) => {
  const result = { ...win(), ...over } as VerifiedResult;
  expect(bookingsOf(t('win', mode), result, () => null, 200, null, held, preopen).flatMap(b => b.entries).some(e => e.source === 'first-win')).toBe(false);
});

it('2165 held and preopen wins leave the next completed win eligible', async () => {
  const ledger = memoryLedgerStore();
  ledger.book(t('held'), win('held'), 200, null, [true, false]);
  ledger.book(t('preopen'), win('preopen'), 200, null, null, true);
  ledger.book(t('paid'), win('paid'), 200, null);
  expect((await ledger.entries('a')).filter(e => e.source === 'first-win')).toHaveLength(1);
});


it('2165 the bot seat cannot receive a first-win bonus', () => {
  const botSeat = { ...t(), opponentAccountId: 'b', opponentProfileId: 'p2' };
  expect(bookingsOf(botSeat, { ...win(), winner: 1 }, () => null, 200).flatMap(b => b.entries).some(e => e.source === 'first-win')).toBe(false);
});

it('2165 a completed one-receipt online win pays its winning seat', () => {
  const online = { ...t('online', 'online'), opponentAccountId: 'b', opponentProfileId: 'p2' };
  const out = bookingsOf(online, { ...win('online'), mode: 'online', winner: 1, ending: 'one-receipt' }, () => null, 200);
  expect(out.flatMap(b => b.entries).filter(e => e.source === 'first-win')).toEqual([
    expect.objectContaining({ accountId: 'b', profileId: 'p2', ticketId: 'first-win', gold: 100 }),
  ]);
});


it('2165 imported zero receipt is metadata, with no paid economy revision', () => {
  expect(profileEconomyOf([{ ticketId: 'first-win', accountId: 'a', profileId: 'p1', source: 'first-win', gold: 0, xp: 0, economyVersion: 3, bookedAt: 200 }], 'p1')).toEqual({ gold: 0, xp: 0, owned: [], revision: 0 });
});

describe('2411 a held seat of a departure', () => {
  it('books the leaver amount as an unpaid `held` row, and the staying seat as before', () => {
    const online = { ...t('dp', 'online'), opponentAccountId: 'b', opponentProfileId: 'p2' } as StoredTicket;
    const result = { ...win('dp'), mode: 'online', ending: 'departure', winner: 0, score: [4, 2], sets: [0, 0], setScores: [], smashes: [0, 0] } as VerifiedResult;
    const rows = (held: [boolean, boolean]) => bookingsOf(online, result, () => null, 200, null, held).map(b => b.entries);
    const [stayer, leaver] = rows([false, true]);
    expect(leaver).toEqual([expect.objectContaining({ source: 'held', gold: 2, xp: 4 })]);
    expect(stayer!.map(e => e.source)).toContain('departure');
    expect(bookingsOf(online, result, () => null, 200, null, [false, true])[1]!.balance).toBeNull();
  });
});

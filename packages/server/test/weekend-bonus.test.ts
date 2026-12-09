import { describe, expect, it } from 'vitest';
import * as shared from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { bookingsOf, EMPTY_BALANCE } from '../src/ledger';
import { ticketOf, type StoredTicket } from '../src/match-store';
import type { VerifiedResult } from '@wobble/shared';

const SAT = Date.UTC(2026, 10, 28), MON = SAT + 2 * 86_400_000;
const ticket = (issuedAt: number): StoredTicket => ({
  id: 'weekend', accountId: 'a', profileId: 'p', opponentAccountId: null, opponentProfileId: null,
  version: CANONICAL_VERSION, issuedAt, expiresAt: issuedAt + 1_000_000, initialFrame: 0, seed: 1, mode: 'bot',
  rules: { mode: 'bot', level: 2, turbo: false, setsMode: 1, custom: { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1 } },
  declared: { loadout: { skin: 'plain', parts: [], color: 'Grün', ball: 'ball:white' }, questPeriod: { daily: '2026-11-28', weekly: '2026-11-23' } },
} as unknown as StoredTicket);
const result: VerifiedResult = { ticketId: 'weekend', version: CANONICAL_VERSION, mode: 'bot', winner: 0, score: [15, 5], sets: [1, 0], setScores: [[15, 5]], smashes: [2, 0], ticks: 600, playSeconds: 10, checksum: 1 };

describe('weekend bonus', () => {
  it('exports the common UTC schedule', () => {
    expect(shared).toHaveProperty('weekendBonusAt');
  });

  it('uses the exact UTC borders every week, including historical dates', () => {
    for (const shift of [0, -604_800_000, 604_800_000, -100 * 604_800_000]) {
      const sat = SAT + shift, mon = MON + shift;
      expect(shared.weekendBonusAt(sat - 1)).toEqual({ factor: 1, endsAt: null });
      expect(shared.weekendBonusAt(sat)).toEqual({ factor: shared.WEEKEND_BONUS_FACTOR, endsAt: mon });
      expect(shared.weekendBonusAt(mon - 1)).toEqual({ factor: 2, endsAt: mon });
      expect(shared.weekendBonusAt(mon)).toEqual({ factor: 1, endsAt: null });
    }
    expect(shared.WEEKEND_BONUS_DAYS).toEqual([6, 0]);
    for (const invalid of [NaN, Infinity, -Infinity, 1e20]) expect(() => shared.weekendBonusAt(invalid)).toThrow(RangeError);
  });

  it('tickets carry an issue-time estimate, including the joined seat', () => {
    for (const side of [0, 1] as const) {
      expect(ticketOf(ticket(SAT), side)).toHaveProperty('weekendFactor', 2);
      expect(ticketOf(ticket(SAT - 1), side)).toHaveProperty('weekendFactor', 1);
      expect(ticketOf(ticket(MON), side)).toHaveProperty('weekendFactor', 1);
    }
  });

  it.each([
    ['end', MON - 1000, MON, false],
    ['start', SAT - 1000, SAT, true],
  ] as const)('1865 applies the bonus at weekend %s by server close time', (_edge, issuedAt, closedAt, bonus) => {
    const booked = bookingsOf(ticket(issuedAt), result, () => null, closedAt)[0]!;
    expect(booked.entries.some(e => e.source === 'weekend')).toBe(bonus);
  });

  it('separates the bonus including streak and leaves level and first-win gold single', () => {
    const opening = { ...EMPTY_BALANCE, xp: 90, rewardStreak: 2 };
    const normal = bookingsOf(ticket(SAT - 1), result, () => opening, SAT - 1)[0]!;
    const bonus = bookingsOf(ticket(SAT), result, () => opening, SAT + 1000)[0]!;
    const single = normal.entries.filter(e => e.source !== 'level' && e.source !== 'first-win');
    const extra = bonus.entries.find(e => e.source === 'weekend');
    expect(extra).toMatchObject({ gold: single.reduce((n, e) => n + e.gold, 0), xp: single.reduce((n, e) => n + e.xp, 0) });
    expect(bonus.entries.filter(e => e.source !== 'level' && e.source !== 'weekend' && e.source !== 'first-win')).toEqual(single.map(e => ({ ...e, bookedAt: SAT + 1000 })));
    for (const booking of [normal, bonus]) expect(booking.entries.filter(e => e.source === 'first-win')).toMatchObject([{ ticketId: 'first-win', gold: 100, xp: 0 }]);
    expect(normal.entries.some(e => e.source === 'weekend')).toBe(false);
    expect(normal.entries.some(e => e.source === 'streak')).toBe(true);
    expect(bonus.balance!.gold).toBe(bonus.entries.reduce((n, e) => n + e.gold, 0));
    expect(bonus.balance!.xp).toBe(opening.xp + bonus.entries.reduce((n, e) => n + e.xp, 0));
  });

  it('the wire guard rejects forged factors and accepts older replies', () => {
    const valid = ticketOf(ticket(SAT), 0);
    expect(shared.isMatchTicket(valid)).toBe(true);
    const { weekendFactor: _old, ...old } = valid;
    expect(shared.isMatchTicket(old)).toBe(true);
    for (const weekendFactor of [0, -2, 3, '2', null, Infinity]) expect(shared.isMatchTicket({ ...valid, weekendFactor })).toBe(false);
  });

  it('held and preopen tickets keep the doubled amount unpaid', () => {
    const paid = bookingsOf(ticket(SAT), result, () => null, SAT + 1000)[0]!;
    for (const [held, preopen, source] of [[true, false, 'held'], [false, true, 'preopen']] as const) {
      const b = bookingsOf(ticket(SAT), result, () => null, SAT + 1000, null, [held, false], preopen)[0]!;
      expect(b.balance).toBeNull();
      expect(b.entries).toEqual([expect.objectContaining({ source, gold: paid.entries.reduce((n, e) => n + e.gold, 0), xp: paid.entries.reduce((n, e) => n + e.xp, 0) })]);
    }
  });
});

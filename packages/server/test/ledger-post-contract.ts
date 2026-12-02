import { expect, it } from 'vitest';
import type { LedgerBalance, LedgerEntry } from '../src/ledger';
import { contractSuite } from './contract-guard';

// The one posting step of a reward (#1821): every paid source books through it, so its repeat rule is tested here once per
// adapter (memory: ledger.test.ts, PostgreSQL: ledger-post.int.test.ts) instead of once per source.

/** One adapter's posting step over a fresh ledger: `post` books `rows` of one (account, profile) in one step at `at`. */
export interface PostHarness {
  accountId: string;
  post(rows: readonly LedgerEntry[], at: number): Promise<void>;
  balance(profileId: string): Promise<LedgerBalance | null>;
  entries(): Promise<LedgerEntry[]>;
}

export function ledgerPostContract(name: string, make: () => Promise<PostHarness>): void {
  const row = (h: PostHarness, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
    ticketId: 'quest:w1', requestId: 'r1', accountId: h.accountId, profileId: 'p1', source: 'quest', gold: 40, xp: 0, economyVersion: 1, bookedAt: 1_000, ...over,
  });

  contractSuite(`1821 ${name} ledger posting step`, () => {
    it('books a paid row: its gold counts as paid and as earned, xp moves nothing', async () => {
      const h = await make();
      await h.post([row(h)], 1_000);
      expect(await h.entries()).toMatchObject([{ ticketId: 'quest:w1', requestId: 'r1', source: 'quest', gold: 40, xp: 0, economyVersion: 1, bookedAt: 1_000 }]);
      expect(await h.balance('p1')).toMatchObject({ gold: 40, goldEarned: 40, xp: 0 });
    });

    it('books each row of one step', async () => {
      const h = await make();
      await h.post([row(h), row(h, { ticketId: 'career:o1', requestId: undefined, source: 'career', gold: 25, xp: 0 })], 1_000);
      expect((await h.entries()).map(e => e.ticketId)).toEqual(['quest:w1', 'career:o1']);
      expect(await h.balance('p1')).toMatchObject({ gold: 65, goldEarned: 65 });
    });

    it('inserts nothing and moves nothing for a repeated receipt or request id', async () => {
      const h = await make();
      await h.post([row(h)], 1_000);
      await h.post([row(h, { requestId: 'r2' })], 2_000);
      await h.post([row(h, { ticketId: 'quest:w2' })], 3_000);
      await h.post([row(h, { ticketId: 'career:o1', requestId: undefined, source: 'career', gold: 25, xp: 0 }), row(h, { ticketId: 'career:o1', requestId: undefined, source: 'career', gold: 25, xp: 0 })], 4_000);
      expect((await h.entries()).map(e => e.ticketId)).toEqual(['quest:w1', 'career:o1']);
      expect(await h.balance('p1')).toMatchObject({ gold: 65, goldEarned: 65 });
    });

    it('books an unpaid row and moves no balance', async () => {
      const h = await make();
      await h.post([row(h, { ticketId: 'tournament:t1', requestId: undefined, source: 'preopen', gold: 60, xp: 0 })], 1_000);
      expect(await h.entries()).toMatchObject([{ ticketId: 'tournament:t1', source: 'preopen', gold: 60 }]);
      expect(await h.balance('p1')).toMatchObject({ gold: 0, goldEarned: 0 });
    });
  });
}

import { describe, expect, it } from 'vitest';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { EMPTY_BALANCE, memoryLedgerStore } from '../src/ledger';
import { accountHarness } from './account-saves-contract';
import { economyCutoverContract, FIXTURE, OPEN_AT, store, type ShadowRow } from './economy-cutover-contract';

// The economy cutover contract (#1518) on the memory store.
let n = 0;
async function rig() {
  const ledger = memoryLedgerStore(), s = memoryStore(() => OPEN_AT, ledger, {}, { economyLive: true });
  const f = await accountHarness(s, memoryAuthStore());
  return {
    f, ledger,
    async book(accountId: string, profileId: string, rows: ShadowRow[]) {
      for (const r of rows) ledger.post(accountId, profileId, (_entries, balance) => {
        const b = balance ?? EMPTY_BALANCE;
        return {
          result: undefined,
          entries: [{ ticketId: r.ticketId ?? `shadow-${++n}`, accountId, profileId, source: r.source, gold: r.gold, xp: r.xp, economyVersion: ECONOMY_VERSION, bookedAt: r.bookedAt ?? OPEN_AT - 10_000 }],
          ...(r.source === 'held' ? {} : { balance: { ...b, gold: b.gold + r.gold, xp: b.xp + r.xp } }),
        };
      });
    },
    async breakOpening() { ledger.cutover.open = () => { throw new Error('forced opening fault'); }; },
    async breakClosing() { ledger.cutover.close = () => { throw new Error('forced closing fault'); }; },
  };
}

economyCutoverContract('memory', rig);

describe('1518 memory economy cutover', () => {
  it('an account deletion takes its openings with it, as the foreign key cascade does on PostgreSQL', async () => {
    const r = await rig(), me = r.f.proof.accountId;
    await store(r.f, FIXTURE);
    await r.f.store.cutover.open(OPEN_AT);
    expect(await r.f.store.cutover.opening(me, 'pa')).not.toBeNull();
    await r.ledger.deleteAllForAccount(me);
    expect(await r.f.store.cutover.opening(me, 'pa')).toBeNull();
  });
});

describe('1530 health output names the economy state only while ECONOMY_LIVE is set', () => {
  it('omits it with the env unset; answers closed without an epoch and live with one', async () => {
    const { buildApp } = await import('../src/app');
    const { authDeps } = await import('./match-http');
    const health = async (economyLive: boolean, open: boolean) => {
      const s = memoryStore(() => OPEN_AT, memoryLedgerStore(), {}, { economyLive });
      if (open) await s.cutover.open(OPEN_AT);
      const app = await buildApp({ store: s, ...authDeps(memoryAuthStore(), () => OPEN_AT).deps, matches: { enabled: true, sweepMs: 0 } });
      try { return (await app.inject({ method: 'GET', url: '/healthz' })).json() as Record<string, unknown>; } finally { await app.close(); }
    };
    expect(await health(false, true)).toEqual({ status: 'ok', database: true, cloud: true });
    expect(await health(true, false)).toEqual({ status: 'ok', database: true, cloud: true, economy: 'closed' });
    expect(await health(true, true)).toEqual({ status: 'ok', database: true, cloud: true, economy: 'live' });
  });
});

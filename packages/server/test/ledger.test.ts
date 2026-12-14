import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ECONOMY_VERSION, newProfileStats, resimulate, settleSide } from '@wobble/shared/match';
import { ROUTES } from '@wobble/shared/protocol';
import { decodeFrames, type ConformanceFixture } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { TICKETS, authDeps, fixtureOf, login, matchMs, request, resultUrl, submissionOf, type Account } from './match-http';
import { accountHarness } from './account-saves-contract';
import { ledgerContract } from './ledger-contract';
import { careerContract } from './career-contract';
import { ledgerPostContract } from './ledger-post-contract';
import { memoryLedgerStore, postEntries } from '../src/ledger';

// The shadow ledger (#1343): every ticket the server settles as verified books its awards per (account, profile), with the
// client's own settlement rules. Nothing serves it yet; these tests read the store directly.
ledgerContract('memory', () => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
ledgerPostContract('memory', async () => {
  const ledger = memoryLedgerStore(), accountId = 'acc-1';
  return {
    accountId,
    post: async rows => { ledger.post(accountId, 'p1', (entries, balance) => postEntries(undefined, entries, balance, rows)); },
    balance: async profileId => (await ledger.balance(accountId, profileId)) ?? { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 },
    entries: () => ledger.entries(accountId),
  };
});
describe('memory ledger posting step', () => {
  it('writes no balance when every row is a repeat', () => {
    const ledger = memoryLedgerStore(), row = { ticketId: 'referral:1', requestId: 'referral/1', accountId: 'a', profileId: 'p1', source: 'referral' as const, gold: 300, xp: 0, economyVersion: 1, bookedAt: 1 };
    ledger.post('a', 'p2', () => ({ result: undefined, entries: [row] }));
    expect(ledger.post('a', 'p1', (entries, balance) => postEntries('done', entries, balance, [{ ...row, profileId: 'p1' }]))).toBe('done');
    expect(ledger.post('a', 'p1', (_entries, balance) => ({ result: balance }))).toBeNull();
  });
});
careerContract('memory', async (economy, epoch = true) => {
  const { store, auth } = memoryWorld(undefined, undefined, {}, economy);
  if (epoch) await store.cutover.open(50);
  return accountHarness(store, auth);
});

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

async function setup() {
  let now = 10_000_000, seed = 1;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => seed, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const account = async (name: string): Promise<Account & { id: string }> => {
    const a = await login(app, store, auth.token, name);
    const session = await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers });
    return { ...a, id: (session.json() as { accountId: string }).accountId };
  };
  const addProfile = async (a: Account, id: string): Promise<void> => {
    const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
    const doc = { key: `profile:${id}`, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
    const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ local: [doc], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
    expect(res.statusCode).toBe(200);
  };
  /** Issues a ticket for `fx` on `profileId` and submits the fixture's log; the verdict's HTTP status. */
  const play = async (a: Account, fx: ConformanceFixture, profileId: string | null): Promise<{ status: number; id: string }> => {
    seed = fx.seed;
    const issued = await post(a, TICKETS, { ...request(fx), ...(profileId === null ? {} : { profileId }) });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    now += matchMs(fx);   // a local log is bounded by the wall time since its ticket (#1497)
    return { status: (await post(a, resultUrl(id), submissionOf(fx))).statusCode, id };
  };
  return { store, account, addProfile, play, post, advance: (ms: number) => { now += ms; } };
}

/** What the client's settlement leaves in a fresh profile after `fx` for `side`. */
function clientSettles(fx: ConformanceFixture, side: 0 | 1) {
  const outcome = resimulate({ seed: fx.seed, ...(fx.initialFrame === undefined ? {} : { initialFrame: fx.initialFrame }), rules: fx.rules, frames: decodeFrames(fx.frames) });
  const st = newProfileStats();
  settleSide(st, outcome, side, { hour: 12, inventory: [] });
  return { gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 };
}

describe('shadow ledger: a verified local ticket', () => {
  it('books the award of a settled bot ticket on the ticket profile, as the client settles it', async () => {
    const r = await setup(), a = await r.account('ledger-bot'), fx = fixtureOf('bot-hard-win');
    await r.addProfile(a, 'p1');
    const { status, id } = await r.play(a, fx, 'p1');
    expect(status).toBe(200);
    expect(await r.store.ledger.balance(a.id, 'p1')).toEqual(clientSettles(fx, 0));
    const entries = await r.store.ledger.entries(a.id);
    expect(entries.find(e => e.source === 'match')).toMatchObject({ ticketId: id, accountId: a.id, profileId: 'p1', economyVersion: ECONOMY_VERSION });
    expect(entries.reduce((n, e) => n + e.gold, 0)).toBe(clientSettles(fx, 0).gold);
    expect(entries.reduce((n, e) => n + e.xp, 0)).toBe(clientSettles(fx, 0).xp);
  });
});

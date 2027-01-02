import { MOVES_STANDARD } from '../../../src/config/moves';
import { expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type AccountCollection, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION, CATALOGUE_VERSION } from '@wobble/shared/match';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { ClaimInput } from '../src/achievement-claims';
import { baselineOf } from '../src/achievement-progress';
import { START_MARK_MARGIN_MS, type NewTicket, type Outcome } from '../src/match-store';
import { input, limits } from './quest-ledger-contract';
import { DEFAULT_ENDINGS } from '../src/match-endings';

// Achievement claims (#1409) booked in the shadow ledger: one `achievement` receipt per (achievement, tier) with the gold of the
// shared tier table. Since #1481 (option A) a tier pays only when the server's own facts reach it: a baseline frozen at the
// cutover (#1347) plus the counters of verified tickets settled since, and for wardrobe and sets the baseline inventory plus
// booked purchases. The uploaded statistics never pay. Runs on memory (achievement-claims.test.ts) and PostgreSQL
// (achievement-claims.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;

export const AT = Date.UTC(2026, 6, 1, 12);
const claim = (over: Partial<ClaimInput> = {}): ClaimInput => ({ profileId: 'p1', id: 'games', tier: 1, requestId: 'r1', at: AT, ...over });
// Five permanent paid cosmetics (`wardrobeOwned` counts each): wardrobe tier 1.
const FIVE_PAID = ['cap:rot', 'cap:gelb', 'sunglasses:gelb', 'headband:rot', 'spacesuit'];

/** Stores the account's collection: live profiles `ids` (inventory `inventory`) and, when given, the stats document of `p1`. The stored documents. */
export async function withDocs(f: Harness, opts: { ids?: string[]; stats?: Record<string, unknown>; inventory?: string[] } = {}): Promise<AccountCollection> {
  const { ids = ['p1'], stats, inventory = [] } = opts;
  const read = await f.store.accounts.read(f.proof, f.device);
  const docs = [
    ...ids.map(id => ({ key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: 100 })),
    ...(stats ? [{ key: 'stats:p1' as const, body: stats, updatedAt: 100 }] : []),
  ];
  const saveLimits = { maxDocs: 100, maxBytes: 1_000_000 };
  if (read.device.linked) await f.store.accounts.write(f.proof, f.device, docs, read.account!.revision, saveLimits);
  else await f.store.accounts.select(f.proof, f.device, { local: docs, accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, saveLimits);
  return docs;
}

/** What the cutover (#1347) does for one profile: freezes the baseline from the stored documents, once. */
export async function freeze(f: Harness, docs: AccountCollection, profileId = 'p1', at = AT - 1000): Promise<boolean> {
  return f.store.achievements.freezeBaseline(f.proof.accountId, profileId, baselineOf(docs, profileId, at));
}

const custom = { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
const ticketAt = (id: string, profileId: string, issuedAt: number, mode: MatchTicketMode = 'bot'): NewTicket => ({
  id, profileId, declared: { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-07-01', weekly: '2026-06-29' } },
  mode, rules: { mode, custom, turbo: false, setsMode: 1, level: 1 }, seed: 5, initialFrame: 0, version: CANONICAL_VERSION, issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS, ranked: false,
});
const result = (id: string, won: boolean): VerifiedResult => ({
  ticketId: id, mode: 'bot', version: CANONICAL_VERSION, winner: won ? 0 : 1, score: won ? [15, 3] : [3, 15], sets: won ? [1, 0] : [0, 1],
  setScores: [won ? [15, 3] : [3, 15]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 123,
});
let tickets = 0;
/** Settles a verified bot match of `profileId` issued at `issuedAt`: a win unless `won` is false. */
async function play(f: Harness, profileId = 'p1', won = true, issuedAt = AT - 500_000 + tickets, name?: string): Promise<void> {
  const id = name ?? `t${++tickets}`;
  if (name) tickets++;
  expect(await f.store.matches.issue(f.proof, f.device, ticketAt(id, profileId, issuedAt), limits)).toMatchObject({ kind: 'ok' });
  const ok: Outcome = { ok: true, result: result(id, won), end: null };
  expect(await f.store.matches.commit(f.proof, f.device, id, input(tickets % 250, ok, issuedAt + 100))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
}
const plays = async (f: Harness, n: number, profileId = 'p1', won = true): Promise<void> => { for (let i = 0; i < n; i++) await play(f, profileId, won); };

/** `make(startMarkSince)`: a fresh store whose start mark (#2706) came at that time; by default long before every ticket of the test. */
export function achievementClaimContract(name: string, make: (startMarkSince?: number) => Promise<Harness>): void {
  contractSuite(`1409 ${name} achievement claim contract`, () => {
    it('books one achievement receipt per tier with the table gold; a repeat of the request id answers the same and books nothing', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 60 } }));
      const first = await s.claim(f.proof, f.device, claim());
      expect(first).toEqual({ kind: 'ok', claim: { requestId: 'r1', profileId: 'p1', id: 'games', tier: 1, gold: 20, bookedAt: AT } });
      expect(await s.claim(f.proof, f.device, claim({ at: AT + 5000 }))).toEqual(first);
      expect(await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r2' }))).toMatchObject({ kind: 'ok', claim: { tier: 2, gold: 50 } });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toEqual([
        expect.objectContaining({ ticketId: 'achievement:games:1', requestId: 'r1', profileId: 'p1', gold: 20, xp: 0, bookedAt: AT }),
        expect.objectContaining({ ticketId: 'achievement:games:2', requestId: 'r2', profileId: 'p1', gold: 50, xp: 0 }),
      ]);
      // Gold and gold earned, as the client's `applyAward`; the balance row is created by the first claim.
      expect(await l.balance(me, 'p1')).toEqual({ gold: 70, xp: 0, goldEarned: 70, rewardStreak: 0, rewardLevel: 1 });
    });

    it('books a claimed tier once: under a new request id it is refused as claimed', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 60 } }));
      await s.claim(f.proof, f.device, claim());
      expect(await s.claim(f.proof, f.device, claim({ requestId: 'r2' }))).toEqual({ kind: 'claimed' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 20 });
    });

    it('refuses a tier the server\'s facts do not reach, and every tier of a profile without them; nothing is booked', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { ids: ['p1', 'p2'], stats: { games: 49 } }));
      expect(await s.claim(f.proof, f.device, claim({ tier: 2 }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ profileId: 'p2', requestId: 'r2' }))).toEqual({ kind: 'unreached' });
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });

    it('refuses an unknown achievement, a tier it does not have, an unknown profile and a reused request id; nothing is booked', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 2000, wins: 600 } }));
      expect(await s.claim(f.proof, f.device, claim({ id: 'nosuch' }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 5 }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 0 }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ profileId: 'ghost' }))).toEqual({ kind: 'unknown-profile' });
      expect(await l.entries(me)).toEqual([]);
      await s.claim(f.proof, f.device, claim());
      expect(await s.claim(f.proof, f.device, claim({ tier: 2 }))).toEqual({ kind: 'request-reused' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins' }))).toEqual({ kind: 'request-reused' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(1);
    });

    it('shares the request index with purchases: a claim and a purchase never take each other\'s request id, and claimed gold buys', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 60 } }));
      await s.claim(f.proof, f.device, claim());
      await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r2' }));
      const buy = (requestId: string) => f.store.shop.purchase(f.proof, f.device, { profileId: 'p1', itemId: 'cap:rot', quoteVersion: CATALOGUE_VERSION, requestId, at: AT });
      expect(await buy('r1')).toEqual({ kind: 'request-reused' });
      expect(await buy('b1')).toMatchObject({ kind: 'ok', purchase: { price: 60 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', requestId: 'b1' }))).toEqual({ kind: 'request-reused' });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 70 - 60, goldEarned: 70 });
    });

    it('pays a hidden achievement the server counts its one tier at the hidden gold', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { secret: { zero: 1 } } }));
      expect(await s.claim(f.proof, f.device, claim({ id: 'zero' }))).toMatchObject({ kind: 'ok', claim: { id: 'zero', tier: 1, gold: 50 } });
      expect((await l.entries(me)).filter(e => e.source === 'achievement').map(e => e.ticketId)).toEqual(['achievement:zero:1']);
    });

    it('reads an inventory achievement from the baseline inventory plus the profile\'s booked purchases', async () => {
      const f = await make(), s = f.store.achievements;
      await freeze(f, await withDocs(f, { stats: { games: 60 }, inventory: FIVE_PAID.slice(1) }));
      expect(await s.claim(f.proof, f.device, claim({ id: 'wardrobe' }))).toEqual({ kind: 'unreached' });
      await s.claim(f.proof, f.device, claim({ requestId: 'g1' }));
      await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'g2' }));
      expect(await f.store.shop.purchase(f.proof, f.device, { profileId: 'p1', itemId: 'cap:rot', quoteVersion: CATALOGUE_VERSION, requestId: 'b1', at: AT })).toMatchObject({ kind: 'ok' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wardrobe', requestId: 'r2' }))).toMatchObject({ kind: 'ok', claim: { tier: 1, gold: 20 } });
    });

    it('books one of two concurrent claims of one tier, and one booking for one request id sent twice at once', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 60 } }));
      const pair = await Promise.all([s.claim(f.proof, f.device, claim({ requestId: 'a' })), s.claim(f.proof, f.device, claim({ requestId: 'b' }))]);
      expect(pair.map(r => r.kind).sort()).toEqual(['claimed', 'ok']);
      const same = await Promise.all([s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'c' })), s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'c' }))]);
      expect(same[0]).toEqual(same[1]);
      expect(same[0]).toMatchObject({ kind: 'ok' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(2);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 70 });
    });

    it('leaves with the account', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { stats: { games: 60 } }));
      await s.claim(f.proof, f.device, claim());
      await l.deleteAllForAccount(me);
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });
  });

  contractSuite(`1481 ${name} achievement claims pay only the server's own facts`, () => {
    it('refuses every tier of a forged upload: inflated statistics, secrets and inventory pay nothing without server facts', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 2000, wins: 600, smashes: 2000, bestStreak: 20, onlineWins: 200, longestRally: 50, secret: { zero: 1 } }, inventory: FIVE_PAID });
      for (const [id, n] of [['games', 1], ['wins', 1], ['smashes', 1], ['streak', 1], ['onlinewins', 1], ['rally', 1], ['zero', 1], ['wardrobe', 1]] as const) {
        expect(await s.claim(f.proof, f.device, claim({ id, tier: n, requestId: `r-${id}` }))).toEqual({ kind: 'unreached' });
      }
      expect(await l.entries(me)).toEqual([]);
    });

    it('pays the tiers that verified tickets reach, and no more whatever the upload says', async () => {
      const f = await make(), s = f.store.achievements;
      await withDocs(f, { stats: { games: 600, wins: 600 } });
      await plays(f, 10);
      expect(await s.claim(f.proof, f.device, claim())).toMatchObject({ kind: 'ok', claim: { id: 'games', tier: 1, gold: 20 } });
      expect(await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r2' }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', requestId: 'r3' }))).toMatchObject({ kind: 'ok' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', tier: 2, requestId: 'r4' }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak', tier: 3, requestId: 'r5' }))).toMatchObject({ kind: 'ok', claim: { gold: 100 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'points', requestId: 'r6' }))).toMatchObject({ kind: 'ok' }); // 10 × 15
      expect(await s.claim(f.proof, f.device, claim({ id: 'touches', tier: 1, requestId: 'r7' }))).toMatchObject({ kind: 'ok' }); // 10 × 30
    });

    it('keeps pre-cutover progress in the frozen baseline: claimed tiers stay claimed, the freeze happens once, counters add on top', async () => {
      const f = await make(), s = f.store.achievements;
      const docs = await withDocs(f, { stats: { games: 58, wins: 0, achClaims: { games: 1 } } });
      await plays(f, 3); // before the cutover: counted, then replaced by the baseline (the upload holds these matches too)
      expect(await freeze(f, docs)).toBe(true);
      expect(await freeze(f, [{ key: 'stats:p1', body: { games: 1000 }, updatedAt: 1 }])).toBe(false);
      expect(await s.claim(f.proof, f.device, claim())).toEqual({ kind: 'claimed' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', requestId: 'r2' }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 3, requestId: 'r3' }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r4' }))).toMatchObject({ kind: 'ok', claim: { gold: 50 } });
      await plays(f, 1);
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', requestId: 'r5' }))).toMatchObject({ kind: 'ok' });
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ baseline: { stats: { games: 58 }, claims: { games: 1 } }, progress: { counters: { games: 1, wins: 1 } } });
    });

    it('pays a tier once per account: not again from a second device or for a second profile, and one profile\'s matches never pay another', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { ids: ['p1', 'p2'] });
      await plays(f, 10, 'p1');
      const second = await f.store.createDevice('device-two');
      const account = (await f.store.accounts.read(f.proof, f.device)).account!;
      await f.store.accounts.select(f.proof, second, { local: [], accountRevision: account.revision, deviceRevision: 0, choice: 'account' }, { maxDocs: 100, maxBytes: 1_000_000 });
      expect(await s.claim(f.proof, f.device, claim())).toMatchObject({ kind: 'ok' });
      expect(await s.claim(f.proof, second, claim({ requestId: 'r2' }))).toEqual({ kind: 'claimed' });
      expect(await s.claim(f.proof, second, claim({ profileId: 'p2', requestId: 'r3' }))).toEqual({ kind: 'claimed' });
      expect(await s.claim(f.proof, second, claim({ profileId: 'p2', id: 'wins', requestId: 'r4' }))).toEqual({ kind: 'unreached' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement').map(e => [e.profileId, e.ticketId])).toEqual([['p1', 'achievement:games:1']]);
    });

    it('counts a settled ticket once: a repeated submit, a status read and the sweep after it move no counter', async () => {
      const f = await make(), me = f.proof.accountId;
      await withDocs(f);
      const issuedAt = AT - 300_000, ok: Outcome = { ok: true, result: result('once', true), end: null };
      await f.store.matches.issue(f.proof, f.device, ticketAt('once', 'p1', issuedAt), limits);
      const first = await f.store.matches.commit(f.proof, f.device, 'once', input(7, ok, issuedAt + 100));
      expect(await f.store.matches.commit(f.proof, f.device, 'once', input(7, ok, issuedAt + 200))).toEqual(first);
      expect(await f.store.matches.commit(f.proof, f.device, 'once', input(7, null, issuedAt + 300))).toEqual(first);
      await f.store.matches.status(f.proof, f.device, 'once', issuedAt + 400, CANONICAL_VERSION, DEFAULT_ENDINGS);
      await f.store.matches.settleDue(issuedAt + 500, 10, CANONICAL_VERSION);
      expect(await f.store.achievements.progress(me, 'p1')).toMatchObject({ progress: { counters: { games: 1, wins: 1, points: 15, touches: 30, streak: 1, bestStreak: 1 } } });
    });

    it('orders tickets of one millisecond by id: a started open ticket between two counted ones in that order breaks the streak', async () => {
      const f = await make(), s = f.store.achievements, at = AT - 200_000;
      await withDocs(f);
      await play(f, 'p1', true, at, 'tie-a');
      expect(await f.store.matches.issue(f.proof, f.device, ticketAt('tie-b', 'p1', at), limits)).toMatchObject({ kind: 'ok' });
      expect(await f.store.matches.markStarted(f.proof, f.device, 'tie-b', at, CANONICAL_VERSION)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, at, 'tie-c');
      await play(f, 'p1', true, at, 'tie-d');
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { wins: 3, streak: 2, bestStreak: 2 }, through: { at, id: 'tie-d' } } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak' }))).toEqual({ kind: 'unreached' });
    });

    it('breaks the streak at a started ticket that never settled: a dropped losing log does not continue it', async () => {
      const f = await make(), s = f.store.achievements, base = AT - 400_000;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // p1: win, win, a started ticket left open (the dropped log), win: the best streak is 2.
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await f.store.matches.issue(f.proof, f.device, ticketAt('dropped', 'p1', base + 2), limits)).toMatchObject({ kind: 'ok' });
      expect(await f.store.matches.markStarted(f.proof, f.device, 'dropped', base + 2, CANONICAL_VERSION)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, base + 3);
      // p2: the same three wins without a gap: 3.
      await play(f, 'p2', true, base + 4); await play(f, 'p2', true, base + 5); await play(f, 'p2', true, base + 6);
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak' }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak', profileId: 'p2', requestId: 'r2' }))).toMatchObject({ kind: 'ok' });
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
    });

    it.each([['a playtest (#2982)', { moves: MOVES_STANDARD }, 0], ['a match of a Bonus Run (#2976), which counts as a match (#3099)', { run: { v: 1 as const, step: 1, picks: [] } }, 1]] as const)('keeps the streak over %s that never settled or was lost, and a normal loss still ends it', async (_name, special, more) => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 430_000;
      await withDocs(f);
      const playtest = (id: string, at: number): NewTicket => { const t = ticketAt(id, 'p1', at); return { ...t, rules: { ...t.rules, ...special } }; };
      const counters = async () => (await s.progress(f.proof.accountId, 'p1')).progress?.counters;
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await m.issue(f.proof, f.device, playtest('pt-open', base + 2), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.markStarted(f.proof, f.device, 'pt-open', base + 2, CANONICAL_VERSION)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, playtest('pt-lost', base + 3), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'pt-lost', input(251, { ok: true, result: result('pt-lost', false), end: null }, base + 103))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await counters()).toMatchObject({ games: 2 + more, wins: 2, streak: 2 });
      await play(f, 'p1', true, base + 4);
      expect(await counters()).toMatchObject({ games: 3 + more, wins: 3, streak: 3, bestStreak: 3 });
      await play(f, 'p1', false, base + 5);
      expect(await counters()).toMatchObject({ games: 4 + more, wins: 3, streak: 0, bestStreak: 3 });
    });

    it('counts a match of two against two like a match: its win grows the streak, a started one that never settled breaks it (#3327)', async () => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 435_000;
      await withDocs(f);
      const team = (id: string, at: number): NewTicket => { const t = ticketAt(id, 'p1', at); return { ...t, rules: { ...t.rules, moves: MOVES_STANDARD, team: { v: 1, bots: [true, false, true, true], own: 1 } } }; };
      const counters = async () => (await s.progress(f.proof.accountId, 'p1')).progress?.counters;
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      const won: VerifiedResult = { ...result('team-won', false), touches: [30, 26], places: { touches: [10, 12, 20, 14], smashes: [0, 0, 0, 0] } }, before = (await counters())!.touches;
      expect(await m.issue(f.proof, f.device, team('team-won', base + 2), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'team-won', input(252, { ok: true, result: won, end: null }, base + 102))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await counters()).toMatchObject({ games: 3, wins: 3, streak: 3, bestStreak: 3, touches: before + 12 });
      expect(await m.issue(f.proof, f.device, team('team-open', base + 3), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.markStarted(f.proof, f.device, 'team-open', base + 3, CANONICAL_VERSION)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, base + 4);
      expect(await counters()).toMatchObject({ games: 4, wins: 4, streak: 1, bestStreak: 3 });
    });

    it('stores the counters of a profile whose first counted match is one of a Bonus Run, and starts its streak with the next (#3099)', async () => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 440_000, t = ticketAt('run-first', 'p1', base);
      await withDocs(f);
      for (const [i, picks] of [[], ['feet'], ['feet', 'jump']].entries()) {
        const id = `run-first-${i}`;
        expect(await m.issue(f.proof, f.device, { ...t, id, rules: { ...t.rules, run: { v: 1, step: i + 1, picks, arena: 'moon' } } }, limits)).toMatchObject({ kind: 'ok' });
        expect(await m.commit(f.proof, f.device, id, input(252 + i, { ok: true, result: result(id, true), end: null }, base + 100))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      }
      const counters = async () => (await s.progress(f.proof.accountId, 'p1')).progress?.counters;
      expect(await counters()).toMatchObject({ games: 1, wins: 1, streak: 0, secret: { runwins: 3, arena_moon: 1 } });
      await play(f, 'p1', true, base + 1);
      expect(await counters()).toMatchObject({ games: 2, wins: 2, streak: 1, bestStreak: 1, secret: { runwins: 3 } });
      // #3101: the won run match pays its first level once, and nothing above it.
      const runWins = (tier: number, requestId: string) => s.claim(f.proof, f.device, claim({ id: 'runwins', tier, requestId }));
      expect(await runWins(1, 'run-1')).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await runWins(1, 'run-2')).toMatchObject({ kind: 'claimed' });
      expect(await runWins(2, 'run-3')).toMatchObject({ kind: 'unreached' });
    });

    it('keeps the streak over an open local ticket never marked started (#2779): a spare lost with its tab; an open online ticket still breaks it', async () => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 460_000;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // p1: win, win, a spare nobody released, win: the streak runs on to 3 and pays its tier.
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await m.issue(f.proof, f.device, ticketAt('lost-spare', 'p1', base + 2), limits)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, base + 3);
      expect(await m.read(f.proof, f.device, 'lost-spare')).toMatchObject({ status: 'open', startedAt: null });
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 3, bestStreak: 3, wins: 3 } } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak' }))).toMatchObject({ kind: 'ok' });
      // p2: an online ticket hands out its seed at issue and has no mark, so it still counts as a hidden loss.
      await play(f, 'p2', true, base + 4); await play(f, 'p2', true, base + 5);
      expect(await m.issue(f.proof, f.device, ticketAt('online-open', 'p2', base + 6, 'online'), limits)).toMatchObject({ kind: 'ok' });
      await play(f, 'p2', true, base + 7);
      expect(await s.progress(f.proof.accountId, 'p2')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
    });

    it('breaks the streak at an open unmarked ticket issued within the margin after the start mark came (#2779): the old server may have sent its seed at issue', async () => {
      const base = AT - 465_000, f = await make(base + 3 - START_MARK_MARGIN_MS), s = f.store.achievements, m = f.store.matches;
      await withDocs(f);
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await m.issue(f.proof, f.device, ticketAt('in-margin', 'p1', base + 2), limits)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, base + 3);
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
      // One issued when the margin is over is under the new rule.
      expect(await m.issue(f.proof, f.device, ticketAt('zz-after-margin', 'p1', base + 3), limits)).toMatchObject({ kind: 'ok' });
      await play(f, 'p1', true, base + 4);
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 2, bestStreak: 2, wins: 4 } } });
    });

    it('keeps the streak over a ticket released unplayed (#2706); a started ticket left open still breaks it', async () => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 450_000;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // p1: win, win, a spare the client dropped and released, win, win: the best streak is 4.
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await m.issue(f.proof, f.device, ticketAt('spare', 'p1', base + 2), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.release(f.proof, f.device, 'spare', base + 3)).toEqual({ kind: 'released' });
      await play(f, 'p1', true, base + 3); await play(f, 'p1', true, base + 4);
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 4, bestStreak: 4, wins: 4 } } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'streak' }))).toMatchObject({ kind: 'ok' });
      // p2: win, win, a started match whose losing log never came (its release refused), win: the best streak is 2.
      await play(f, 'p2', true, base + 5); await play(f, 'p2', true, base + 6);
      expect(await m.issue(f.proof, f.device, ticketAt('lost', 'p2', base + 7), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.markStarted(f.proof, f.device, 'lost', base + 8, CANONICAL_VERSION)).toEqual({ kind: 'ok', seed: 5 });
      expect(await m.release(f.proof, f.device, 'lost', base + 9)).toEqual({ kind: 'started' });
      await play(f, 'p2', true, base + 10);
      expect(await s.progress(f.proof.accountId, 'p2')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
    });

    it('forfeits the log of an unmarked ticket (#2706): a win without the mark is refused and breaks the streak, so a release after a loss hides nothing a win could use', async () => {
      const f = await make(), s = f.store.achievements, m = f.store.matches, base = AT - 470_000;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // p1: win, win, then the modified client skips the mark and its win arrives a full match later: refused, the streak starts again.
      await play(f, 'p1', true, base); await play(f, 'p1', true, base + 1);
      expect(await m.issue(f.proof, f.device, ticketAt('nomark-win', 'p1', base + 2), limits)).toMatchObject({ kind: 'ok' });
      const arrived = base + 2 + 120_000, cheap = { ...input(1, null, arrived), digest: null, arrivedAt: arrived, length: 3_600 };
      expect(await m.commit(f.proof, f.device, 'nomark-win', cheap)).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'too-fast' } });
      await play(f, 'p1', true, base + 3);
      expect(await s.progress(f.proof.accountId, 'p1')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
      // p2: the exploit sequence: no mark, a loss, a release. The released ticket is a gap like an unplayed spare, but the
      // only wins that count are marked ones, so the client chose before the match whether it could count.
      await play(f, 'p2', true, base + 4); await play(f, 'p2', true, base + 5);
      expect(await m.issue(f.proof, f.device, ticketAt('nomark-loss', 'p2', base + 6), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.release(f.proof, f.device, 'nomark-loss', base + 6 + 120_000)).toEqual({ kind: 'released' });
      // marking after the loss does not help either: the release is refused and the open ticket breaks the streak
      expect(await m.issue(f.proof, f.device, ticketAt('late-mark', 'p2', base + 7), limits)).toMatchObject({ kind: 'ok' });
      expect(await m.markStarted(f.proof, f.device, 'late-mark', base + 7 + 120_000, CANONICAL_VERSION)).toEqual({ kind: 'ok', seed: 5 });
      expect(await m.release(f.proof, f.device, 'late-mark', base + 7 + 120_001)).toEqual({ kind: 'started' });
      await play(f, 'p2', true, base + 8);
      expect(await s.progress(f.proof.accountId, 'p2')).toMatchObject({ progress: { counters: { streak: 1, bestStreak: 2, wins: 3 } } });
    });

    // #3166 moved the sets steps from 1 and 2 to 1, 5, 20 and 50. Claims are stored as step numbers.
    const setItems = (n: number): string[] => COSMETIC_SETS.slice(0, n).flatMap(set => [...set.items]);
    const setClaim = (tier: number): ClaimInput => claim({ id: 'sets', tier, requestId: `s${tier}` });

    it('keeps the old sets claims of the baseline claimed and pays only the steps above them', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { inventory: setItems(20), stats: { achClaims: { sets: 2 } } }));
      expect(await s.claim(f.proof, f.device, setClaim(1))).toEqual({ kind: 'claimed' });
      expect(await s.claim(f.proof, f.device, setClaim(2))).toEqual({ kind: 'claimed' });
      expect(await s.claimed(me)).toMatchObject({ sets: 2 });
      expect(await s.claim(f.proof, f.device, setClaim(3))).toMatchObject({ kind: 'ok', claim: { gold: 100 } });
      expect(await s.claim(f.proof, f.device, setClaim(4))).toEqual({ kind: 'unreached' });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 100 });
    });

    it('pays sets step 2 from 5 sets on, not at the 2 sets of before', async () => {
      const f = await make(), s = f.store.achievements;
      await freeze(f, await withDocs(f, { inventory: setItems(4) }));
      expect(await s.claim(f.proof, f.device, setClaim(2))).toEqual({ kind: 'unreached' });
    });

    it('pays all four sets steps once, 370 gold, to an account with 50 sets and no claims', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await freeze(f, await withDocs(f, { inventory: setItems(50) }));
      for (const tier of [1, 2, 3, 4]) expect(await s.claim(f.proof, f.device, setClaim(tier))).toMatchObject({ kind: 'ok' });
      expect(await s.claim(f.proof, f.device, { ...setClaim(2), requestId: 'again' })).toEqual({ kind: 'claimed' });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 370 });
    });
  });
}

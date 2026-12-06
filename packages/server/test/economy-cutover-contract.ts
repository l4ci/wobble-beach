import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS, type AccountCollection, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { input, limits, ok, opponent, ticket } from './ledger-contract';
import { economyReply } from '../src/routes/economy';
import { economyAtBoot } from '../src/economy-cutover';
import { ticketClosing } from '../src/ticket-closing';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import type { LedgerEntry } from '../src/ledger';
import type { Outcome } from '../src/match-store';
import type { QuestState } from '../../../src/config/quests';
import { finishedOf, profileBody, questClient, statsBody, ZONE } from './quest-fixtures';
import { input as questInput, limits as questLimits, ok as questOk, ticket as questTicket } from './quest-ledger-contract';
import { SANTA, SANTA_PARTS, WINTER, setPriceOf } from './shop-contract';

// The economy cutover (#1347 plan T1, #1518): the switch opens each synced profile once with its save values, and the read is
// live only with an open epoch AND the env set. Runs on memory (economy-cutover.test.ts) and PostgreSQL in a throwaway schema
// (economy-cutover.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/**
 * A raw shadow row of (account, profile), as an earlier settlement booked it; the balance row moves with it except for `held`.
 * A `quest` row is a settlement's quest booking before #1501 (no request id), under its receipt `ticketId`. `ticketId` may also
 * name a real match ticket (a late row, #1532); `bookedAt` is the booking time.
 */
export interface ShadowRow { source: 'match' | 'level' | 'held' | 'quest'; gold: number; xp: number; ticketId?: string; bookedAt?: number }
export interface CutoverRig {
  f: Harness;
  book(accountId: string, profileId: string, rows: ShadowRow[]): Promise<void>;
  /** Makes every later opening fail inside its write (PostgreSQL: a check the snapshot breaks; memory: a throwing snapshot). */
  breakOpening(): Promise<void>;
  /** Makes every later close fail inside its write (PostgreSQL: a check the close breaks; memory: a throwing close). */
  breakClosing(): Promise<void>;
}

/** 2026-07-01 12:00 UTC: no shop season anywhere. */
export const OPEN_AT = Date.UTC(2026, 6, 1, 12);
/** An anonymised account collection with hand-pinned numbers: profile pa (gold 1234, xp 5678, 3 items), pc without stats, pd deleted. */
export const FIXTURE = JSON.parse(readFileSync(new URL('./cutover-collection.json', import.meta.url), 'utf8')) as AccountCollection;
/** The client's decoding adds the starter items every profile owns; then pa's three bought items. */
const STARTER = ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange'];
const A_OWNED = [...STARTER, 'sunglasses:gelb', 'headband:rot', 'spacesuit'];
const FRESH = { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 };
const LIMITS = { maxDocs: 100, maxBytes: 1_000_000 };
/** 40 gold of shadow rows on pa, booked before the switch. */
const SHADOW: ShadowRow[] = [{ source: 'match', gold: 30, xp: 12 }, { source: 'level', gold: 10, xp: 0 }];

/** Stores `docs` as the account's save: the first time by choosing the local save, later as an account write. */
export async function store(f: Harness, docs: AccountCollection, proof = f.proof, device = f.device): Promise<void> {
  const read = await f.store.accounts.read(proof, device);
  if (!read.account) await f.store.accounts.select(proof, device, { local: docs, accountRevision: 0, deviceRevision: read.device.revision, choice: 'local' }, LIMITS);
  else await f.store.accounts.write(proof, device, docs, read.account.revision, LIMITS);
}
const live = (f: Harness) => ({ store: f.store, matches: { enabled: true, economyLive: true } });
const read = (f: Harness, profileId = 'pa', accountId = f.proof.accountId) => economyReply(live(f), accountId, profileId);
/** Issues a bot ticket of `profileId` at `issuedAt`. */
async function issue(f: Harness, id: string, issuedAt: number, profileId = 'pa'): Promise<void> {
  const t = { ...ticket(id, 'bot', profileId), issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS };
  expect(await f.store.matches.issue(f.proof, f.device, t, limits)).toMatchObject({ kind: 'ok' });
}
/** Commits the issued ticket `id` as a verified win at `at`; its ledger rows. */
async function commit(f: Harness, id: string, at: number): Promise<LedgerEntry[]> {
  expect(await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id), { now: at }))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  return (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === id);
}
/** Settles a verified bot ticket of `profileId` issued at `issuedAt`, committed at `at`; its ledger rows. */
async function settle(f: Harness, id: string, issuedAt: number, at: number, profileId = 'pa'): Promise<LedgerEntry[]> {
  await issue(f, id, issuedAt, profileId);
  return commit(f, id, at);
}
const sum = (rows: readonly LedgerEntry[]) => ({ gold: rows.reduce((n, e) => n + e.gold, 0), xp: rows.reduce((n, e) => n + e.xp, 0) });
/** The stored account save: its revision and the gold and XP of `profileId`'s stats document. */
async function savedStats(f: Harness, profileId = 'pa'): Promise<{ revision: number; gold: number; xp: number }> {
  const account = (await f.store.accounts.read(f.proof, f.device)).account!;
  const stats = account.collection.find(d => d.key === `stats:${profileId}`)!.body as { gold: number; xp: number };
  return { revision: account.revision, gold: stats.gold, xp: stats.xp };
}

/** Settles a tournament ticket of `bracketId` with pa on side 0 that pa wins, issued at `issuedAt`, committed 100 ms later. */
async function tournamentWin(f: Harness, id: string, bracketId: string, issuedAt: number): Promise<{ ticketId: string; winnerSide: 0 }> {
  const mode: MatchTicketMode = 'tournament';
  const t = { ...ticket(id, mode, 'pa'), issuedAt, expiresAt: issuedAt + MATCH_TICKET_TTL_MS, bracketId, localSeat: null };
  expect(await f.store.matches.issue(f.proof, f.device, t, limits)).toMatchObject({ kind: 'ok' });
  const result: VerifiedResult = { ticketId: id, mode, version: t.version, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 };
  const won: Outcome = { ok: true, result, end: null };
  expect(await f.store.matches.commit(f.proof, f.device, id, input(1, won, { now: issuedAt + 100 }))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
  return { ticketId: id, winnerSide: 0 };
}

export function economyCutoverContract(name: string, make: () => Promise<CutoverRig>): void {
  contractSuite(`1518 ${name} economy cutover contract`, () => {
    it('RED-1: after the opening the read answers the synced save, not the shadow rows', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      await r.book(me, 'pa', SHADOW);
      await f.store.cutover.open(OPEN_AT);
      expect(await read(f)).toEqual({ live: true, gold: 1234, xp: 5678, owned: A_OWNED, revision: 0, quests: null });
    });

    it('RED-2: with the env set and no open epoch the read answers { live: false } (fail closed)', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      await r.book(me, 'pa', SHADOW);
      expect(await read(f)).toEqual({ live: false });
    });

    it('opens every live profile of every account once, unverified; resets the balances to the snapshot; records the boundary; freezes the baseline', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      const b = await opponent(f, 'guest-q', 'q1');
      await r.book(me, 'pa', SHADOW);
      // A profile with shadow rows that no save holds at the opening.
      await r.book(me, 'px', [{ source: 'match', gold: 25, xp: 5 }]);
      expect(await f.store.cutover.epoch()).toBeNull();

      expect(await f.store.cutover.open(OPEN_AT)).toEqual({ epoch: 1, opened: 3 });
      expect(await f.store.cutover.epoch()).toEqual({ epoch: 1, openedAt: OPEN_AT, closedAt: null, boundaryId: 3 });
      const opened = { provenance: 'unverified', epoch: 1, openedAt: OPEN_AT };
      expect(await f.store.cutover.opening(me, 'pa')).toEqual({ gold: 1234, xp: 5678, owned: A_OWNED, goldEarned: 2000, rewardStreak: 3, rewardLevel: 4, ...opened });
      // No stats document: the documented defaults.
      expect(await f.store.cutover.opening(me, 'pc')).toEqual({ ...FRESH, owned: STARTER, ...opened });
      expect(await f.store.cutover.opening(b.proof.accountId, 'q1')).toEqual({ ...FRESH, owned: STARTER, ...opened });
      // A deleted profile (tombstone) and a profile only the ledger knows open nothing.
      expect(await f.store.cutover.opening(me, 'pd')).toBeNull();
      expect(await f.store.cutover.opening(me, 'px')).toBeNull();

      expect(await f.store.ledger.balance(me, 'pa')).toEqual({ gold: 1234, xp: 5678, goldEarned: 2000, rewardStreak: 3, rewardLevel: 4 });
      expect(await f.store.ledger.balance(me, 'pc')).toEqual(FRESH);
      expect(await f.store.ledger.balance(me, 'px')).toBeNull();
      expect(await read(f, 'px')).toEqual({ live: true, gold: 0, xp: 0, owned: [], revision: 0, quests: null });
      expect(await read(f, 'q1', b.proof.accountId)).toEqual({ live: true, gold: 0, xp: 0, owned: STARTER, revision: 0, quests: null });

      const baseline = (await f.store.achievements.progress(me, 'pa')).baseline!;
      expect(baseline).toMatchObject({ claims: { games: 1, wins: 1 }, inventory: A_OWNED, at: OPEN_AT, stats: { games: 40, wins: 25 } });
      expect((await f.store.achievements.progress(me, 'pc')).baseline).toMatchObject({ claims: {}, inventory: STARTER, at: OPEN_AT });
    });

    it('a ticket issued before the opening and settled after books preopen rows: read, balance and the shop\'s short check stay at 1234', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      await r.book(me, 'pa', SHADOW);
      await f.store.cutover.open(OPEN_AT);

      const pre = await settle(f, 'pre', OPEN_AT - 1, OPEN_AT + 100);
      expect(pre.map(e => e.source)).toEqual(['preopen']);
      expect(pre[0]!.gold).toBeGreaterThan(0);
      expect(await read(f)).toEqual({ live: true, gold: 1234, xp: 5678, owned: A_OWNED, revision: 0, quests: null });
      expect(await f.store.ledger.balance(me, 'pa')).toEqual({ gold: 1234, xp: 5678, goldEarned: 2000, rewardStreak: 3, rewardLevel: 4 });

      // The shop reads the same balance: 1234 buys a 60-gold cap, and the read follows the purchase.
      expect(await f.store.shop.purchase(f.proof, f.device, { profileId: 'pa', itemId: 'cap:rot', quoteVersion: CATALOGUE_VERSION, requestId: 'buy-1', at: OPEN_AT + 200 }))
        .toMatchObject({ kind: 'ok', purchase: { price: 60 } });
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 1174 });
      expect(await read(f)).toEqual({ live: true, gold: 1174, xp: 5678, owned: [...A_OWNED, 'cap:rot'], revision: 1, quests: null });

      // A ticket issued at the opening pays as usual, on top of the snapshot, in the read and the balance alike.
      const post = await settle(f, 'post', OPEN_AT, OPEN_AT + 300);
      expect(post.map(e => e.source)).toContain('match');
      const gold = 1174 + post.reduce((n, e) => n + e.gold, 0), xp = 5678 + post.reduce((n, e) => n + e.xp, 0);
      expect(await read(f)).toEqual({ live: true, gold, xp, owned: [...A_OWNED, 'cap:rot'], revision: 1 + post.length, quests: null });
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold, xp, rewardStreak: 4 });

      // A held row never counts.
      await r.book(me, 'pa', [{ source: 'held', gold: 500, xp: 300 }]);
      expect(await read(f)).toEqual({ live: true, gold, xp, owned: [...A_OWNED, 'cap:rot'], revision: 1 + post.length, quests: null });
    });

    it('opens once: a second open, also a concurrent one, opens nothing; a deleted and re-uploaded profile keeps its opening; a later profile reads fresh', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      const both = await Promise.all([f.store.cutover.open(OPEN_AT), f.store.cutover.open(OPEN_AT + 5)]);
      expect(both.map(o => o.opened).sort()).toEqual([0, 2]);
      expect(both.map(o => o.epoch)).toEqual([1, 1]);
      expect(await f.store.cutover.open(OPEN_AT + 1000)).toEqual({ epoch: 1, opened: 0 });
      expect((await f.store.cutover.epoch())!.openedAt).toBeLessThanOrEqual(OPEN_AT + 5);
      const first = await f.store.cutover.opening(me, 'pa');

      // pa leaves the save, then comes back with other numbers; the server keeps its one opening.
      await store(f, FIXTURE.filter(d => !d.key.endsWith(':pa')));
      const back = FIXTURE.map(d => (d.key === 'stats:pa' ? { ...d, body: { ...(d.body as object), gold: 999_999 } } : d));
      await store(f, back);
      expect(await f.store.cutover.open(OPEN_AT + 2000)).toEqual({ epoch: 1, opened: 0 });
      expect(await f.store.cutover.opening(me, 'pa')).toEqual(first);
      expect(await read(f)).toMatchObject({ live: true, gold: 1234 });

      // A profile first seen after the opening gets the fresh economy.
      await store(f, [...back, { key: 'profile:pb', body: { id: 'pb', name: 'B', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: ['cap:gelb'] }, updatedAt: 1 }]);
      expect(await f.store.cutover.opening(me, 'pb')).toBeNull();
      expect(await read(f, 'pb')).toEqual({ live: true, gold: 0, xp: 0, owned: [], revision: 0, quests: null });
    });

    it('boot: env unset writes nothing; env set opens and logs the count; a second boot opens nothing', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, log: string[] = [];
      await store(f, FIXTURE);
      await r.book(me, 'pa', SHADOW);
      const revision = (await savedStats(f)).revision;
      expect(await economyAtBoot(f.store.cutover, false, OPEN_AT, line => log.push(line))).toBe(true);
      expect(log).toEqual([]);
      expect((await savedStats(f)).revision).toBe(revision);
      expect(await f.store.cutover.epoch()).toBeNull();
      expect(await f.store.cutover.opening(me, 'pa')).toBeNull();
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 40 });

      await economyAtBoot(f.store.cutover, true, OPEN_AT, line => log.push(line));
      await economyAtBoot(f.store.cutover, true, OPEN_AT + 1, line => log.push(line));
      expect(log).toEqual(['economy opened: epoch 1, 2 profiles', `economy live: epoch 1, opened at ${new Date(OPEN_AT).toISOString()}`]);
      expect(await read(f)).toMatchObject({ live: true, gold: 1234 });
    });

    it('a failed opening writes nothing, logs why, and the read stays { live: false }', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, log: string[] = [];
      await store(f, FIXTURE);
      await r.book(me, 'pa', SHADOW);
      await r.breakOpening();
      expect(await economyAtBoot(f.store.cutover, true, OPEN_AT, line => log.push(line))).toBe(true);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatch(/^economy opening failed: .+; the economy stays closed \(live: false\)$/);
      expect(await f.store.cutover.epoch()).toBeNull();
      expect(await f.store.cutover.opening(me, 'pa')).toBeNull();
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 40 });
      expect((await f.store.achievements.progress(me, 'pa')).baseline).toBeNull();
      expect(await read(f)).toEqual({ live: false });
    });

    it('#1532 boot with the env unset closes the epoch and writes the server view into the save once, with a revision bump; a second boot writes nothing', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, log: string[] = [];
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      await r.book(me, 'pa', [{ source: 'match', gold: 100, xp: 0 }]);
      const before = await savedStats(f);
      expect(before.gold).toBe(1234);

      expect(await economyAtBoot(f.store.cutover, false, OPEN_AT + 1000, line => log.push(line))).toBe(true);
      const after = await savedStats(f);
      expect(after.gold).toBe(1334);
      expect(after).toEqual({ revision: before.revision + 1, gold: 1334, xp: 5678 });
      expect(log).toEqual(['economy closed: epoch 1, 1 saves written back']);
      expect(await f.store.cutover.epoch()).toBeNull();
      expect(await read(f)).toEqual({ live: false });

      await economyAtBoot(f.store.cutover, false, OPEN_AT + 2000, line => log.push(line));
      expect(await savedStats(f)).toEqual(after);
      expect(log).toHaveLength(1);

      // The client's first write after the rollback carries the gold earned while live; its growth is judged from what the
      // close wrote, so it is accepted.
      const pulled = (await f.store.accounts.read(f.proof, f.device)).account!;
      expect(await f.store.accounts.write(f.proof, f.device, pulled.collection, pulled.revision, LIMITS)).toMatchObject({ revision: pulled.revision + 1 });
    });

    it('#1532 a failed close logs why and tells the boot not to serve; the epoch stays open and no save changes', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, log: string[] = [];
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      await r.book(me, 'pa', [{ source: 'match', gold: 100, xp: 0 }]);
      const before = await savedStats(f);
      await r.breakClosing();
      expect(await economyAtBoot(f.store.cutover, false, OPEN_AT + 1000, line => log.push(line))).toBe(false);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatch(/^economy closing failed: .+/);
      expect(await f.store.cutover.epoch()).toMatchObject({ epoch: 1, closedAt: null });
      expect(await savedStats(f)).toEqual(before);
    });

    it('#1532 rows booked after the close for a ticket issued while live are late; the late write-back adds their gold and XP once and never runs on its own', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, CLOSE = OPEN_AT + 1000;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      const live = sum(await settle(f, 'live', OPEN_AT + 10, OPEN_AT + 20));
      await issue(f, 'late', OPEN_AT + 500);
      await settle(f, 'pre', OPEN_AT - 1, OPEN_AT + 600);
      await economyAtBoot(f.store.cutover, false, CLOSE, () => undefined);
      const closed = await savedStats(f);
      expect(closed).toMatchObject({ gold: 1234 + live.gold, xp: 5678 + live.xp });
      expect(await f.store.cutover.late()).toEqual([]);

      // What a settlement after the close books for the ticket issued while live.
      await r.book(me, 'pa', [{ source: 'match', gold: 30, xp: 12, ticketId: 'late', bookedAt: CLOSE + 100 }]);
      const late = { gold: 30, xp: 12 };
      // Issued after the close: the client pays it itself, so it is not late.
      await settle(f, 'after', CLOSE + 50, CLOSE + 200);
      const row = { accountId: me, profileId: 'pa', count: 1, gold: 30, xp: late.xp };
      expect(await f.store.cutover.late()).toEqual([{ ...row, label: 'late' }]);

      // A boot never pays them.
      await economyAtBoot(f.store.cutover, false, CLOSE + 300, () => undefined);
      expect(await savedStats(f)).toEqual(closed);

      expect(await f.store.cutover.writeLate(CLOSE + 400)).toEqual({ written: 1, skipped: 0, gold: 30, xp: late.xp });
      const paid = await savedStats(f);
      expect(paid).toEqual({ revision: closed.revision + 1, gold: closed.gold + 30, xp: closed.xp + late.xp });
      expect(await f.store.cutover.late()).toEqual([{ ...row, label: 'late-written' }]);
      expect(await f.store.cutover.writeLate(CLOSE + 500)).toEqual({ written: 0, skipped: 0, gold: 0, xp: 0 });
      expect(await savedStats(f)).toEqual(paid);
    });

    it('#1532 the late write-back refuses while an epoch is open and skips a profile the save no longer holds', async () => {
      const r = await make(), f = r.f, CLOSE = OPEN_AT + 1000;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      await expect(f.store.cutover.writeLate(OPEN_AT + 10)).rejects.toThrow(/open/);
      await issue(f, 'late', OPEN_AT + 500);
      await economyAtBoot(f.store.cutover, false, CLOSE, () => undefined);
      await r.book(f.proof.accountId, 'pa', [{ source: 'match', gold: 30, xp: 12, ticketId: 'late', bookedAt: CLOSE + 100 }]);
      await store(f, FIXTURE.filter(d => !d.key.endsWith(':pa')));
      const before = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
      expect(await f.store.cutover.writeLate(CLOSE + 400)).toMatchObject({ written: 0, skipped: 1, gold: 0 });
      expect((await f.store.accounts.read(f.proof, f.device)).account!.revision).toBe(before);
      expect((await f.store.cutover.late()).map(l => l.label)).toEqual(['late']);
    });

    it('#1532 late rows of a profile first seen while live are listed as late-unopened and never written back', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, CLOSE = OPEN_AT + 1000;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      const pb = { key: 'profile:pb', body: { id: 'pb', name: 'B', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 1 };
      await store(f, [...FIXTURE, pb as AccountCollection[number]]);
      await issue(f, 'late-b', OPEN_AT + 500, 'pb');
      await economyAtBoot(f.store.cutover, false, CLOSE, () => undefined);
      await r.book(me, 'pb', [{ source: 'match', gold: 30, xp: 12, ticketId: 'late-b', bookedAt: CLOSE + 100 }]);
      expect(await f.store.cutover.late()).toEqual([{ accountId: me, profileId: 'pb', count: 1, gold: 30, xp: 12, label: 'late-unopened' }]);
      const before = (await f.store.accounts.read(f.proof, f.device)).account!.revision;
      expect(await f.store.cutover.writeLate(CLOSE + 400)).toEqual({ written: 0, skipped: 0, gold: 0, xp: 0 });
      expect((await f.store.accounts.read(f.proof, f.device)).account!.revision).toBe(before);
    });

    it('#1530 a podium whose final ticket was issued before the opening books a preopen row and moves no balance; one issued after pays 60', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, t = f.store.tournaments;
      await store(f, FIXTURE);
      expect(await t.openBracket(f.proof, f.device, { id: 'br-pre', format: 'single', players: 4, at: OPEN_AT - 60_000 })).toMatchObject({ kind: 'ok' });
      const pre = [await tournamentWin(f, 'tp1', 'br-pre', OPEN_AT - 50_000), await tournamentWin(f, 'tp2', 'br-pre', OPEN_AT - 40_000)];
      await f.store.cutover.open(OPEN_AT);

      expect(await t.register(f.proof, f.device, { profileId: 'pa', bracketId: 'br-pre', matches: pre, at: OPEN_AT + 1000 })).toEqual({ kind: 'booked' });
      const podium = (await f.store.ledger.entries(me)).filter(e => e.ticketId === 'tournament:br-pre');
      expect(podium.map(e => [e.source, e.gold])).toEqual([['preopen', 60]]);
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 1234, goldEarned: 2000 });
      expect(await read(f)).toMatchObject({ gold: 1234, revision: 0 });

      expect(await t.openBracket(f.proof, f.device, { id: 'br-post', format: 'single', players: 4, at: OPEN_AT + 2000 })).toMatchObject({ kind: 'ok' });
      const post = [await tournamentWin(f, 'tq1', 'br-post', OPEN_AT + 3000), await tournamentWin(f, 'tq2', 'br-post', OPEN_AT + 4000)];
      const before = (await f.store.ledger.balance(me, 'pa'))!, read0 = (await read(f)) as { gold: number };
      expect(await t.register(f.proof, f.device, { profileId: 'pa', bracketId: 'br-post', matches: post, at: OPEN_AT + 5000 })).toEqual({ kind: 'booked' });
      expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'tournament:br-post').map(e => [e.source, e.gold])).toEqual([['tournament', 60]]);
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: before.gold + 60, goldEarned: before.goldEarned + 60 });
      expect(await read(f)).toMatchObject({ gold: read0.gold + 60 });
    });

    it('#1530 a seat whose ticket books preopen gains no achievement progress; a ticket issued at the opening counts on top of the baseline', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      await settle(f, 'pre', OPEN_AT - 1, OPEN_AT + 100);
      expect((await f.store.achievements.progress(me, 'pa')).progress).toBeNull();
      await settle(f, 'post', OPEN_AT, OPEN_AT + 200);
      expect((await f.store.achievements.progress(me, 'pa')).progress).toMatchObject({ counters: { games: 1, wins: 1 }, through: { id: 'post' } });
    });

    it('1995 AC-2 progress before quests preserves preopen credits and credits a ticket at the opening', async () => {
      const { f } = await make(), me = f.proof.accountId, pid = questClient.creditingProfile(), m = f.store.matches;
      await store(f, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }]);
      await f.store.cutover.open(250);
      const balance = await f.store.ledger.balance(me, pid), quests = await f.store.quests.state(me, pid), progress = await f.store.achievements.progress(me, pid);
      expect(await m.issue(f.proof, f.device, questTicket('pre-order', 'bot', pid, 240), questLimits)).toMatchObject({ kind: 'ok' });
      const t = (await m.read(f.proof, f.device, 'pre-order'))!, outcome = questOk('pre-order');
      if (!outcome.ok || !outcome.result) throw new Error('expected a verified fixture');
      // Exercise the real adapters with the changed production order, without replacing their creditors or policy.
      const order = ticketClosing(t, { seat: 0, status: 'settled', result: outcome.result }, DEFAULT_ENDINGS).effects(null).map(e => e.kind);
      expect(order.indexOf('progress')).toBeLessThan(order.indexOf('quests'));
      expect(await m.commit(f.proof, f.device, 'pre-order', questInput(1, outcome, 260))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'pre-order').map(e => e.source)).toEqual(['preopen']);
      expect(await f.store.ledger.balance(me, pid)).toEqual(balance);
      expect(await f.store.quests.state(me, pid)).toEqual(quests);
      expect(await f.store.achievements.progress(me, pid)).toEqual(progress);
      // The strict boundary still credits both stores: the order must not suppress all progress to hide the regression.
      expect(await m.issue(f.proof, f.device, questTicket('at-order', 'bot', pid, 250), questLimits)).toMatchObject({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'at-order', questInput(1, questOk('at-order'), 270))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'at-order').map(e => e.source)).toContain('match');
      expect((await f.store.achievements.progress(me, pid)).progress).toMatchObject({ counters: { games: 1, wins: 1 }, through: { id: 'at-order' } });
      expect((await f.store.quests.state(me, pid))?.settlementSequence).toBe(1);
      expect(finishedOf(await f.store.quests.state(me, pid))).not.toEqual([]);
    });

    it('#1530 a ticket issued exactly at the opening is no preopen ticket: it credits its quests (the preopen case is AC-2 below)', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, m = f.store.matches, pid = questClient.creditingProfile();
      // The quest fixtures' clock: 1970-01-01, the day their quest period pins. The epoch opens at 150.
      await store(f, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }]);
      await f.store.cutover.open(150);
      expect(await m.issue(f.proof, f.device, questTicket('qat', 'bot', pid, 150), questLimits)).toMatchObject({ kind: 'ok' });
      expect(await m.commit(f.proof, f.device, 'qat', questInput(1, questOk('qat'), 250))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'qat').map(e => e.source)).toContain('match');
      expect(finishedOf(await f.store.quests.state(me, pid))).not.toEqual([]);
    });

    it('#1530 the shop refuses an item the opening holds as owned and books nothing; an item it does not hold sells', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      const buy = (itemId: string, requestId: string) => f.store.shop.purchase(f.proof, f.device, { profileId: 'pa', itemId, quoteVersion: CATALOGUE_VERSION, requestId, at: OPEN_AT + 100 });
      expect(await buy('spacesuit', 'buy-owned')).toEqual({ kind: 'owned' });
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 1234 });
      expect((await f.store.ledger.entries(me)).filter(e => e.source === 'purchase')).toEqual([]);
      expect(await buy('cap:rot', 'buy-new')).toMatchObject({ kind: 'ok' });
    });

    it('#1530 a set prices only the parts the opening does not hold, adds only those, and a set the opening holds whole is owned', async () => {
      const withParts = (parts: readonly string[]): AccountCollection => FIXTURE.map(d => d.key !== 'profile:pa' ? d
        : { ...d, body: { ...(d.body as Record<string, unknown>), inventory: [...((d.body as { inventory: string[] }).inventory), ...parts] } });
      const buySet = (f: Harness, requestId: string) => f.store.shop.purchaseSet(f.proof, f.device, { profileId: 'pa', setId: SANTA, quoteVersion: CATALOGUE_VERSION, requestId, at: WINTER });

      const r = await make(), f = r.f, me = f.proof.accountId;
      await store(f, withParts(['santahat']));
      await f.store.cutover.open(WINTER - 60_000);
      const missing = SANTA_PARTS.slice(1), price = setPriceOf(missing);
      expect(await buySet(f, 'set-1')).toEqual({ kind: 'ok', purchase: { requestId: 'set-1', profileId: 'pa', setId: SANTA, items: missing, price, bookedAt: WINTER } });
      expect(await f.store.ledger.balance(me, 'pa')).toMatchObject({ gold: 1234 - price });
      expect((await f.store.ledger.entries(me)).filter(e => e.source === 'purchase').map(e => e.itemId)).toEqual(missing);

      const whole = await make(), g = whole.f;
      await store(g, withParts([...SANTA_PARTS]));
      await g.store.cutover.open(WINTER - 60_000);
      expect(await buySet(g, 'set-2')).toEqual({ kind: 'owned' });
      expect(await g.store.ledger.balance(g.proof.accountId, 'pa')).toMatchObject({ gold: 1234 });
      expect((await g.store.ledger.entries(g.proof.accountId)).filter(e => e.source === 'purchase')).toEqual([]);
    });
  });

  // #1531 (#1347 plan T5): before the switch the client pays quest gold itself. A quest the server shows as finished and
  // unclaimed, but the snapshot shows as claimed, was paid by the client: the opening closes it with the receipt `opening` and
  // no ledger row, so its claim books nothing. Quests run in 1970 here, as in the quest contract (`questClient`).
  contractSuite(`1531 ${name} quests the snapshot already paid`, () => {
    const AT = 300;
    const questRows = async (f: Harness) => (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'quest');
    const claim = (f: Harness, profileId: string, questId: string, requestId: string) => f.store.quests.claim(f.proof, f.device, { profileId, questId, requestId, at: AT });
    /** The save of `pid` whose quest state is the server's, with `claimed` paid by the client (receipt `quest:<id>`). */
    const save = (pid: string, server: QuestState, claimed: readonly string[]): AccountCollection => {
      const quests = JSON.parse(JSON.stringify(server)) as QuestState;
      for (const q of [quests.daily, quests.weekly, ...quests.archived].flatMap(p => p.quests)) if (claimed.includes(q.id)) q.receipt = `quest:${q.id}`;
      return [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 250 }, { key: `stats:${pid}`, body: { ...(statsBody(pid, ZONE) as object), quests }, updatedAt: 250 }];
    };
    /** A won bot ticket of `pid` issued at 100 and settled at 200: the server's state and its finished, unclaimed quests. */
    const won = async (f: Harness, pid: string) => {
      await store(f, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }]);
      expect(await f.store.matches.issue(f.proof, f.device, questTicket('c1', 'bot', pid), questLimits)).toMatchObject({ kind: 'ok' });
      await f.store.matches.commit(f.proof, f.device, 'c1', questInput(1, questOk('c1')));
      const state = (await f.store.quests.state(f.proof.accountId, pid))!, done = finishedOf(state);
      expect(done.length, 'finished quests').toBeGreaterThan(0);
      return { state, done };
    };

    it('RED: a quest claimed in the snapshot gets the receipt opening and no ledger row; its claim books nothing and answers claimed', async () => {
      const { f } = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      // The issue names a 20-gold quest; the catalogue has no such tier (5, 10, 15, 100, 150), so the finished 5-gold quest stands in.
      const { state, done } = await won(f, pid), paid = done[0]!;
      expect(paid.gold).toBe(5);
      await store(f, save(pid, state, [paid.id]));
      await f.store.cutover.open(250);
      const balance = await f.store.ledger.balance(me, pid);
      const answer = await claim(f, pid, paid.id, 'r1');
      expect((await questRows(f)).length, 'expected 0 quest rows after opening').toBe(0);
      expect(answer).toEqual({ kind: 'claimed' });
      expect(await f.store.ledger.balance(me, pid)).toEqual(balance);
      const closed = (await f.store.quests.state(me, pid))!;
      expect([closed.daily, closed.weekly].flatMap(p => p.quests).find(q => q.id === paid.id)!.receipt).toBe('opening');
      // The other finished quests the snapshot shows as unclaimed are untouched.
      for (const q of done.filter(x => x !== paid)) expect([closed.daily, closed.weekly].flatMap(p => p.quests).find(x => x.id === q.id)!.receipt).toBeUndefined();
    });

    it('a quest the snapshot shows as unclaimed stays claimable exactly once; a repeat books nothing', async () => {
      const { f } = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const { state, done } = await won(f, pid), q = done[0]!;
      await store(f, save(pid, state, []));
      await f.store.cutover.open(250);
      expect(await f.store.quests.state(me, pid)).toEqual(state);
      const before = (await f.store.ledger.balance(me, pid))!.gold;
      expect(await claim(f, pid, q.id, 'u1')).toMatchObject({ kind: 'ok', claim: { questId: q.id, gold: q.gold } });
      expect(await claim(f, pid, q.id, 'u2')).toEqual({ kind: 'claimed' });
      expect((await questRows(f)).map(e => [e.ticketId, e.gold])).toEqual([[`quest:${q.id}`, q.gold]]);
      expect((await f.store.ledger.balance(me, pid))!.gold).toBe(before + q.gold);
    });

    it('a quest with a settlement-time row (booked before #1501) stays unpayable, claimed in the snapshot or not', async () => {
      const r = await make(), f = r.f, me = f.proof.accountId, pid = questClient.creditingProfile();
      const { state, done } = await won(f, pid), q = done[0]!;
      await r.book(me, pid, [{ source: 'quest', gold: q.gold, xp: 0, ticketId: `quest:${q.id}` }]);
      await store(f, save(pid, state, []));
      await f.store.cutover.open(250);
      expect(await claim(f, pid, q.id, 'l1')).toEqual({ kind: 'claimed' });
      expect((await questRows(f)).map(e => [e.ticketId, e.requestId ?? null])).toEqual([[`quest:${q.id}`, null]]);
    });

    /**
     * #1539: the client finished and claimed `paid` from play the server did not see (its own reducers, the default won bot
     * match). The save carries that claim; the server holds `row` (a visit: every quest at 0) or nothing. After the opening a
     * ticket issued at 260 finishes the same instance on the server; its claim must book nothing.
     */
    const paidByClient = async (row: boolean) => {
      const { f } = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      const client = questClient.settle(pid, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared: questTicket('x', 'bot', pid).declared!, result: (questOk('x') as { result: VerifiedResult }).result });
      const paid = finishedOf(client.state)[0]!;
      await store(f, save(pid, client.state, [paid.id]));
      if (row) {
        expect(await f.store.quests.visit(f.proof, f.device, pid, 100)).toBe('ok');
        const s = (await f.store.quests.state(me, pid))!, q = [s.daily, s.weekly].flatMap(p => p.quests).find(x => x.id === paid.id)!;
        expect(q.progress, 'server progress below the target at the opening').toBeLessThan(q.target);
      } else expect(await f.store.quests.state(me, pid)).toBeNull();
      await f.store.cutover.open(250);
      expect(await f.store.matches.issue(f.proof, f.device, questTicket('c2', 'bot', pid, 260), questLimits)).toMatchObject({ kind: 'ok' });
      await f.store.matches.commit(f.proof, f.device, 'c2', questInput(1, questOk('c2'), 280));
      const balance = await f.store.ledger.balance(me, pid);
      const answer = await claim(f, pid, paid.id, 'r-late');
      expect((await questRows(f)).filter(e => e.ticketId === `quest:${paid.id}`).map(e => e.gold), 'quest gold booked for a quest the client paid').toEqual([]);
      expect(answer).toEqual({ kind: 'claimed' });
      expect(await f.store.ledger.balance(me, pid)).toEqual(balance);
      const closed = await f.store.quests.state(me, pid);
      expect(closed && [closed.daily, closed.weekly].flatMap(p => p.quests).find(q => q.id === paid.id)?.receipt).toBe('opening');
    };

    it('RED #1539: a snapshot-claimed quest the server holds below its target is closed at the opening; later tickets finish it, its claim books 0', async () => {
      await paidByClient(true);
    });

    it('RED #1539: a snapshot-claimed quest of a profile without a server quest state is closed at the opening (row created); its claim books 0', async () => {
      await paidByClient(false);
    });

    it('#1530 AC-2 a preopen ticket gives no quest credit: issued before the opening, settled after, the server quest state stays as it was', async () => {
      const { f } = await make(), me = f.proof.accountId, pid = questClient.creditingProfile();
      await store(f, [{ key: `profile:${pid}`, body: profileBody(pid), updatedAt: 100 }, { key: `stats:${pid}`, body: statsBody(pid, ZONE), updatedAt: 100 }]);
      expect(await f.store.quests.visit(f.proof, f.device, pid, 100)).toBe('ok');
      const before = await f.store.quests.state(me, pid);
      await f.store.cutover.open(250);
      expect(await f.store.matches.issue(f.proof, f.device, questTicket('pre', 'bot', pid, 240), questLimits)).toMatchObject({ kind: 'ok' });
      await f.store.matches.commit(f.proof, f.device, 'pre', questInput(1, questOk('pre'), 260));
      expect((await f.store.ledger.entries(me)).filter(e => e.ticketId === 'pre').map(e => e.source)).toEqual(['preopen']);
      expect(await f.store.quests.state(me, pid)).toEqual(before);
      expect(finishedOf(await f.store.quests.state(me, pid))).toEqual([]);
    });

    it('the opening of a profile without a server quest state or without claimed quests writes no quest state', async () => {
      const { f } = await make(), me = f.proof.accountId;
      await store(f, FIXTURE);
      await f.store.cutover.open(OPEN_AT);
      expect(await f.store.quests.state(me, 'pa')).toBeNull();
      expect(await f.store.quests.state(me, 'pc')).toBeNull();
    });
  });
}

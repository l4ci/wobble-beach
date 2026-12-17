import { afterEach, expect, it, vi } from 'vitest';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { DEFAULT_ENDINGS, type EndingLimits } from '../src/match-endings';
import { NO_ENDINGS, NO_PAIR } from '../src/ending-counts';
import type { Outcome } from '../src/match-store';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import type { VerifiedResult } from '@wobble/shared';
import { V, declared, input, limits, lk, ok, opponent, seatEnd, ticket, withProfile } from './ledger-contract';
import { account } from './rating-contract';
import { finishedOf, profileBody, questClient, statsBody, ZONE, type ClientMatch } from './quest-fixtures';

// Shared closing-effects contract: ratings, ledger, quests and progress through both stores.
// Online endings per account and per pair of accounts (#1339) through the match store: every closing of a two-seat online
// ticket is counted once, whatever path closes it; a ranked result between a pair the configured rule marks suspicious changes
// no Elo and is logged. Runs on memory (ending-counts.test.ts) and PostgreSQL (ending-counts.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type Seat = { proof: Harness['proof']; device: string };

const me = (f: Harness): Seat => ({ proof: f.proof, device: f.device });
const ratingOf = (f: Harness, s: Seat) => f.store.ratings.read(s.proof, s.device);
/** A ranked ticket `id` of the harness account (seat 0, profile `mine`) against `guest` (seat 1, profile `theirs`). */
async function ranked(f: Harness, id: string, guest: Seat, mine = 'p1', theirs = 'p2'): Promise<void> {
  expect(await f.store.matches.issueRanked({ proof: f.proof, device: f.device, profileId: mine, declared }, { proof: guest.proof, device: guest.device, profileId: theirs, declared },
    { ...ticket(id, 'online', mine), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
}
/** A ranked ticket `id` that `host` (seat 0, profile `theirs`) issues against the harness account (seat 1, profile `mine`). */
async function rankedBy(f: Harness, id: string, host: Seat, mine = 'p1', theirs = 'p2'): Promise<void> {
  expect(await f.store.matches.issueRanked({ proof: host.proof, device: host.device, profileId: theirs, declared }, { proof: f.proof, device: f.device, profileId: mine, declared },
    { ...ticket(id, 'online', theirs), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
}
/** Seat 1 confirms tick 90 and goes silent; seat 0 sends its unfinished log and is still there 90 s later: seat 0 wins by departure (R5). */
async function departure(f: Harness, id: string, leaver: Seat, at: number, lim: EndingLimits = DEFAULT_ENDINGS): Promise<void> {
  const m = f.store.matches;
  expect(await m.checkpoint(leaver.proof, leaver.device, id, { tick: 90, digest: lk(1090), now: at - 50, serverVersion: V }, lim)).toEqual({ kind: 'ok' });
  await m.commit(f.proof, f.device, id, input(1, { ok: true, result: null, end: seatEnd(120) } satisfies Outcome, { now: at, length: 120, endings: lim }));
  await m.status(f.proof, f.device, id, at - 50 + lim.silenceMs, V, lim);
  expect(await m.read(f.proof, f.device, id)).toMatchObject({ status: 'settled', result: { ending: 'departure', winner: 0 } });
}
/** Stores profile `id` with a stats document that pins the quest zone, so the server assigns and credits its quests. */
async function withQuestDocs(f: Harness, proof: Harness['proof'], device: string, id: string): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const local = [{ key: `profile:${id}` as const, body: profileBody(id), updatedAt: 100 }, { key: `stats:${id}` as const, body: statsBody(id, ZONE), updatedAt: 100 }];
  await f.store.accounts.select(proof, device, { local, accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}
/** An unranked online ticket `id` of the harness account, joined by `guest`. */
async function unranked(f: Harness, id: string, guest: Seat): Promise<void> {
  expect(await f.store.matches.issue(f.proof, f.device, ticket(id, 'online', 'p1'), limits)).toMatchObject({ kind: 'ok' });
  expect(await f.store.matches.join(guest.proof, guest.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared })).toMatchObject({ kind: 'ok' });
}
/** Both seats (`guest` and `host`, the harness account by default) send the same finished log: settled at once (R1, a normal ending). */
async function normal(f: Harness, id: string, guest: Seat, lim: EndingLimits = DEFAULT_ENDINGS, host: Seat = me(f)): Promise<void> {
  await f.store.matches.commit(host.proof, host.device, id, input(1, ok(id, 'online'), { endings: lim }));
  await f.store.matches.commit(guest.proof, guest.device, id, input(1, ok(id, 'online'), { endings: lim }));
  expect(await f.store.matches.read(host.proof, host.device, id)).toMatchObject({ status: 'settled' });
}
/** Seat 1 (`guest`) confirms tick 90, seat 0 (`host`, the harness account by default) sends a finished log at `at`; the sweep settles it as a one-receipt win of seat 0 (R3). */
async function oneReceipt(f: Harness, id: string, guest: Seat, at: number, lim: EndingLimits = DEFAULT_ENDINGS, host: Seat = me(f)): Promise<void> {
  const m = f.store.matches;
  expect(await m.checkpoint(guest.proof, guest.device, id, { tick: 90, digest: lk(1090), now: at - 50, serverVersion: V }, lim)).toEqual({ kind: 'ok' });
  await m.commit(host.proof, host.device, id, input(1, ok(id, 'online'), { now: at, endings: lim }));
  expect(await m.settleDue(at + lim.objectionMs, 10, V, lim)).toBe(1);
  expect(await m.read(host.proof, host.device, id)).toMatchObject({ status: 'settled', result: { ending: 'one-receipt', winner: 0 } });
}

export function ticketClosingContract(name: string, make: () => Promise<Harness>): void {
  contractSuite(`1434 ${name} ticket closing contract`, () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('publishes every normal closing consequence once, and none while the ticket is pending', async () => {
      const f = await make(), m = f.store.matches, a = me(f);
      await withQuestDocs(f, a.proof, a.device, 'p1');
      const b = { proof: await f.other(), device: await f.store.createDevice('closing-b') };
      await withQuestDocs(f, b.proof, b.device, 'p2');
      await ranked(f, 'all-effects', b);
      const snapshot = async () => Promise.all(([[a, 'p1'], [b, 'p2']] as const).map(async ([s, pid]) => {
        return {
          rating: await ratingOf(f, s), entries: await f.store.ledger.entries(s.proof.accountId),
          quests: await f.store.quests.state(s.proof.accountId, pid), progress: await f.store.achievements.progress(s.proof.accountId, pid),
          endings: await f.store.endings.account(s.proof.accountId),
        };
      }));
      const before = await snapshot();
      await m.commit(a.proof, a.device, 'all-effects', input(1, ok('all-effects', 'online')));
      expect(await snapshot()).toEqual(before);
      await normal(f, 'all-effects', b);
      const closed = await snapshot();
      for (const [side, state] of closed.entries()) {
        expect(state.rating).toEqual({ rating: side === 0 ? 1020 : 980, games: 1 });
        expect(state.entries.filter(e => e.source === 'match')).toHaveLength(1);
        expect(state.quests?.settlementSequence).toBe(1);
        expect(state.progress.progress?.counters).toMatchObject({ games: 1, wins: side === 0 ? 1 : 0 });
        expect(state.endings).toMatchObject({ endings: 1, rankedResults: 1 });
      }
      await normal(f, 'all-effects', b);
      await m.status(a.proof, a.device, 'all-effects', 300, V, DEFAULT_ENDINGS);
      expect(await m.settleDue(100_000, 10, V)).toBe(0);
      expect(await snapshot()).toEqual(closed);
    });

    it('AC-1 counts each closing of a two-seat online ticket once per account and per pair; local tickets and the queue void count nothing', async () => {
      const f = await make(), m = f.store.matches, a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2'), c = await account(f, 'third-c');
      expect(await f.store.endings.account(f.proof.accountId)).toBeNull();

      await unranked(f, 'en1', b);
      await normal(f, 'en1', b);
      await ranked(f, 'en2', b);
      await oneReceipt(f, 'en2', b, 300);
      // diverged: seat 1 confirmed tick 90 with one link, seat 0's unfinished log has another there; void after the objection time.
      await ranked(f, 'en3', b);
      expect(await m.checkpoint(b.proof, b.device, 'en3', { tick: 90, digest: lk(5), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(a.proof, a.device, 'en3', input(1, { ok: true, result: null, end: seatEnd(120) } satisfies Outcome, { now: 300, length: 120 }));
      await m.status(a.proof, a.device, 'en3', 300 + 90_000, V, DEFAULT_ENDINGS);
      expect(await m.read(a.proof, a.device, 'en3')).toMatchObject({ status: 'void', reason: 'diverged' });
      // Not counted: the ranked queue's void of a ticket that never started, and a local ticket.
      await ranked(f, 'en4', b);
      expect(await m.voidOpen('en4', 400)).toBe(true);
      await m.issue(f.proof, f.device, ticket('en5', 'bot', 'p1'), limits);
      await m.commit(f.proof, f.device, 'en5', input(1, ok('en5')));
      // Repeats close nothing again.
      await normal(f, 'en1', b);
      expect(await m.settleDue(10_000_000, 10, V)).toBe(0);
      await unranked(f, 'en6', c);
      await normal(f, 'en6', c);

      // en1 is unranked; en2 is a ranked one-receipt win of seat 0 (counted against seat 1, which sent no finished log); en3 a no-blame void.
      const ab = { ...NO_PAIR, endings: 3, oneReceipt: 1, diverged: 1, rankedResults: 1 };
      expect(await f.store.endings.pair(f.proof.accountId, b.proof.accountId)).toEqual({ ...ab, rankedSuspect: [0, 1] });
      expect(await f.store.endings.pair(b.proof.accountId, f.proof.accountId)).toEqual({ ...ab, rankedSuspect: [1, 0] });
      expect(await f.store.endings.pair(f.proof.accountId, c.proof.accountId)).toEqual({ ...NO_PAIR, endings: 1 });
      expect(await f.store.endings.pair(b.proof.accountId, c.proof.accountId)).toBeNull();
      const counts = { ...NO_ENDINGS, endings: 3, oneReceipt: 1, diverged: 1, rankedResults: 1 };
      expect(await f.store.endings.account(f.proof.accountId)).toEqual({ ...counts, endings: 4 });
      expect(await f.store.endings.account(b.proof.accountId)).toEqual({ ...counts, rankedSuspect: 1 });
      expect(await f.store.endings.account(c.proof.accountId)).toEqual({ ...NO_ENDINGS, endings: 1 });
    });

    it('AC-2 a ranked win of an account the configured rule marks suspicious changes no Elo, still books, and is logged; other pairs are rated', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'info').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2'), c = await account(f, 'third-c');
      // Lowered thresholds (config, not code): two suspect results against an account, at least half of the pair's ranked results.
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      // Griefing case (relay 3): b plays two games to the end and never sends its finished log. a wins both one-receipt; each
      // counts against b, the seat without a finished log, and a's gains stay rated.
      for (const [k, id] of ['sp1', 'sp2'].entries()) {
        await ranked(f, id, b);
        await oneReceipt(f, id, b, 300 + 100 * k, lim);
        expect(await ratingOf(f, a), id).toMatchObject({ games: k + 1 });
      }
      expect(await f.store.endings.pair(a.proof.accountId, b.proof.accountId)).toMatchObject({ oneReceipt: 2, rankedResults: 2, rankedSuspect: [0, 2] });
      // Unranked normal games between the same two do not dilute the ranked share.
      for (const id of ['su1', 'su2', 'su3', 'su4']) { await unranked(f, id, b); await normal(f, id, b, lim); }
      // b's own normal win keeps 2 of 3 against b: held for both seats, but the ticket settles; b's gold is held too (#1445),
      // a's is paid: the counters do not blame a (#1480).
      const before = [await ratingOf(f, a), await ratingOf(f, b)];
      await rankedBy(f, 'sp3', b);
      await normal(f, 'sp3', b, lim);
      expect(await f.store.matches.read(f.proof, f.device, 'sp3')).toMatchObject({ status: 'settled', result: { winner: 0 } });
      expect([await ratingOf(f, a), await ratingOf(f, b)]).toEqual(before);
      // #1424: both seats keep a step that says "no change" (the end screen shows it), never the reason.
      for (const seat of [a, b]) expect(await f.store.ratings.change(seat.proof, seat.device, 'sp3'), 'sp3 step').toEqual({ kind: 'unrated' });
      const sp3 = async (s: Seat) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.ticketId === 'sp3').map(e => e.source);
      expect(await sp3(b), 'sp3 b').toEqual(['held']);
      expect(await sp3(a), 'sp3 a').toContain('match');
      expect(await sp3(a), 'sp3 a').not.toContain('held');
      // a's next win against b is rated: a is not suspicious.
      await ranked(f, 'sp4', b);
      await normal(f, 'sp4', b, lim);
      expect(await ratingOf(f, a)).toMatchObject({ games: 3 });
      expect(await f.store.ratings.change(a.proof, a.device, 'sp4')).toMatchObject({ kind: 'rated', games: 3 });
      // Another pair is rated as usual.
      await ranked(f, 'sp5', c);
      await normal(f, 'sp5', c, lim);
      expect(await ratingOf(f, a)).toMatchObject({ games: 4 });
      expect(await ratingOf(f, c)).toMatchObject({ games: 1 });
      const logged = lines.map(l => JSON.parse(l) as { event: string; ticket: string; why: string }).filter(l => l.event === 'rating-unchanged');
      expect(logged).toEqual([
        ...['su1', 'su2', 'su3', 'su4'].map(ticket => ({ event: 'rating-unchanged', ticket, why: 'unranked' })),
        { event: 'rating-unchanged', ticket: 'sp3', why: 'suspect-pair' },
      ]);
      for (const s of [a, b, c]) expect(lines.join('\n')).not.toContain(s.proof.accountId);
    });

    it('AC-2 decision on #1339: a player who quits again and again never holds back the rating gains of the player who stays', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'info').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2');
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      // b leaves three ranked games; a wins each by departure and gains every time.
      for (const [k, id] of ['dq1', 'dq2', 'dq3'].entries()) {
        await ranked(f, id, b);
        await departure(f, id, b, 300 + 1000 * k, lim);
        expect(await ratingOf(f, a), id).toMatchObject({ games: k + 1 });
      }
      expect(await f.store.endings.pair(a.proof.accountId, b.proof.accountId)).toMatchObject({ departure: 3, rankedResults: 3, rankedSuspect: [0, 3] });
      // a's normal win is rated too.
      await ranked(f, 'dq4', b);
      await normal(f, 'dq4', b, lim);
      expect(await ratingOf(f, a)).toMatchObject({ games: 4 });
      const before = await ratingOf(f, b);
      // b's own win against a is held: b is the suspicious one.
      await rankedBy(f, 'dq5', b);
      await normal(f, 'dq5', b, lim);
      expect(await f.store.matches.read(f.proof, f.device, 'dq5')).toMatchObject({ status: 'settled', result: { winner: 0 } });
      expect(await ratingOf(f, b)).toEqual(before);
      expect(await ratingOf(f, a)).toMatchObject({ games: 4 });
      const logged = lines.map(l => JSON.parse(l) as { event: string; ticket: string; why: string }).filter(l => l.event === 'rating-unchanged');
      expect(logged).toEqual([{ event: 'rating-unchanged', ticket: 'dq5', why: 'suspect-pair' }]);
    });

    it('1480 a win of the suspicious account holds its own gold only: the seat the counters do not blame is paid at once; other wins book as before', async () => {
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2'), c = await account(f, 'third-c');
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      for (const [k, id] of ['gh1', 'gh2'].entries()) { await ranked(f, id, b); await oneReceipt(f, id, b, 300 + 100 * k, lim); }
      const of = async (s: Seat, id: string) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.ticketId === id);
      const balanceOf = (s: Seat, profileId: string) => f.store.ledger.balance(s.proof.accountId, profileId);
      // b's ranked win and b's unranked win (b hosts, a joins): b is suspicious, a is not.
      const bBefore = await balanceOf(b, 'p2'), aBefore = (await balanceOf(a, 'p1'))!;
      await rankedBy(f, 'gh3', b);
      await normal(f, 'gh3', b, lim);
      const unrankedBy = 'gh4';
      expect(await f.store.matches.issue(b.proof, b.device, ticket(unrankedBy, 'online', 'p2'), limits)).toMatchObject({ kind: 'ok' });
      expect(await f.store.matches.join(a.proof, a.device, unrankedBy, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p1', declared })).toMatchObject({ kind: 'ok' });
      await normal(f, unrankedBy, b, lim);
      let aPaid = 0;
      for (const id of ['gh3', unrankedBy]) {
        expect(await f.store.matches.read(f.proof, f.device, id), id).toMatchObject({ status: 'settled', result: { winner: 0 } });
        // The flagged seat: one row that says "held" and keeps what it would have been paid (#1445).
        const held = await of(b, id);
        expect(held.map(e => e.source), `${id} b`).toEqual(['held']);
        expect(held[0]).toMatchObject({ ticketId: id, accountId: b.proof.accountId, profileId: 'p2', economyVersion: ECONOMY_VERSION });
        expect(held[0]!.gold, `${id} b held gold`).toBeGreaterThan(0);
        expect(held[0]!.xp, `${id} b held xp`).toBeGreaterThan(0);
        // AC-2: the unblamed seat is never held; it books the normal rows of its loss.
        const paid = await of(a, id);
        expect(paid.map(e => e.source), `${id} a`).toContain('match');
        expect(paid.map(e => e.source), `${id} a`).not.toContain('held');
        aPaid += paid.reduce((n, e) => n + e.gold, 0);
      }
      expect(await balanceOf(b, 'p2')).toEqual(bBefore);
      expect((await balanceOf(a, 'p1'))!.gold).toBe(aBefore.gold + aPaid);
      // a's win against b and a game of another pair book gold as before; nothing is held, and a's balance goes up.
      const aBeforeWin = (await balanceOf(a, 'p1'))!;
      await ranked(f, 'gh5', b);
      await normal(f, 'gh5', b, lim);
      await ranked(f, 'gh6', c);
      await normal(f, 'gh6', c, lim);
      for (const [s, id] of [[a, 'gh5'], [b, 'gh5'], [a, 'gh6'], [c, 'gh6']] as const) {
        expect((await of(s, id)).map(e => e.source), id).toContain('match');
        expect((await of(s, id)).map(e => e.source), id).not.toContain('held');
      }
      expect((await balanceOf(a, 'p1'))!.gold).toBeGreaterThan(aBeforeWin.gold);
    });

    it('1480 both seats suspicious: a win holds both; a held row never turns into a payout on a later settlement', async () => {
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2');
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      // Two one-receipt wins of a count against b, then two one-receipt wins of b (b hosts, a is silent) count against a.
      for (const [k, id] of ['hb1', 'hb2'].entries()) { await ranked(f, id, b); await oneReceipt(f, id, b, 300 + 100 * k, lim); }
      const of = async (s: Seat, id: string) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.ticketId === id).map(e => e.source);
      // hb3: 1 of 3 against a, 2 of 3 against b: only the winner b is held.
      await rankedBy(f, 'hb3', b);
      await oneReceipt(f, 'hb3', a, 500, lim, b);
      expect(await of(b, 'hb3'), 'hb3 b').toEqual(['held']);
      expect(await of(a, 'hb3'), 'hb3 a').not.toContain('held');
      // hb4: 2 of 4 against each: both seats are suspicious, both are held.
      await rankedBy(f, 'hb4', b);
      await oneReceipt(f, 'hb4', a, 600, lim, b);
      expect(await f.store.endings.pair(a.proof.accountId, b.proof.accountId)).toMatchObject({ rankedResults: 4, rankedSuspect: [2, 2] });
      for (const s of [a, b]) expect(await of(s, 'hb4'), 'hb4').toEqual(['held']);
      // A later settlement of b that is not held (a win against a third account) pays only its own rows; the held rows stay as
      // they are and are never paid (decision on #1480: no release).
      const heldRows = async (s: Seat) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.source === 'held');
      const heldBefore = [await heldRows(a), await heldRows(b)];
      const c = await account(f, 'third-c');
      const bBefore = (await f.store.ledger.balance(b.proof.accountId, 'p2'))!;
      const later = 'hb5';
      expect(await f.store.matches.issue(b.proof, b.device, ticket(later, 'online', 'p2'), limits)).toMatchObject({ kind: 'ok' });
      expect(await f.store.matches.join(c.proof, c.device, later, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared })).toMatchObject({ kind: 'ok' });
      await normal(f, later, c, lim, b);
      const paid = (await f.store.ledger.entries(b.proof.accountId)).filter(e => e.ticketId === later || (e.profileId === 'p2' && e.source === 'first-win'));
      expect(paid.filter(e => e.source === 'first-win')).toMatchObject([{ ticketId: 'first-win', gold: 100 }]);
      expect(paid.map(e => e.source)).toContain('match');
      expect((await f.store.ledger.balance(b.proof.accountId, 'p2'))!.gold).toBe(bBefore.gold + paid.reduce((n, e) => n + e.gold, 0));
      expect([await heldRows(a), await heldRows(b)]).toEqual(heldBefore);
    });

    it('1479 1480 1408 a held seat gets no quest progress and nothing to claim; the unblamed seat of a held ticket and seats of tickets that are not held are credited as before', async () => {
      // The client's reducers on the seat's matches: two one-receipt wins of the harness account, then the held win of the guest.
      const result: VerifiedResult = { ticketId: 'qh', mode: 'online', version: V, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123 };
      const match = (side: 0 | 1, settledAt: number): ClientMatch => ({ issuedAt: 100, settledAt, mode: 'online', level: 1, declared, result, side });
      const earlier = (side: 0 | 1) => [match(side, 300 + DEFAULT_ENDINGS.objectionMs), match(side, 400 + DEFAULT_ENDINGS.objectionMs)];
      const wouldPay = (id: string, before: 0 | 1, held: 0 | 1) => questClient.settleAll(id, [...earlier(before), match(held, 200)]).gold - questClient.settleAll(id, earlier(before)).gold;
      // Profiles whose quests the held ticket would complete, by the client's own draw, so a credit would show as gold.
      const paying = (prefix: string, before: 0 | 1, held: 0 | 1) => Array.from({ length: 400 }, (_, n) => `${prefix}${n}`).find(id => wouldPay(id, before, held) > 0)!;
      const pa = paying('ha', 0, 1), pb = paying('hb', 1, 0);
      expect([pa, pb], 'profiles the held ticket would pay').not.toContain(undefined);
      const f = await make(), a = me(f);
      await withQuestDocs(f, f.proof, f.device, pa);
      const b = { proof: await f.other(), device: await f.store.createDevice('guest-b') };
      await withQuestDocs(f, b.proof, b.device, pb);
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      const seats = [[a, pa], [b, pb]] as const;
      // Since #1408 a settlement books no quest gold: what a seat earned is the gold of its finished quests, waiting for a claim.
      const quests = async () => Promise.all(seats.map(async ([s, pid]) => {
        const state = await f.store.quests.state(s.proof.accountId, pid);
        expect((await f.store.ledger.entries(s.proof.accountId)).filter(e => e.source === 'quest'), 'no quest gold at settlement').toEqual([]);
        return { state, paid: finishedOf(state).reduce((n, q) => n + q.gold, 0) };
      }));
      // AC-2: two ranked one-receipt wins of a; neither is held, both seats are credited.
      for (const [k, id] of ['qh1', 'qh2'].entries()) { await ranked(f, id, b, pa, pb); await oneReceipt(f, id, b, 300 + 100 * k, lim); }
      const credited = await quests();
      for (const q of credited) expect(q.state?.settlementSequence).toBe(2);
      // AC-1: b's win holds b's match gold (#1445); b's quests stay as they are and pay nothing more. The counters do not blame
      // a, so a is paid and credited as usual (#1480): its quest state moves and the quest the ticket completes pays.
      await rankedBy(f, 'qh3', b, pa, pb);
      await normal(f, 'qh3', b, lim);
      const qh3 = async (s: Seat) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.ticketId === 'qh3').map(e => e.source);
      expect(await qh3(b), 'qh3 b').toEqual(['held']);
      expect(await qh3(a), 'qh3 a').toContain('match');
      // #1408: the quests the held win would finish for b, by the client's own reducers, stay unfinished on the server, so b's
      // claim of exactly those is refused. Without the held rule the server finishes them and the claim pays.
      const finishedIds = (ms: ClientMatch[]) => questClient.settleAll(pb, ms).finished;
      const before = finishedIds(earlier(1)), heldWould = finishedIds([...earlier(1), match(0, 200)]).filter(id => !before.includes(id));
      expect(heldWould.length, 'quests the held win would finish for b').toBeGreaterThan(0);
      for (const [n, id] of heldWould.entries()) {
        expect(await f.store.quests.claim(b.proof, b.device, { profileId: pb, questId: id, requestId: `hb${n}`, at: 600 + DEFAULT_ENDINGS.objectionMs }), id).toEqual({ kind: 'unfinished' });
      }
      const [aq, bq] = await quests();
      expect(bq, 'blamed seat b').toEqual(credited[1]);
      expect(aq!.state?.settlementSequence, 'unblamed seat a').toBe(3);
      expect(aq!.paid, 'unblamed seat a quest gold').toBeGreaterThan(credited[0]!.paid);
      // AC-2: a's next win against b is not held, and both seats are credited again.
      await ranked(f, 'qh4', b, pa, pb);
      await normal(f, 'qh4', b, lim);
      expect((await quests()).map(q => q.state?.settlementSequence)).toEqual([4, 3]);
    });

    it('1496 a held seat gains no achievement progress from the match; the unblamed seat of the same ticket counts as before; a second settle changes nothing', async () => {
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2');
      const lim: EndingLimits = { ...DEFAULT_ENDINGS, suspectMin: 2, suspectShare: 0.5 };
      const progress = async () => Promise.all([f.store.achievements.progress(a.proof.accountId, 'p1'), f.store.achievements.progress(b.proof.accountId, 'p2')]);
      // Two one-receipt wins of a count against b; neither is held, both seats count them.
      for (const [k, id] of ['ap1', 'ap2'].entries()) { await ranked(f, id, b); await oneReceipt(f, id, b, 300 + 100 * k, lim); }
      const [a0, b0] = await progress();
      expect(a0.progress?.counters).toMatchObject({ games: 2, wins: 2 });
      expect(b0.progress?.counters).toMatchObject({ games: 2, wins: 0 });
      // AC-1: b's win holds b's gold (#1445) and b's progress; a is not blamed (#1480) and counts its loss as today.
      await rankedBy(f, 'ap3', b);
      await normal(f, 'ap3', b, lim);
      const held = async (s: Seat) => (await f.store.ledger.entries(s.proof.accountId)).filter(e => e.ticketId === 'ap3').map(e => e.source);
      expect(await held(b), 'ap3 b').toEqual(['held']);
      expect(await held(a), 'ap3 a').not.toContain('held');
      const [a1, b1] = await progress();
      expect(b1, 'held seat b').toEqual(b0);
      expect(a1.progress?.counters, 'unblamed seat a').toMatchObject({ games: 3, wins: 2 });
      expect(a1.progress?.through, 'unblamed seat a').toMatchObject({ id: 'ap3' });
      // AC-3: the same ticket settled again changes no counter.
      await normal(f, 'ap3', b, lim);
      expect(await progress()).toEqual([a1, b1]);
    });

    it('AC-2 with the default rule the same two one-receipt wins are rated', async () => {
      const f = await make(), a = me(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2');
      for (const [k, id] of ['dp1', 'dp2'].entries()) { await ranked(f, id, b); await oneReceipt(f, id, b, 300 + 100 * k); }
      expect(await ratingOf(f, a)).toMatchObject({ games: 2 });
    });

    it('deletes an account\'s counts and its pairs; the other account keeps its own row', async () => {
      const f = await make();
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-b', 'p2');
      await unranked(f, 'dx1', b);
      await normal(f, 'dx1', b);
      await f.store.endings.deleteAllForAccount(f.proof.accountId);
      expect(await f.store.endings.account(f.proof.accountId)).toBeNull();
      expect(await f.store.endings.pair(f.proof.accountId, b.proof.accountId)).toBeNull();
      expect(await f.store.endings.account(b.proof.accountId)).toEqual({ ...NO_ENDINGS, endings: 1 });
    });
  });
}

import { expect, it } from 'vitest';
import type { MatchCustomRules, MatchTicketMode, VerifiedResult } from '@wobble/shared';
import { ECONOMY_VERSION, tournamentAward } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { V, declared, input, limits, opponent, ticket } from './ledger-contract';
import { withDocs } from './achievement-claims-contract';
import { START_MARK_MARGIN_MS, type Outcome } from '../src/match-store';
import type { LedgerEntry } from '../src/ledger';

// Local tickets with a profile on side 1 (#1346 slice 3) and the tournament podium (AC-7): the ledger books each named side of
// a local two-player or tournament ticket, and the podium of a won bracket once. Runs on memory (tournament.test.ts) and
// PostgreSQL (tournament.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;

/** The finished log of a local ticket, won by `winner`. */
const outcome = (id: string, mode: MatchTicketMode, winner: 0 | 1): Outcome => {
  const result: VerifiedResult = {
    ticketId: id, mode, version: V, winner, score: winner === 0 ? [15, 3] : [3, 15], sets: winner === 0 ? [1, 0] : [0, 1],
    setScores: [winner === 0 ? [15, 3] : [3, 15]], smashes: [1, 2], ticks: 100, playSeconds: 2, checksum: 123,
  };
  return { ok: true, result, end: null };
};

/** Issues a local ticket with `profiles` on its two sides (null: a guest) and, when `winner` is given, settles it. `over` sets the ticket's bracket, issue time and Custom rule fields. */
export async function localMatch(f: Harness, id: string, mode: MatchTicketMode, profiles: [string | null, string | null], winner?: 0 | 1, over: { bracketId?: string; issuedAt?: number; custom?: Partial<MatchCustomRules> } = {}): Promise<void> {
  const m = f.store.matches, base = ticket(id, mode, profiles[0]);
  const issued = await m.issue(f.proof, f.device, { ...base, rules: { ...base.rules, custom: { ...base.rules.custom, ...over.custom } }, ...(over.issuedAt === undefined ? {} : { issuedAt: over.issuedAt }), ...(over.bracketId === undefined ? {} : { bracketId: over.bracketId }), localSeat: profiles[1] === null ? null : { profileId: profiles[1], declared } }, limits);
  expect(issued).toMatchObject({ kind: 'ok' });
  if (winner !== undefined) expect(await m.commit(f.proof, f.device, id, input(1, outcome(id, mode, winner)))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
}

const ofTicket = (entries: LedgerEntry[], id: string) => entries.filter(e => e.ticketId === id);
const sum = (entries: LedgerEntry[], k: 'gold' | 'xp') => entries.reduce((n, e) => n + e[k], 0);

export function localSidesContract(name: string, make: () => Promise<Harness>): void {
  contractSuite(`1346 ${name} local tickets with a profile on side 1`, () => {
    it('books side 1 of a two-player ticket with a guest on side 0 to the account profile, and side 0 nothing', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      await localMatch(f, 'g1', '2p', [null, 'p1'], 1);
      const mine = ofTicket(await l.entries(me), 'g1');
      expect(mine.length).toBeGreaterThan(0);
      expect(new Set(mine.map(e => e.profileId))).toEqual(new Set(['p1']));
      // Side 1 won: the winner's award, not the loser's.
      expect(sum(mine, 'gold')).toBeGreaterThan(0);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: sum(mine, 'gold'), xp: sum(mine, 'xp') });
      expect((await f.store.matches.read(f.proof, f.device, 'g1'))).toMatchObject({ accountId: me, profileId: null, opponentAccountId: me, opponentProfileId: 'p1', status: 'settled' });
    });

    it('books two profiles of one account each its own side: the winner and the loser differ', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f, { ids: ['p1', 'p2'] });
      await localMatch(f, 'two1', '2p', ['p1', 'p2'], 1);
      const first = ofTicket(await l.entries(me), 'two1').filter(e => e.profileId === 'p1'), second = ofTicket(await l.entries(me), 'two1').filter(e => e.profileId === 'p2');
      expect(first.length).toBeGreaterThan(0);
      expect(second.length).toBeGreaterThan(0);
      expect(sum(second, 'gold')).toBeGreaterThan(sum(first, 'gold'));
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: sum(first, 'gold') });
      expect(await l.balance(me, 'p2')).toMatchObject({ gold: sum(second, 'gold') });
    });

    it('books a tournament ticket with the signed-in profile on side 1, and a bot ticket still only its profile', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      await localMatch(f, 'tm1', 'tournament', [null, 'p1'], 1);
      expect(ofTicket(await l.entries(me), 'tm1').every(e => e.profileId === 'p1')).toBe(true);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: sum(ofTicket(await l.entries(me), 'tm1'), 'gold') });
      await localMatch(f, 'bt1', 'bot', ['p1', null], 0);
      expect(ofTicket(await l.entries(me), 'bt1').length).toBeGreaterThan(0);
      expect(await f.store.matches.read(f.proof, f.device, 'bt1')).toMatchObject({ opponentAccountId: null, opponentProfileId: null });
    });

    it('refuses a ticket naming a profile the account does not hold, on either side, and stores nothing', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f);
      const issue = (id: string, profileId: string | null, seat: string | null) =>
        m.issue(f.proof, f.device, { ...ticket(id, '2p', profileId), localSeat: seat === null ? null : { profileId: seat, declared } }, limits);
      expect(await issue('x1', 'p1', 'ghost')).toEqual({ kind: 'unknown-profile' });
      expect(await issue('x2', 'ghost', 'p1')).toEqual({ kind: 'unknown-profile' });
      expect(await m.read(f.proof, f.device, 'x1')).toBeNull();
      expect(await m.read(f.proof, f.device, 'x2')).toBeNull();
    });
  });
}

/** What a podium test reads of the store's own rows (PostgreSQL only; memory has none to show): each bracket with what paid it. */
export type BracketRows = () => Promise<{ id: string; paid_profile_id: string | null; final_ticket_id: string | null }[]>;

const podium = (entries: LedgerEntry[]) => entries.filter(e => e.source === 'tournament');
type Claim = { ticketId: string; winnerSide: 0 | 1 };

/** `make(startMarkSince)`: a fresh store whose start mark (#2706) came at that time; by default long before every ticket of the test. */
export function tournamentContract(name: string, make: (startMarkSince?: number) => Promise<Harness>, rows?: BracketRows): void {
  const AT = 5_000;
  contractSuite(`1346 ${name} tournament podium registration`, () => {
    /** Opens a bracket of the harness' account. */
    const open = async (f: Harness, id: string, format: 'single' | 'double' = 'single', players = 4): Promise<string> => {
      const res = await f.store.tournaments.openBracket(f.proof, f.device, { id, format, players, at: 1_000 });
      expect(res).toMatchObject({ kind: 'ok', bracket: { id, format, players, paid: null } });
      return id;
    };
    /**
     * The path of `profile` through `bracket`: one settled tournament ticket per entry of `path` (true: the profile won that match),
     * issued in this order at distinct times, the profile on side 0 and then on side 1 in turn.
     */
    const path = async (f: Harness, bracket: string, prefix: string, wins: readonly boolean[], profile = 'p1', custom: readonly (Partial<MatchCustomRules> | undefined)[] = []): Promise<Claim[]> => {
      const claims: Claim[] = [];
      for (const [i, won] of wins.entries()) {
        const side = (i % 2) as 0 | 1, id = `${prefix}${i + 1}`;
        await localMatch(f, id, 'tournament', side === 0 ? [profile, null] : [null, profile], (won ? side : 1 - side) as 0 | 1, { bracketId: bracket, issuedAt: 100 + i * 10, custom: custom[i] });
        claims.push({ ticketId: id, winnerSide: (won ? side : 1 - side) as 0 | 1 });
      }
      return claims;
    };
    const register = (f: Harness, bracketId: string, matches: Claim[], profileId = 'p1') => f.store.tournaments.register(f.proof, f.device, { profileId, bracketId, matches, at: AT });

    it('books the podium of a complete winner path once: one tournament entry of 60 gold, the balance raised, a repeat answers already and books nothing', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-a'), matches = await path(f, b, 'a', [true, true]);
      const before = (await l.balance(me, 'p1'))!;
      expect(await register(f, b, matches)).toEqual({ kind: 'booked' });
      const entries = podium(await l.entries(me));
      expect(entries).toEqual([expect.objectContaining({ ticketId: 'tournament:br-a', profileId: 'p1', source: 'tournament', gold: tournamentAward(1).gold, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: AT })]);
      expect(entries[0]!.gold).toBe(60);
      const after = (await l.balance(me, 'p1'))!;
      expect([after.gold - before.gold, after.goldEarned - before.goldEarned, after.xp - before.xp]).toEqual([60, 60, 0]);
      if (rows) expect(await rows()).toEqual([{ id: 'br-a', paid_profile_id: 'p1', final_ticket_id: 'a2' }]);

      expect(await register(f, b, matches)).toEqual({ kind: 'already' });
      expect(podium(await l.entries(me))).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toEqual(after);
    });

    it('refuses a single won ticket of a four-player bracket and a path split over two registrations, books nothing, and still pays the whole path', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-s'), [first, final] = await path(f, b, 's', [true, true]) as [Claim, Claim];
      expect(await register(f, b, [final])).toEqual({ kind: 'refused' });
      expect(await register(f, b, [first])).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect(await rows()).toEqual([{ id: 'br-s', paid_profile_id: null, final_ticket_id: null }]);
      expect(await register(f, b, [first, final])).toEqual({ kind: 'booked' });
      expect(podium(await l.entries(me))).toHaveLength(1);
    });

    it('refuses a path in the wrong order, a path with a loss in a single bracket and a path of the wrong length', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-o'), [first, final] = await path(f, b, 'o', [true, true]) as [Claim, Claim];
      expect(await register(f, b, [final, first])).toEqual({ kind: 'refused' });
      const lossy = await open(f, 'br-l'), lost = await path(f, lossy, 'l', [false, true]);
      expect(await register(f, lossy, lost)).toEqual({ kind: 'refused' });
      const long = await open(f, 'br-n'), three = await path(f, long, 'n', [true, true, true]);
      expect(await register(f, long, three)).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
      expect(await register(f, b, [first, final])).toEqual({ kind: 'booked' });
    });

    it('pays no podium for a path of one won match (a three-player bracket with a bye), and in full from two won matches', async () => {
      // Maintainer decision on #1497: a winner's path of one won match pays no podium gold; two or more pay in full. A bye is no match.
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const bye = await open(f, 'br-3a', 'single', 3), three = await open(f, 'br-3b', 'single', 3), four = await open(f, 'br-4');
      expect(await register(f, bye, await path(f, bye, 'x', [true]))).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect((await rows()).filter(r => r.paid_profile_id !== null)).toEqual([]);
      // A double bracket of three: a loss and one won match is a winner path, but still only one won match.
      const dbl = await open(f, 'br-3d', 'double', 3);
      expect(await register(f, dbl, await path(f, dbl, 'z', [false, true]))).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(me))).toEqual([]);
      expect(await register(f, three, await path(f, three, 'y', [true, true]))).toEqual({ kind: 'booked' });
      expect(await register(f, four, await path(f, four, 'w', [true, true]))).toEqual({ kind: 'booked' });
      expect(podium(await l.entries(me)).map(e => e.gold)).toEqual([tournamentAward(1).gold, tournamentAward(1).gold]);
    });

    it('#1667 D1: a Custom path pays the podium from 15 points; a path holding a ticket below 15 is refused, mixed or not, and books nothing', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const c = (points: number, sets = 1) => ({ on: true, points, sets });
      const short = await open(f, 'br-c10'), mixed = await open(f, 'br-cmix'), mixedLast = await open(f, 'br-cmix2');
      expect(await register(f, short, await path(f, short, 'c', [true, true], 'p1', [c(10), c(10)])), 'expected refused for a path with a 10-point ticket').toEqual({ kind: 'refused' });
      expect(await register(f, mixed, await path(f, mixed, 'm', [true, true], 'p1', [c(15), c(10)]))).toEqual({ kind: 'refused' });
      expect(await register(f, mixedLast, await path(f, mixedLast, 'k', [true, true], 'p1', [c(10), c(15)]))).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect((await rows()).filter(r => r.paid_profile_id !== null)).toEqual([]);
      // Custom off with a short points target is Standard (the target comes from turbo), so it pays; so do 15 points and 21 with one set.
      const standard = await open(f, 'br-std'), fifteen = await open(f, 'br-c15'), long = await open(f, 'br-c21');
      expect(await register(f, standard, await path(f, standard, 's', [true, true], 'p1', [{ on: false, points: 10 }, { on: false, points: 10 }]))).toEqual({ kind: 'booked' });
      expect(await register(f, fifteen, await path(f, fifteen, 'f', [true, true], 'p1', [c(15), c(15)]))).toEqual({ kind: 'booked' });
      expect(await register(f, long, await path(f, long, 'g', [true, true], 'p1', [c(21, 1), c(21, 1)]))).toEqual({ kind: 'booked' });
      expect(podium(await l.entries(me)).map(e => e.gold)).toEqual([60, 60, 60]);
    });

    it('double elimination: a path with one loss is a winner path, two losses are not, and the last match must be won', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f);
      const ok = await open(f, 'br-d1', 'double'), twice = await open(f, 'br-d2', 'double'), lastLost = await open(f, 'br-d3', 'double');
      expect(await register(f, twice, await path(f, twice, 'd2', [true, false, false, true]))).toEqual({ kind: 'refused' });
      expect(await register(f, lastLost, await path(f, lastLost, 'd3', [true, true, false]))).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
      expect(await register(f, ok, await path(f, ok, 'd1', [true, false, true, true]))).toEqual({ kind: 'booked' });
      expect(podium(await l.entries(f.proof.accountId))).toHaveLength(1);
    });

    it('answers unsettled for a ticket still open, books nothing, and books once it settled', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-u');
      await localMatch(f, 'o1', 'tournament', ['p1', null], 0, { bracketId: b, issuedAt: 100 });
      await localMatch(f, 'o2', 'tournament', ['p1', null], undefined, { bracketId: b, issuedAt: 110 });
      const matches: Claim[] = [{ ticketId: 'o1', winnerSide: 0 }, { ticketId: 'o2', winnerSide: 0 }];
      expect(await register(f, b, matches)).toEqual({ kind: 'unsettled' });
      expect(podium(await l.entries(me))).toEqual([]);
      expect(await f.store.matches.commit(f.proof, f.device, 'o2', input(2, outcome('o2', 'tournament', 0)))).toMatchObject({ kind: 'verdict' });
      expect(await register(f, b, matches)).toEqual({ kind: 'booked' });
    });

    it('answers unknown-profile for a profile the account does not hold', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-g');
      expect(await register(f, b, await path(f, b, 'u', [true, true]), 'ghost')).toEqual({ kind: 'unknown-profile' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
    });

    it('refuses a missing or foreign bracket, a foreign ticket, a missing one, a bot ticket, another profile, a wrong winnerSide, a lost final and a rejected ticket: nothing is booked', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, m = f.store.matches;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const b = await open(f, 'br-r'), good = await path(f, b, 'r', [true, true]);
      const other = await opponent(f, 'guest-t', 'p9');
      await f.store.tournaments.openBracket(other.proof, other.device, { id: 'br-theirs', format: 'single', players: 4, at: 1_000 });
      await m.issue(other.proof, other.device, { ...ticket('theirs', 'tournament', 'p9'), bracketId: 'br-theirs', issuedAt: 105 }, limits);
      await m.commit(other.proof, other.device, 'theirs', input(1, outcome('theirs', 'tournament', 0)));
      await localMatch(f, 'bot1', 'bot', ['p1', null], 0, { issuedAt: 101 });
      await localMatch(f, 'p2m', 'tournament', ['p2', null], 0, { bracketId: b, issuedAt: 102 });
      // The lost and the rejected ticket sit in brackets of their own (three players: one match is a whole path), so they are not
      // unlisted tickets of the honest bracket `b`.
      const bLost = await open(f, 'br-lost', 'single', 3), bBad = await open(f, 'br-bad', 'single', 3);
      await localMatch(f, 'lost', 'tournament', ['p1', null], 1, { bracketId: bLost, issuedAt: 103 });
      await m.issue(f.proof, f.device, { ...ticket('bad', 'tournament', 'p1'), bracketId: bBad, issuedAt: 104 }, limits);
      await m.commit(f.proof, f.device, 'bad', input(3, { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } }));
      const win = (ticketId: string, winnerSide: 0 | 1 = 0): Claim => ({ ticketId, winnerSide });
      const refuse = async (matches: Claim[], profileId = 'p1', bracket = b) => expect(await register(f, bracket, matches, profileId)).toEqual({ kind: 'refused' });
      await refuse(good, 'p1', 'nothing');
      await refuse(good, 'p1', 'br-theirs');
      await refuse([good[0]!, win('theirs')]);
      await refuse([good[0]!, win('nothing')]);
      await refuse([good[0]!, win('bot1')]);
      await refuse([good[0]!, win('p2m')]);
      await refuse(good, 'p2');
      await refuse([good[0]!, { ticketId: 'r2', winnerSide: 0 }]);
      await refuse([win('r1', 1), good[1]!]);
      await refuse([win('lost', 1)], 'p1', bLost);
      await refuse([win('bad')], 'p1', bBad);
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect((await rows()).filter(r => r.paid_profile_id !== null)).toEqual([]);
      // None of those refusals burned the honest bracket.
      expect(await register(f, b, good)).toEqual({ kind: 'booked' });
    });

    it('refuses a path that leaves out a ticket of the profile in the bracket: a hidden loss, or a started match never sent', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // p1 loses its first match, takes a new ticket in the same bracket and wins two: the claim without the loss looks complete.
      const b = await open(f, 'br-h');
      await localMatch(f, 'h0', 'tournament', ['p1', 'p2'], 1, { bracketId: b, issuedAt: 90 });
      const claim = await path(f, b, 'h', [true, true]);
      expect(await register(f, b, claim)).toEqual({ kind: 'refused' });
      // A started ticket of the profile that was never played to the end (open, or expired unsent) is left out the same way.
      const c = await open(f, 'br-o');
      await localMatch(f, 'o0', 'tournament', [null, 'p1'], undefined, { bracketId: c, issuedAt: 90 });
      expect(await f.store.matches.markStarted(f.proof, f.device, 'o0', 95, V)).toMatchObject({ kind: 'ok' });
      expect(await register(f, c, await path(f, c, 'g', [true, true]))).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
      // A ticket of another profile in the bracket (a match the champion did not play) does not count against it.
      const d = await open(f, 'br-x');
      await localMatch(f, 'x0', 'tournament', ['p2', null], 0, { bracketId: d, issuedAt: 90 });
      expect(await register(f, d, await path(f, d, 'y', [true, true]))).toEqual({ kind: 'booked' });
    });

    it('books a won bracket that leaves out an open ticket never marked started (#2779): a primed ticket lost to a reload; a rejected one still refuses', async () => {
      const f = await make(), m = f.store.matches, l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-lost-spare');
      await localMatch(f, 'q0', 'tournament', ['p1', null], undefined, { bracketId: b, issuedAt: 90 });
      const claim = await path(f, b, 'q', [true, true]);
      expect(await m.read(f.proof, f.device, 'q0')).toMatchObject({ status: 'open', startedAt: null });
      expect(await register(f, b, claim)).toEqual({ kind: 'booked' });
      expect(podium(await l.entries(f.proof.accountId))).toHaveLength(1);
      const c = await open(f, 'br-rejected');
      await localMatch(f, 'k0', 'tournament', ['p1', null], undefined, { bracketId: c, issuedAt: 90 });
      await m.commit(f.proof, f.device, 'k0', input(3, { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } }));
      expect(await register(f, c, await path(f, c, 'k', [true, true]))).toEqual({ kind: 'refused' });
    });

    it('refuses a path that leaves out an open unmarked ticket issued within the margin after the start mark came (#2779), and books past one issued after it', async () => {
      const f = await make(95 - START_MARK_MARGIN_MS);
      await withDocs(f);
      const b = await open(f, 'br-before'), c = await open(f, 'br-since');
      await localMatch(f, 'e0', 'tournament', ['p1', null], undefined, { bracketId: b, issuedAt: 94 });
      expect(await register(f, b, await path(f, b, 'e', [true, true]))).toEqual({ kind: 'refused' });
      await localMatch(f, 'i0', 'tournament', ['p1', null], undefined, { bracketId: c, issuedAt: 95 });
      expect(await register(f, c, await path(f, c, 'i', [true, true]))).toEqual({ kind: 'booked' });
    });

    it('books a won bracket whose first ticket was released unplayed (#2706): a spare the client dropped is no hidden loss', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f, { ids: ['p1', 'p2'] });
      // The bracket view primed u0; the start found it too old, released it and played on new tickets.
      const b = await open(f, 'br-u');
      await localMatch(f, 'u0', 'tournament', ['p1', 'p2'], undefined, { bracketId: b, issuedAt: 90 });
      expect(await m.release(f.proof, f.device, 'u0', AT)).toEqual({ kind: 'released' });
      expect(await m.read(f.proof, f.device, 'u0')).toMatchObject({ status: 'void', reason: 'released', closedAt: AT, startedAt: null });
      expect(await register(f, b, await path(f, b, 'u', [true, true]))).toEqual({ kind: 'booked' });
      expect(podium(await f.store.ledger.entries(f.proof.accountId))).toHaveLength(1);
      // A released ticket is no match of the path: listing it is refused.
      const c = await open(f, 'br-ul');
      await localMatch(f, 'ul0', 'tournament', ['p1', null], undefined, { bracketId: c, issuedAt: 90 });
      expect(await m.release(f.proof, f.device, 'ul0', AT)).toEqual({ kind: 'released' });
      expect(await register(f, c, [{ ticketId: 'ul0', winnerSide: 0 }, ...await path(f, c, 'v', [true, true])])).toEqual({ kind: 'refused' });
    });

    it('refuses to release a ticket whose match was started (#2706): the left-out started match still refuses the path', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const b = await open(f, 'br-s');
      await localMatch(f, 's0', 'tournament', ['p1', 'p2'], undefined, { bracketId: b, issuedAt: 90 });
      expect(await m.markStarted(f.proof, f.device, 's0', AT - 10, V)).toEqual({ kind: 'ok', seed: 5 });
      expect(await m.markStarted(f.proof, f.device, 's0', AT - 5, V)).toEqual({ kind: 'ok', seed: 5 });
      expect(await m.release(f.proof, f.device, 's0', AT)).toEqual({ kind: 'started' });
      expect(await m.read(f.proof, f.device, 's0')).toMatchObject({ status: 'open', startedAt: AT - 10 });
      expect(await register(f, b, await path(f, b, 's', [true, true]))).toEqual({ kind: 'refused' });
      // A settled ticket and another account's ticket cannot be released either; a repeat release changes nothing.
      expect(await m.release(f.proof, f.device, 's1', AT)).toEqual({ kind: 'closed' });
      const other = await opponent(f, 'guest-s', 'p9');
      expect(await m.release(other.proof, other.device, 's1', AT)).toEqual({ kind: 'not-found' });
      await localMatch(f, 'r0', 'tournament', ['p1', null], undefined, { issuedAt: 95 });
      expect(await m.release(f.proof, f.device, 'r0', AT)).toEqual({ kind: 'released' });
      expect(await m.release(f.proof, f.device, 'r0', AT + 1)).toEqual({ kind: 'released' });
      expect(await m.markStarted(f.proof, f.device, 'r0', AT + 2, V)).toEqual({ kind: 'closed' });
      expect(await m.read(f.proof, f.device, 'r0')).toMatchObject({ status: 'void', reason: 'released', closedAt: AT, startedAt: null });
    });

    it('refuses a bracket whose win came on an unmarked ticket (#2706): its log is too fast, and the path fails listed or left out', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const tooFast = { kind: 'verdict', verdict: { status: 'rejected', reason: 'too-fast' } };
      for (const [bracket, prefix, listed] of [['br-n', 'n', true], ['br-nl', 'nl', false]] as const) {
        const b = await open(f, bracket), id = `${prefix}0`;
        await localMatch(f, id, 'tournament', ['p1', 'p2'], undefined, { bracketId: b, issuedAt: 90 });
        expect(await m.commit(f.proof, f.device, id, input(1, null, { digest: null, now: AT, arrivedAt: AT, length: 500 })), id).toEqual(tooFast);
        expect(await m.release(f.proof, f.device, id, AT), id).toEqual({ kind: 'closed' });
        const rest = await path(f, b, `${prefix}x`, [true, true]);
        expect(await register(f, b, listed ? [{ ticketId: id, winnerSide: 0 }, ...rest] : rest), id).toEqual({ kind: 'refused' });
      }
    });

    it('refuses a ticket of another bracket of the account mixed in, and a tournament ticket without a bracket', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f);
      const one = await open(f, 'br-m1'), two = await open(f, 'br-m2');
      const first = await path(f, one, 'm', [true]), second = await path(f, two, 'k', [true]);
      await localMatch(f, 'plain', 'tournament', ['p1', null], 0, { issuedAt: 120 });
      expect(await register(f, one, [first[0]!, { ...second[0]! }])).toEqual({ kind: 'refused' });
      expect(await register(f, one, [first[0]!, { ticketId: 'plain', winnerSide: 0 }])).toEqual({ kind: 'refused' });
      expect(await register(f, one, [{ ticketId: 'plain', winnerSide: 0 }])).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
    });

    it('refuses a ticket at issue for a bracket of another account, a missing one, a paid one or a non-tournament mode, and stores nothing', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f);
      const other = await opponent(f, 'guest-i', 'p9');
      await f.store.tournaments.openBracket(other.proof, other.device, { id: 'br-foreign', format: 'single', players: 4, at: 1_000 });
      const issue = (id: string, bracketId: string | undefined, mode: MatchTicketMode = 'tournament') =>
        m.issue(f.proof, f.device, { ...ticket(id, mode, 'p1'), ...(bracketId === undefined ? {} : { bracketId }) }, limits);
      expect(await issue('x1', 'br-foreign')).toEqual({ kind: 'unknown-bracket' });
      expect(await issue('x2', 'nothing')).toEqual({ kind: 'unknown-bracket' });
      const mine = await open(f, 'br-mine');
      expect(await issue('x3', mine, 'bot')).toEqual({ kind: 'unknown-bracket' });
      expect(await register(f, mine, await path(f, mine, 'q', [true, true]))).toEqual({ kind: 'booked' });
      expect(await issue('x4', mine)).toEqual({ kind: 'unknown-bracket' });
      for (const id of ['x1', 'x2', 'x3', 'x4']) expect(await m.read(f.proof, f.device, id)).toBeNull();
    });

    it('checks the bracket before the open-ticket cap: an account at its cap still reads unknown-bracket for a bad bracket', async () => {
      const f = await make(), m = f.store.matches;
      await withDocs(f);
      for (let i = 0; i < limits; i++) expect(await m.issue(f.proof, f.device, { ...ticket(`cap${i}`, 'bot', 'p1'), issuedAt: 100 + i }, limits)).toMatchObject({ kind: 'ok' });
      expect(await m.issue(f.proof, f.device, { ...ticket('over', 'tournament', 'p1'), bracketId: 'nothing', issuedAt: 200 }, limits)).toEqual({ kind: 'unknown-bracket' });
      const b = await open(f, 'br-cap');
      expect(await m.issue(f.proof, f.device, { ...ticket('over2', 'tournament', 'p1'), bracketId: b, issuedAt: 201 }, limits)).toEqual({ kind: 'too-many' });
    });

    it('answers a paid bracket only with already for the same profile and final, and refuses another profile, another final or a longer claim', async () => {
      const f = await make(), l = f.store.ledger;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const b = await open(f, 'br-p'), good = await path(f, b, 'p', [true, true]);
      expect(await register(f, b, good)).toEqual({ kind: 'booked' });
      expect(await register(f, b, good)).toEqual({ kind: 'already' });
      expect(await register(f, b, good, 'p2')).toEqual({ kind: 'refused' });
      expect(await register(f, b, [good[1]!])).toEqual({ kind: 'already' });
      expect(await register(f, b, [good[0]!])).toEqual({ kind: 'refused' });
      expect(podium(await l.entries(f.proof.accountId))).toHaveLength(1);
    });

    it('books two registrations of one account side by side: two brackets of two profiles, each its own receipt', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const one = await open(f, 'br-c'), two = await open(f, 'br-d');
      const first = await path(f, one, 'c', [true, true], 'p1'), second = await path(f, two, 'd', [true, true], 'p2');
      expect(await Promise.all([register(f, one, first, 'p1'), register(f, two, second, 'p2')])).toEqual([{ kind: 'booked' }, { kind: 'booked' }]);
      expect(podium(await l.entries(me)).map(e => [e.profileId, e.ticketId]).sort()).toEqual([['p1', 'tournament:br-c'], ['p2', 'tournament:br-d']]);
    });

    it('books once when the same registration arrives three times at the same time', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger;
      await withDocs(f);
      const b = await open(f, 'br-e'), matches = await path(f, b, 'e', [true, true]);
      const replies = await Promise.all([1, 2, 3].map(() => register(f, b, matches)));
      expect(replies.map(r => r.kind).sort()).toEqual(['already', 'already', 'booked']);
      expect(podium(await l.entries(me))).toHaveLength(1);
    });
  });
}

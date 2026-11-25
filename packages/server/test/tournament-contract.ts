import { expect, it } from 'vitest';
import type { MatchTicketMode, VerifiedResult } from '@wobble/shared';
import { ECONOMY_VERSION, tournamentAward } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { V, declared, input, limits, opponent, ticket } from './ledger-contract';
import { withDocs } from './achievement-claims-contract';
import type { Outcome } from '../src/match-store';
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

/** Issues a local ticket with `profiles` on its two sides (null: a guest) and, when `winner` is given, settles it. */
export async function localMatch(f: Harness, id: string, mode: MatchTicketMode, profiles: [string | null, string | null], winner?: 0 | 1): Promise<void> {
  const m = f.store.matches;
  const issued = await m.issue(f.proof, f.device, { ...ticket(id, mode, profiles[0]), localSeat: profiles[1] === null ? null : { profileId: profiles[1], declared } }, limits);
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

/** What a podium test reads of the store's own rows: the registered tickets with their receipt (PostgreSQL only; memory has none to show). */
export type RegisteredRows = () => Promise<{ ticket_id: string; receipt: string }[]>;

const podium = (entries: LedgerEntry[]) => entries.filter(e => e.source === 'tournament');

export function tournamentContract(name: string, make: () => Promise<Harness>, rows?: RegisteredRows): void {
  const AT = 5_000;
  contractSuite(`1346 ${name} tournament podium registration`, () => {
    /** A bracket of `p1` on side 0 (won) then side 1 (the final, won): two settled tournament tickets. */
    const bracket = async (f: Harness, prefix: string, profile = 'p1') => {
      await localMatch(f, `${prefix}1`, 'tournament', [profile, null], 0);
      await localMatch(f, `${prefix}2`, 'tournament', [null, profile], 1);
      return [{ ticketId: `${prefix}1`, winnerSide: 0 as const }, { ticketId: `${prefix}2`, winnerSide: 1 as const }];
    };

    it('books the podium once: one tournament entry of 60 gold, the balance raised, a repeat answers already and books nothing', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f);
      const matches = await bracket(f, 'a');
      const before = (await l.balance(me, 'p1'))!;
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches, at: AT })).toEqual({ kind: 'booked' });
      const entries = podium(await l.entries(me));
      expect(entries).toEqual([expect.objectContaining({ ticketId: 'tournament:a2', profileId: 'p1', source: 'tournament', gold: tournamentAward(1).gold, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: AT })]);
      expect(entries[0]!.gold).toBe(60);
      const after = (await l.balance(me, 'p1'))!;
      expect([after.gold - before.gold, after.goldEarned - before.goldEarned, after.xp - before.xp]).toEqual([60, 60, 0]);
      if (rows) expect((await rows()).map(r => [r.ticket_id, r.receipt]).sort()).toEqual([['a1', 'tournament:a2'], ['a2', 'tournament:a2']]);

      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches, at: AT + 1 })).toEqual({ kind: 'already' });
      expect(podium(await l.entries(me))).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toEqual(after);
      if (rows) expect(await rows()).toHaveLength(2);
    });

    it('answers unsettled for a ticket still open, books nothing, and books once it settled', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f);
      await localMatch(f, 'o1', 'tournament', ['p1', null], 0);
      await localMatch(f, 'o2', 'tournament', ['p1', null]);
      const matches = [{ ticketId: 'o1', winnerSide: 0 as const }, { ticketId: 'o2', winnerSide: 0 as const }];
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches, at: AT })).toEqual({ kind: 'unsettled' });
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect(await rows()).toEqual([]);
      expect(await f.store.matches.commit(f.proof, f.device, 'o2', input(2, outcome('o2', 'tournament', 0)))).toMatchObject({ kind: 'verdict' });
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches, at: AT })).toEqual({ kind: 'booked' });
    });

    it('answers unknown-profile for a profile the account does not hold', async () => {
      const f = await make(), l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f);
      const matches = await bracket(f, 'u');
      expect(await t.register(f.proof, f.device, { profileId: 'ghost', matches, at: AT })).toEqual({ kind: 'unknown-profile' });
      expect(podium(await l.entries(f.proof.accountId))).toEqual([]);
    });

    it('refuses a foreign ticket, a missing one, a bot ticket, another profile, a wrong winnerSide, a lost final and a rejected ticket: nothing is booked', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments, m = f.store.matches;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const good = await bracket(f, 'r');
      const other = await opponent(f, 'guest-t', 'p9');
      await m.issue(other.proof, other.device, { ...ticket('theirs', 'tournament', 'p9') }, limits);
      await m.commit(other.proof, other.device, 'theirs', input(1, outcome('theirs', 'tournament', 0)));
      await localMatch(f, 'bot1', 'bot', ['p1', null], 0);
      await localMatch(f, 'p2m', 'tournament', ['p2', null], 0);
      await localMatch(f, 'lost', 'tournament', ['p1', null], 1);
      await m.issue(f.proof, f.device, { ...ticket('bad', 'tournament', 'p1') }, limits);
      await m.commit(f.proof, f.device, 'bad', input(3, { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } }));
      const win = (ticketId: string, winnerSide: 0 | 1 = 0) => ({ ticketId, winnerSide });
      const refuse = async (matches: { ticketId: string; winnerSide: 0 | 1 }[], profileId = 'p1') =>
        expect(await t.register(f.proof, f.device, { profileId, matches, at: AT })).toEqual({ kind: 'refused' });
      await refuse([good[0]!, win('theirs')]);
      await refuse([good[0]!, win('nothing')]);
      await refuse([good[0]!, win('bot1')]);
      await refuse([good[0]!, win('p2m')]);
      await refuse(good, 'p2');
      await refuse([good[0]!, { ticketId: 'r2', winnerSide: 0 }]);
      await refuse([win('r1', 1), good[1]!]);
      await refuse([good[1]!, win('lost', 1)]);
      await refuse([good[0]!, win('bad')]);
      expect(podium(await l.entries(me))).toEqual([]);
      if (rows) expect(await rows()).toEqual([]);
      // None of those refusals burned the honest bracket.
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches: good, at: AT })).toEqual({ kind: 'booked' });
    });

    it('refuses a ticket another registration used or a mix of registered and new tickets, and books nothing more', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f);
      const first = await bracket(f, 'b');
      await localMatch(f, 'b3', 'tournament', [null, 'p1'], 1);
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches: first, at: AT })).toEqual({ kind: 'booked' });
      // The first match again, with another final: a ticket counts towards one registration only.
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches: [first[0]!, { ticketId: 'b3', winnerSide: 1 }], at: AT })).toEqual({ kind: 'refused' });
      // Only the final of the booked bracket: every listed ticket is registered under its receipt, so it is the same registration again.
      expect(await t.register(f.proof, f.device, { profileId: 'p1', matches: [first[1]!], at: AT })).toEqual({ kind: 'already' });
      expect(podium(await l.entries(me))).toHaveLength(1);
      if (rows) expect(await rows()).toHaveLength(2);
    });

    it('books two registrations of one account side by side: two brackets of two profiles, each its own receipt', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f, { ids: ['p1', 'p2'] });
      const one = await bracket(f, 'c', 'p1'), two = await bracket(f, 'd', 'p2');
      expect(await Promise.all([t.register(f.proof, f.device, { profileId: 'p1', matches: one, at: AT }), t.register(f.proof, f.device, { profileId: 'p2', matches: two, at: AT })]))
        .toEqual([{ kind: 'booked' }, { kind: 'booked' }]);
      expect(podium(await l.entries(me)).map(e => [e.profileId, e.ticketId]).sort()).toEqual([['p1', 'tournament:c2'], ['p2', 'tournament:d2']]);
    });

    it('books once when the same registration arrives twice at the same time', async () => {
      const f = await make(), me = f.proof.accountId, l = f.store.ledger, t = f.store.tournaments;
      await withDocs(f);
      const matches = await bracket(f, 'e');
      const replies = await Promise.all([1, 2, 3].map(() => t.register(f.proof, f.device, { profileId: 'p1', matches, at: AT })));
      expect(replies.map(r => r.kind).sort()).toEqual(['already', 'already', 'booked']);
      expect(podium(await l.entries(me))).toHaveLength(1);
    });
  });
}

import { expect, it } from 'vitest';
import type { MatchEnding, VerifiedResult } from '@wobble/shared';
import { tournamentAward } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { V, declared, input, limits, ok, ticket, withProfile } from './ledger-contract';
import { bookOnlinePrize, type PlayedMatch, type PrizeClaim } from '../src/online-podium';

// The gold for first place of a tournament between devices (#2892): the tickets of its matches prove it, the ledger pays an account
// once a day. Runs on memory (online-podium.test.ts) and PostgreSQL (online-podium.int.test.ts). `make`: a store whose economy opened at 50.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
interface Player { proof: Harness['proof']; device: string; id: string }
const DAY = 86_400_000, NOON = Date.UTC(2026, 11, 28, 12), GOLD = tournamentAward(1).gold;

export function onlinePodiumContract(name: string, make: (economy?: { live?: boolean; openedAt?: number }) => Promise<Harness>, /** Leaves the account of `proof` in a pending deletion. */ fence: (f: Harness, proof: Harness['proof']) => Promise<void>): void {
  contractSuite(`2892 ${name} gold for the first place of an online tournament`, () => {
    /** `n` signed-in players with a profile `p`; the first one also has the profile `q`. */
    async function players(f: Harness, n: number): Promise<Player[]> {
      const out: Player[] = [];
      for (let i = 0; i < n; i++) {
        const session = `cup-session-${i}`, grant = `cup-grant-${i}`;
        await f.auth.issue({ hash: grant, email: `cup${i}@example.com`, accountId: null, expiresAt: 1_000_000, requestHash: 'r' }, 100);
        const a = (await f.auth.redeem(grant, { hash: session, csrfHash: 'csrf', now: 100, idleMs: 100_000, absoluteMs: 200_000, requestHash: 'r' }))!;
        const proof = { accountId: a.accountId, sessionHash: session, now: () => 100 }, device = await f.store.createDevice(`cup-device-${i}`);
        await withProfile(f, proof, device, 'p', ...(i === 0 ? ['q'] : []));
        out.push({ proof, device, id: a.accountId });
      }
      return out;
    }
    let made = 0;
    /** An online ticket of the two, settled with that winner unless `winner` is null. */
    async function match(f: Harness, host: Player, guest: Player, winner: 0 | 1 | null, over: { ending?: MatchEnding; points?: number; issuedAt?: number; playtest?: true } = {}): Promise<PlayedMatch> {
      const id = `cup-${++made}`, seed = 1000 + made, m = f.store.matches, base = ticket(id, 'online', 'p');
      const standard = over.playtest ? { ...base.rules, moves: 1 as const } : base.rules;
      const rules = over.points === undefined ? standard : { ...base.rules, custom: { ...base.rules.custom, on: true, points: over.points } };
      expect(await m.issue(host.proof, host.device, { ...base, rules, seed, issuedAt: over.issuedAt ?? 100 }, limits)).toMatchObject({ kind: 'ok' });
      await m.join(guest.proof, guest.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p', declared });
      if (winner !== null) {
        const outcome = ok(id, 'online');
        if (!outcome.ok || !outcome.result) throw new Error('no outcome');
        const result: VerifiedResult = { ...outcome.result, winner, ...(over.ending ? { ending: over.ending } : {}) };
        for (const p of [host, guest]) await m.commit(p.proof, p.device, id, input(1, { ...outcome, result }));
        expect(await m.read(host.proof, host.device, id)).toMatchObject({ status: 'settled' });
      }
      return { host: host.id, guest: guest.id, seed, winner: winner ?? 0 };
    }
    /** Four players, the first one wins the semi-final and the final. */
    async function cup(f: Harness): Promise<{ all: Player[]; claim: PrizeClaim }> {
      const all = await players(f, 4), [a, b, c, d] = all as [Player, Player, Player, Player];
      return { all, claim: { winner: a.id, since: 60, at: NOON, matches: [await match(f, a, b, 0), await match(f, c, d, 0), await match(f, c, a, 1)] } };
    }
    const prizes = async (f: Harness, account: string) => (await f.store.ledger.entries(account)).filter(e => e.source === 'tournament');

    it('pays the winner 60 gold into the profile that played, and nobody else', async () => {
      const f = await make(), { all, claim } = await cup(f), before = (await f.store.ledger.balance(claim.winner, 'p'))!;
      expect(GOLD).toBe(60);
      expect(await bookOnlinePrize(f.store, claim)).toEqual({ kind: 'paid', gold: 60 });
      expect(await prizes(f, claim.winner)).toMatchObject([{ profileId: 'p', gold: 60, xp: 0, bookedAt: NOON, ticketId: 'online-tournament:2026-12-28' }]);
      expect(await f.store.ledger.balance(claim.winner, 'p')).toMatchObject({ gold: before.gold + 60, xp: before.xp });
      for (const p of all.slice(1)) expect(await prizes(f, p.id)).toEqual([]);
    });
    it('pays one tournament once, also when it is asked again or many times at the same moment', async () => {
      const f = await make(), { claim } = await cup(f), before = (await f.store.ledger.balance(claim.winner, 'p'))!.gold;
      const got = await Promise.all(Array.from({ length: 5 }, () => bookOnlinePrize(f.store, claim)));
      expect(got).toEqual(Array.from({ length: 5 }, () => ({ kind: 'paid', gold: 60 })));
      expect(await bookOnlinePrize(f.store, claim)).toEqual({ kind: 'paid', gold: 60 });
      expect(await prizes(f, claim.winner)).toHaveLength(1);
      expect((await f.store.ledger.balance(claim.winner, 'p'))!.gold).toBe(before + 60);
    });
    it('pays an account once a day, whichever profile plays, and again on the next day', async () => {
      const f = await make(), { claim } = await cup(f);
      const others = [{ ...claim, at: NOON + 1 }, { ...claim, at: NOON + 2 }];
      const got = await Promise.all([claim, ...others].map(c => bookOnlinePrize(f.store, c)));
      expect(got.filter(r => r.kind === 'paid')).toHaveLength(1);
      // The account rule holds for every profile of it, not only for the one that the unique key names.
      expect(await f.store.tournaments.bookOnline({ accountId: claim.winner, profileId: 'q', since: 60, at: NOON + 3 })).toEqual({ kind: 'none' });
      expect(await prizes(f, claim.winner)).toHaveLength(1);
      expect(await bookOnlinePrize(f.store, { ...claim, at: NOON + DAY })).toEqual({ kind: 'paid', gold: 60 });
      expect(await prizes(f, claim.winner)).toHaveLength(2);
    });
    it('pays nothing with three accounts, or with one real win', async () => {
      const f = await make(), { all, claim } = await cup(f), [a, b, c, d] = all as [Player, Player, Player, Player];
      expect(await bookOnlinePrize(f.store, { ...claim, matches: [claim.matches[0]!, claim.matches[2]!] })).toEqual({ kind: 'none' });
      const givenUp = await match(f, a, b, 0, { ending: 'giveup' });
      expect(await bookOnlinePrize(f.store, { ...claim, matches: [givenUp, claim.matches[1]!, claim.matches[2]!] })).toEqual({ kind: 'none' });
      expect(await bookOnlinePrize(f.store, { ...claim, matches: [claim.matches[1]!, claim.matches[2]!, await match(f, b, d, 0), await match(f, c, b, 0)] })).toEqual({ kind: 'none' });
      expect(await prizes(f, a.id)).toEqual([]);
    });
    it('believes only its own tickets: no other seed, winner, time or short Custom match counts', async () => {
      const f = await make(), { all, claim } = await cup(f), [semi, other, final] = claim.matches as [PlayedMatch, PlayedMatch, PlayedMatch];
      const short = await match(f, all[0]!, all[1]!, 0, { points: 5 });
      for (const wrong of [{ ...semi, seed: 1 }, { ...semi, winner: 1 as const }, { ...semi, host: semi.guest, guest: semi.host }, short])
        expect(await bookOnlinePrize(f.store, { ...claim, matches: [wrong, other, final] })).toEqual({ kind: 'none' });
      expect(await bookOnlinePrize(f.store, { ...claim, since: 101 })).toEqual({ kind: 'none' });
      expect(await prizes(f, claim.winner)).toEqual([]);
    });
    it('leaves out a playtest match, settled or open (#2982)', async () => {
      const f = await make(), { all, claim } = await cup(f), [, other, final] = claim.matches as [PlayedMatch, PlayedMatch, PlayedMatch];
      for (const winner of [0, null] as const) {
        const playtest = await match(f, all[0]!, all[1]!, winner, { playtest: true });
        expect(await bookOnlinePrize(f.store, { ...claim, matches: [playtest, other, final] })).toEqual({ kind: 'none' });
      }
      expect(await prizes(f, claim.winner)).toEqual([]);
    });
    it('counts only matches that the server has verified to the end, for the wins and for the accounts', async () => {
      const f = await make(), { all, claim } = await cup(f), [a, b, c, d] = all as [Player, Player, Player, Player], [semi, other, final] = claim.matches as [PlayedMatch, PlayedMatch, PlayedMatch];
      for (const ending of ['departure', 'afk', 'giveup'] as const) {
        expect(await bookOnlinePrize(f.store, { ...claim, matches: [await match(f, a, b, 0, { ending }), other, final] }), ending).toEqual({ kind: 'none' });
        expect(await bookOnlinePrize(f.store, { ...claim, matches: [semi, await match(f, c, d, 0, { ending }), await match(f, a, b, 0)] }), ending).toEqual({ kind: 'none' });
      }
      expect(await prizes(f, a.id)).toEqual([]);
      // One device's log that the server played to the end is enough.
      expect(await bookOnlinePrize(f.store, { ...claim, matches: [await match(f, a, b, 0, { ending: 'one-receipt' }), await match(f, c, d, 0, { ending: 'one-receipt' }), final] })).toEqual({ kind: 'paid', gold: 60 });
    });
    it('passes over a match without a ticket, whatever seed it had', async () => {
      const f = await make(), { all, claim } = await cup(f), [, , c, d] = all as [Player, Player, Player, Player];
      const matches = [{ host: c.id, guest: d.id, seed: 4_000_000_000, winner: 0 as const }, { host: d.id, guest: c.id, seed: 4_294_967_295, winner: 1 as const }, ...claim.matches];
      expect(await bookOnlinePrize(f.store, { ...claim, matches })).toEqual({ kind: 'paid', gold: 60 });
    });
    it('books nothing for an account that is being deleted', async () => {
      const f = await make(), { all, claim } = await cup(f);
      await fence(f, all.find(p => p.id === claim.winner)!.proof);
      expect(await bookOnlinePrize(f.store, claim)).toEqual({ kind: 'none' });
      expect(await prizes(f, claim.winner)).toEqual([]);
    });
    it('waits for a match that is not settled yet', async () => {
      const f = await make(), { all, claim } = await cup(f), open = await match(f, all[0]!, all[1]!, null);
      expect(await bookOnlinePrize(f.store, { ...claim, matches: [open, claim.matches[1]!, claim.matches[2]!] })).toEqual({ kind: 'open' });
      expect(await prizes(f, claim.winner)).toEqual([]);
    });
    it('pays nothing into a deleted profile, or while the economy is not live, or for a tournament from before its opening', async () => {
      const f = await make(), { claim } = await cup(f);
      expect(await f.store.tournaments.bookOnline({ accountId: claim.winner, profileId: 'gone', since: 60, at: NOON })).toEqual({ kind: 'none' });
      for (const economy of [{ live: false }, { openedAt: 5000 }]) {
        const g = await make(economy), late = await cup(g);
        expect(await bookOnlinePrize(g.store, late.claim)).toEqual({ kind: 'none' });
        expect(await prizes(g, late.claim.winner)).toEqual([]);
      }
    });
  });
}

import { expect, it } from 'vitest';
import { ROUTES, type VerifiedResult } from '@wobble/shared';
import { ACH_TIERS } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import { harnessHttp, type accountHarness } from './account-saves-contract';
import { AT, freeze, withDocs } from './achievement-claims-contract';
import { V, declared, input, limits, ok, opponent, ticket } from './ledger-contract';
import { localMatch } from './tournament-contract';
import { profileBody } from './quest-fixtures';
import type { ClaimInput } from '../src/achievement-claims';
import { profileViews } from '../src/economy-fence';

// Gold for every achievement (#2937): seven more the server measures itself, and 19 only the game can report, which pay less and
// at most 505 gold per account. Every tier pays once per account. Runs on memory (achievement-gold.test.ts) and PostgreSQL
// (achievement-gold.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;

/** The reported achievements with the gold of each tier, as the issue lists them. */
const REPORTED: Readonly<Record<string, readonly number[]>> = {
  reactions: [10, 10, 10, 10], replays: [10, 10, 10, 10], newsreader: [10], coconuts: [10, 10, 10], lanterns: [10, 10, 10], screensaver: [10, 10, 10],
  ...Object.fromEntries(['sun', 'logoball', 'turtle', 'fish', 'post', 'deadball', 'owl', 'credits', 'polyglot', 'beacon', 'radio', 'cactus', 'windows'].map(id => [id, [25]])),
};
const SEVEN = ['rally', 'comebacks', 'clean', 'tours', 'goldearned', 'invites', 'rematch'];
/** Statistics far past every tier of the seven, as a changed game could send them. */
const FORGED = { longestRally: 99, comebacks: 99, cleanWins: 999, tournaments: 99, tournamentWins: 99, goldEarned: 999_999, linkJoins: Array.from({ length: 16 }, (_, i) => `h${i}`), secret: { rematch: 9 } };

let serial = 0;
const claim = (id: string, tier = 1, over: Partial<ClaimInput> = {}): ClaimInput => ({ profileId: 'p1', id, tier, requestId: `gold-${++serial}`, at: AT, ...over });
const send = (f: Harness, c: ClaimInput, device = f.device) => f.store.achievements.claim(f.proof, device, c);
const paid = async (f: Harness): Promise<number> => (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.source === 'achievement').reduce((n, e) => n + e.gold, 0);
/** A settled bot win of `p1` whose replay showed `facts`. */
async function win(f: Harness, facts: Partial<VerifiedResult>): Promise<void> {
  const id = `win-${++serial}`;
  expect(await f.store.matches.issue(f.proof, f.device, ticket(id, 'bot', 'p1'), limits)).toMatchObject({ kind: 'ok' });
  const outcome = ok(id, 'bot');
  if (!outcome.ok || !outcome.result) throw new Error('expected a finished match');
  expect(await f.store.matches.commit(f.proof, f.device, id, input(serial % 250, { ...outcome, result: { ...outcome.result, winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], ...facts } })))
    .toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
}

export function achievementGoldContract(name: string, make: () => Promise<Harness>): void {
  contractSuite(`2937 ${name} reported achievements`, () => {
    it('pays every reported tier at the reduced gold, 505 in all, once per account over profiles and requests', async () => {
      const f = await make();
      await withDocs(f, { ids: ['p1', 'p2'] });
      for (const [id, golds] of Object.entries(REPORTED)) for (const [i, gold] of golds.entries()) {
        const c = claim(id, i + 1), first = await send(f, c);
        expect(first).toMatchObject({ kind: 'ok', claim: { id, tier: i + 1, gold } });
        expect(await send(f, c), 'expected a repeated request to answer the same booking').toEqual(first);
        expect(await send(f, claim(id, i + 1, { profileId: 'p2' })), 'expected nothing for a second profile').toEqual({ kind: 'claimed' });
      }
      expect(await paid(f)).toBe(505);
    });

    it('pays one of two claims sent at once from two profiles and two devices', async () => {
      const f = await make();
      await withDocs(f, { ids: ['p1', 'p2'] });
      const second = await f.store.createDevice('device-two'), account = (await f.store.accounts.read(f.proof, f.device)).account!;
      await f.store.accounts.select(f.proof, second, { local: [], accountRevision: account.revision, deviceRevision: 0, choice: 'account' }, { maxDocs: 100, maxBytes: 1_000_000 });
      const kinds = (await Promise.all([send(f, claim('sun')), send(f, claim('sun', 1, { profileId: 'p2' }), second)])).map(r => r.kind);
      expect(kinds.sort()).toEqual(['claimed', 'ok']);
      expect(await paid(f)).toBe(25);
    });

    it('keeps a tier claimed before the cutover claimed for every profile of the account', async () => {
      const f = await make();
      await freeze(f, await withDocs(f, { ids: ['p1', 'p2'], stats: { secret: { sun: 10, reactions: 100 }, achClaims: { sun: 1, reactions: 1 } } }));
      for (const profileId of ['p1', 'p2']) {
        expect(await send(f, claim('sun', 1, { profileId }))).toEqual({ kind: 'claimed' });
        expect(await send(f, claim('reactions', 1, { profileId }))).toEqual({ kind: 'claimed' });
      }
      expect(await send(f, claim('reactions', 2))).toMatchObject({ kind: 'ok', claim: { gold: 10 } });
      const views = await profileViews(f.store, f.proof.accountId, ['p1', 'p2']);
      for (const id of ['p1', 'p2']) expect(views.get(id)!.achClaims).toMatchObject({ sun: 1, reactions: 2 });
    });

    it('pays a counted tier once per account as well', async () => {
      const f = await make();
      const docs = await withDocs(f, { ids: ['p1', 'p2'], stats: { games: 10 } });
      await freeze(f, docs);
      await freeze(f, [{ key: 'stats:p2', body: { games: 10 }, updatedAt: 1 }], 'p2');
      expect(await send(f, claim('games'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await send(f, claim('games', 1, { profileId: 'p2' }))).toEqual({ kind: 'claimed' });
    });
  });

  contractSuite(`2937 ${name} achievements the server measures`, () => {
    it('pays none of the seven on numbers from the game, neither uploaded nor frozen at the cutover', async () => {
      const f = await make();
      await freeze(f, await withDocs(f, { stats: FORGED }));
      for (const id of SEVEN) expect(await send(f, claim(id)), id).toEqual({ kind: 'unreached' });
      expect(await paid(f)).toBe(0);
    });

    it('counts the rally, comebacks and clean wins of the replay', async () => {
      const f = await make();
      await withDocs(f);
      await win(f, { longest: 9, deficits: [4, 9], faults: [1, 0] });
      for (const id of ['rally', 'comebacks', 'clean']) expect(await send(f, claim(id)), id).toEqual({ kind: 'unreached' });
      await win(f, { longest: 20, deficits: [5, 0], faults: [0, 3] });
      expect(await send(f, claim('rally'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await send(f, claim('rally', 2))).toMatchObject({ kind: 'ok', claim: { gold: 50 } });
      expect(await send(f, claim('rally', 3))).toEqual({ kind: 'unreached' });
      expect(await send(f, claim('comebacks'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await send(f, claim('clean'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
    });

    it('counts no clean win for a result that does not say whether there was a fault', async () => {
      const f = await make();
      await withDocs(f);
      await win(f, {});
      expect(await send(f, claim('clean'))).toEqual({ kind: 'unreached' });
    });

    it('counts a won tournament once its podium is registered, for the profile that won it', async () => {
      const f = await make();
      await withDocs(f, { ids: ['p1', 'p2'] });
      await f.store.tournaments.openBracket(f.proof, f.device, { id: 'gold-cup', format: 'single', players: 4, at: 1_000 });
      const matches = ['cup-1', 'cup-2'].map(ticketId => ({ ticketId, winnerSide: 0 as const }));
      for (const [i, m] of matches.entries()) await localMatch(f, m.ticketId, 'tournament', ['p1', null], 0, { bracketId: 'gold-cup', issuedAt: 100 + i * 10 });
      expect(await send(f, claim('tours'))).toEqual({ kind: 'unreached' });
      expect(await f.store.tournaments.register(f.proof, f.device, { profileId: 'p1', bracketId: 'gold-cup', matches, at: 5_000 })).toEqual({ kind: 'booked' });
      expect(await send(f, claim('tours', 1, { profileId: 'p2' }))).toEqual({ kind: 'unreached' });
      expect(await send(f, claim('tours'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
    });

    it('counts the gold the ledger paid, not the gold spent', async () => {
      const f = await make(), l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f);
      let earned = 0;
      for (let i = 0; earned < 500 && i < 40; i++) {
        expect(await send(f, claim('goldearned')), `at ${earned} gold`).toEqual({ kind: 'unreached' });
        await win(f, {});
        earned = (await l.entries(me)).reduce((n, e) => n + Math.max(0, e.gold), 0);
      }
      expect(earned).toBeGreaterThanOrEqual(500);
      expect(await send(f, claim('goldearned'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await send(f, claim('goldearned', 2))).toEqual({ kind: 'unreached' });
    });

    it('counts the accounts bound to the invitation', async () => {
      const f = await make(), now = Date.now();
      await withDocs(f);
      const code = await f.store.referrals.code(f.proof.accountId);
      for (let i = 1; i <= 5; i++) {
        expect(await send(f, claim('invites')), `after ${i - 1} guests`).toEqual({ kind: 'unreached' });
        await f.auth.issue({ hash: `guest-${i}`, email: `guest${i}@example.com`, accountId: null, expiresAt: 1_000_000, requestHash: 'r' }, 100);
        const a = (await f.auth.redeem(`guest-${i}`, { hash: `guest-session-${i}`, csrfHash: 'csrf', now: 100, idleMs: 100_000, absoluteMs: 200_000, requestHash: 'r' }))!;
        const device = await f.store.createDevice(`guest-device-${i}`);
        expect(await f.store.referrals.setPending(device, code, now)).toBe('stored');
        await f.store.accounts.select({ accountId: a.accountId, sessionHash: `guest-session-${i}`, now: () => 100 }, device,
          { local: [{ key: `profile:g${i}`, body: profileBody(`g${i}`), updatedAt: 100 }], accountRevision: 0, deviceRevision: 0, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
      }
      expect(await send(f, claim('invites'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
    });

    it('counts a rematch from the second settled online match with the same player, for both', async () => {
      const f = await make();
      await withDocs(f);
      const guest = await opponent(f, 'gold-rival', 'q1');
      const play = async (id: string): Promise<void> => {
        expect(await f.store.matches.issue(f.proof, f.device, ticket(id, 'online', 'p1'), limits)).toMatchObject({ kind: 'ok' });
        expect(await f.store.matches.join(guest.proof, guest.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'q1', declared })).toMatchObject({ kind: 'ok' });
        await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id, 'online')));
        await f.store.matches.commit(guest.proof, guest.device, id, input(1, ok(id, 'online')));
      };
      await play('rival-1');
      expect(await send(f, claim('rematch'))).toEqual({ kind: 'unreached' });
      await play('rival-2');
      expect(await send(f, claim('rematch'))).toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await f.store.achievements.claim(guest.proof, guest.device, claim('rematch', 1, { profileId: 'q1' }))).toMatchObject({ kind: 'ok' });
    });
  });

  contractSuite(`2937 ${name} achievement reward view`, () => {
    it('shows what the server counts and pays, and shows an older client no gold it would name wrongly', async () => {
      const f = await make();
      await freeze(f, await withDocs(f, { ids: ['p1', 'p2'], stats: { ...FORGED, secret: { rematch: 9, sun: 10 } } }));
      await f.store.cutover.open(50);
      await win(f, { longest: 12, deficits: [6, 0], faults: [0, 0] });
      await send(f, claim('rally', 1));
      await send(f, claim('sun', 1, { profileId: 'p2' }));
      const { store } = f;
      const { app, headers } = await harnessHttp({ ...f, store: { ...store, economy: { economyLive: true } } });
      try {
        const res = await app.inject({ method: 'GET', url: '/account/achievements/p1', headers });
        expect(res.statusCode).toBe(200);
        const body = res.json() as Record<'tiers' | 'payableTiers' | 'reported' | 'counts' | 'claimed', Record<string, number>>;
        expect(body.counts).toMatchObject({ rally: 12, comebacks: 1, clean: 1, tours: 0, invites: 0, rematch: 0 });
        expect(Object.keys(body.counts).sort()).toEqual([...SEVEN].sort());
        expect(body.tiers).toMatchObject({ rally: 1, comebacks: 1, clean: 1, tours: 0, goldearned: 0, sun: 0, reactions: 0 });
        expect(body.payableTiers).toMatchObject({ rally: 4, goldearned: 4, rematch: 1, sun: 0, reactions: 0 });
        expect(body.reported).toEqual(Object.fromEntries(Object.entries(REPORTED).map(([id, golds]) => [id, golds.length])));
        expect(body.claimed).toEqual({ rally: 1, sun: 1 });
        expect(Object.keys(body.tiers).sort()).toEqual(ACH_TIERS.map(a => a.id).sort());
      } finally { await app.close(); }
    });

    it('pays a guest who signs in each tier once: the gold and claims of the guest profile stay behind', async () => {
      const f = await make();
      await f.store.cutover.open(50);
      const { app, headers } = await harnessHttp({ ...f, store: { ...f.store, economy: { economyLive: true } } });
      try {
        const guest = { secret: { sun: 10 }, longestRally: 50, gold: 395, goldEarned: 395, achClaims: { sun: 1, rally: 4 } };
        const local = [{ key: 'profile:p1', body: profileBody('p1'), updatedAt: 100 }, { key: 'stats:p1', body: guest, updatedAt: 100 }];
        const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers, payload: { local, accountRevision: 0, deviceRevision: 0, choice: 'local' } });
        expect(res.statusCode).toBe(200);
        const stats = (await f.store.accounts.read(f.proof, f.device)).account!.collection.find(d => d.key === 'stats:p1')!.body as Record<string, unknown>;
        expect({ gold: stats.gold ?? 0, goldEarned: stats.goldEarned ?? 0, achClaims: stats.achClaims ?? {} }).toEqual({ gold: 0, goldEarned: 0, achClaims: {} });
        expect(await send(f, claim('sun'))).toMatchObject({ kind: 'ok', claim: { gold: 25 } });
        expect(await send(f, claim('sun'))).toEqual({ kind: 'claimed' });
        expect(await send(f, claim('rally'))).toEqual({ kind: 'unreached' });
        expect(await f.store.ledger.balance(f.proof.accountId, 'p1')).toMatchObject({ gold: 25, goldEarned: 25 });
      } finally { await app.close(); }
    });
  });
}

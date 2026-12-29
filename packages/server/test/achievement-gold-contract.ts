import { expect, it } from 'vitest';
import { ROUTES, type VerifiedResult } from '@wobble/shared';
import { ACH_TIERS } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import { harnessHttp, type accountHarness } from './account-saves-contract';
import { AT, freeze, withDocs } from './achievement-claims-contract';
import { V, declared, input, limits, ok, opponent, ticket } from './ledger-contract';
import { localMatch } from './tournament-contract';
import { profileBody } from './quest-fixtures';
import { claimEntry, type ClaimInput } from '../src/achievement-claims';
import type { LedgerEntry } from '../src/ledger';
import { profileViews } from '../src/economy-fence';

// Gold for every achievement (#2937): more of them the server measures itself (`MEASURED`), and 19 only the game can report, which pay less and
// at most 505 gold per account. Every tier pays once per account. Runs on memory (achievement-gold.test.ts) and PostgreSQL
// (achievement-gold.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;

/** The reported achievements with the gold of each tier, as the issue lists them. */
const REPORTED: Readonly<Record<string, readonly number[]>> = {
  reactions: [10, 10, 10, 10], replays: [10, 10, 10, 10], newsreader: [10], coconuts: [10, 10, 10], lanterns: [10, 10, 10], screensaver: [10, 10, 10],
  ...Object.fromEntries(['sun', 'logoball', 'turtle', 'fish', 'post', 'deadball', 'owl', 'credits', 'polyglot', 'beacon', 'radio', 'cactus', 'windows'].map(id => [id, [25]])),
};
const MEASURED = ['rally', 'comebacks', 'clean', 'tours', 'goldearned', 'invites', 'rematch', 'runwins'];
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

/** `seed` books rows past every command, for a state no player can reach. */
export function achievementGoldContract(name: string, make: () => Promise<Harness>, seed: (rows: readonly LedgerEntry[]) => Promise<void>): void {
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
      expect(await send(f, claim('reactions', 2)), 'expected the amount of before the release for a frozen tier').toMatchObject({ kind: 'ok', claim: { gold: 50 } });
      const views = await profileViews(f.store, f.proof.accountId, ['p1', 'p2']);
      for (const id of ['p1', 'p2']) expect(views.get(id)!.achClaims).toMatchObject({ sun: 1, reactions: 2 });
    });

    it('keeps the gold a frozen baseline could claim before the release, outside the 505', async () => {
      const f = await make();
      const docs = await withDocs(f, { ids: ['p1', 'p2'], stats: { longestRally: 50, goldEarned: 999_999, secret: { reactions: 9_999, sun: 10 } } });
      await freeze(f, docs);
      expect(await send(f, claim('goldearned')), 'expected no old gold where nothing was paid before').toEqual({ kind: 'unreached' });
      for (const [i, gold] of [20, 50, 100, 200].entries()) for (const id of ['rally', 'reactions']) {
        expect(await send(f, claim(id, i + 1)), `${id} ${i + 1}`).toMatchObject({ kind: 'ok', claim: { gold } });
        expect(await send(f, claim(id, i + 1, { profileId: 'p2' }))).toEqual({ kind: 'claimed' });
      }
      expect(await send(f, claim('sun'))).toMatchObject({ kind: 'ok', claim: { gold: 50 } });
      expect(await paid(f)).toBe(790);
      for (const [id, golds] of Object.entries(REPORTED)) if (id !== 'reactions' && id !== 'sun') for (const [i, gold] of golds.entries()) {
        expect(await send(f, claim(id, i + 1)), `${id} ${i + 1}`).toMatchObject({ kind: 'ok', claim: { gold } });
      }
      expect(await paid(f)).toBe(790 + 505 - 40 - 25);
    });

    it('pays the old amount up to the highest baseline of the account, whichever profile claims first', async () => {
      const f = await make();
      await freeze(f, await withDocs(f, { ids: ['p1', 'p2'], stats: { secret: { reactions: 100 } } }));
      expect((await f.store.achievements.facts(f.proof.accountId, 'p2')).claims.kept.reactions).toBe(2);
      expect(await send(f, claim('reactions', 1, { profileId: 'p2' })), 'expected the old amount for a profile without a baseline').toMatchObject({ kind: 'ok', claim: { gold: 20 } });
      expect(await send(f, claim('reactions', 1))).toEqual({ kind: 'claimed' });
      expect(await send(f, claim('reactions', 2))).toMatchObject({ kind: 'ok', claim: { gold: 50 } });
      expect(await send(f, claim('reactions', 3)), 'expected the new amount above the baseline').toMatchObject({ kind: 'ok', claim: { gold: 10 } });
      expect((await f.store.achievements.facts(f.proof.accountId, 'p1')).claims.reportedGold, 'expected only the new amount in the limit').toBe(10);
    });

    it('pays one of two different tiers sent at once when the limit has room for one', async () => {
      const f = await make();
      await withDocs(f, { ids: ['p1', 'p2'] });
      // Rows of other profiles under a receipt each, as only the ledger itself could hold them: 480 of the 505 are used.
      const used = Object.entries(REPORTED).flatMap(([id, golds]) => golds.map((gold, i) => ({ id, tier: i + 1, gold }))).filter(r => r.id !== 'sun' && r.id !== 'fish');
      const extra = used.filter(r => r.gold === 25).slice(0, 1);
      for (const [profileId, rows] of [['old-1', used], ['old-2', extra]] as const) {
        await seed(rows.map((r, i) => claimEntry(f.proof.accountId, { requestId: `seed-${profileId}-${i}`, profileId, ...r, bookedAt: AT }, 1)));
      }
      expect(await paid(f)).toBe(480);
      const kinds = (await Promise.all([send(f, claim('sun')), send(f, claim('fish', 1, { profileId: 'p2' }))])).map(r => r.kind);
      expect(kinds.sort()).toEqual(['ok', 'unpaid']);
      expect(await paid(f)).toBe(505);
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
    it('pays none of the seven on uploaded numbers from the game', async () => {
      const f = await make();
      await withDocs(f, { stats: FORGED });
      for (const id of MEASURED) expect(await send(f, claim(id)), id).toEqual({ kind: 'unreached' });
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
      const counted = (await f.store.achievements.facts(me, 'p1')).found.goldearned;
      expect(counted, 'expected its own payment to stay out').toBe(earned);
    });

    it('counts the gold of an online tournament', async () => {
      const f = await make();
      await withDocs(f);
      await f.store.cutover.open(50);
      expect(await f.store.tournaments.bookOnline({ accountId: f.proof.accountId, profileId: 'p1', since: 60, at: AT })).toMatchObject({ kind: 'paid', gold: 60 });
      expect((await f.store.achievements.facts(f.proof.accountId, 'p1')).found).toMatchObject({ goldearned: 60, tours: 0 });
      expect(await send(f, claim('sun'))).toMatchObject({ kind: 'ok' });
      expect((await f.store.achievements.facts(f.proof.accountId, 'p1')).found.goldearned).toBe(85);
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
      const play = async (id: string, playtest = false): Promise<void> => {
        const t = ticket(id, 'online', 'p1');
        expect(await f.store.matches.issue(f.proof, f.device, playtest ? { ...t, rules: { ...t.rules, moves: 1 } } : t, limits)).toMatchObject({ kind: 'ok' });
        expect(await f.store.matches.join(guest.proof, guest.device, id, { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'q1', declared })).toMatchObject({ kind: 'ok' });
        await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id, 'online')));
        await f.store.matches.commit(guest.proof, guest.device, id, input(1, ok(id, 'online')));
      };
      await play('rival-1');
      await play('rival-playtest', true);   // counts nowhere (#2982)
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
        expect(Object.keys(body.counts).sort()).toEqual([...MEASURED].sort());
        expect(body.tiers, 'expected the tiers of the frozen baseline to stay').toMatchObject({ rally: 4, comebacks: 3, clean: 3, tours: 3, goldearned: 0, sun: 1, reactions: 0 });
        expect(body.payableTiers).toMatchObject({ rally: 4, goldearned: 4, rematch: 1, sun: 1, reactions: 0 });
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

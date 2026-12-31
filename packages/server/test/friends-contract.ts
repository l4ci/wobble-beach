import { expect, it } from 'vitest';
import { FRIEND_DECLINE_COOLDOWN_MS, FRIEND_REQUESTS_IN_LIST_MAX, FRIEND_REQUESTS_OUT_MAX, FRIENDS_MAX, isFriendsReply } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import type { MatchEnding } from '@wobble/shared';
import type { AccountProof } from '../src/account-save-store';
import type { StoredTicket } from '../src/match-store';
import { result, ticket } from './referral-fixtures';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';

// The friends store (#2326) on memory (friends-store.test.ts) and PostgreSQL (friends.int.test.ts): requests by public id, consent,
// the cooldown after a decline, both limits on both sides, the 'Allow friend requests' switch and the viewer's relation.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
interface Seat { proof: AccountProof; device: string; id: string }

/** Test seeds the stores have no public write for. */
export interface FriendSeeds {
  xp(f: Harness, accountId: string, profileId: string, xp: number): Promise<void>;
  /** The public id stored for the account, published or not; null without a board entry row. */
  publicIdOf(f: Harness, accountId: string): Promise<string | null>;
  /** A match ticket stored as given (#2329): seat 0 `seat0`, seat 1 `seat1`; a settled one with its result row won by `winner`. */
  match(f: Harness, m: SeedMatch): Promise<void>;
}
export interface SeedMatch {
  id: string;
  seat0: string;
  seat1: string | null;
  mode: 'online' | 'bot';
  status: 'open' | 'settled' | 'rejected' | 'void';
  winner: 0 | 1;
  ranked?: boolean;
  /** An online playtest (#2982). */
  playtest?: boolean;
  /** An early ending the server settled (the result carries it). */
  ending?: MatchEnding;
}

/** `m` as a memory store ticket at `at`, with the result of a settled one and no ending evidence. */
export const seedTicket = (m: SeedMatch, at: number): StoredTicket => ({
  ...ticket(m.id, m.seat0, `prof-${m.id}`, at, m.seat1 === null ? null : [m.seat1, `prof2-${m.id}`]),
  checkpoints: [[], []], ends: [null, null], seen: [null, null], received: [[], []], mutual: null, diverged: null, closing: null, pending: null, detail: null, reason: null,
  ...(m.playtest ? { rules: { ...ticket(m.id, m.seat0, 'p', at, null).rules, moves: 1 } } : {}),
  mode: m.mode, ranked: m.ranked ?? false, status: m.status, closedAt: m.status === 'open' ? null : at,
  result: m.status === 'settled' ? { ...result(m.id, m.ending), mode: m.mode, winner: m.winner } : null,
});

const DAY = 86_400_000;
const NO_SCORE = { won: 0, lost: 0 };

export function friendsContract(name: string, make: () => Promise<Harness>, seeds: FriendSeeds): void {
  contractSuite(`2326 ${name} friends store contract`, () => {
    let serial = 0;
    async function account(f: Harness, tag: string, opts: { publish?: boolean } = {}): Promise<Seat> {
      const now = f.proof.now(), key = `${tag}-${serial++}`;
      await f.auth.issue({ hash: `grant-${key}`, email: `${key}@example.com`, accountId: null, expiresAt: 10_000_000_000, requestHash: 'r' }, now);
      const a = (await f.auth.redeem(`grant-${key}`, { hash: `session-${key}`, csrfHash: 'csrf', now, idleMs: 10_000_000_000, absoluteMs: 20_000_000_000, requestHash: 'r' }))!;
      const proof = { accountId: a.accountId, sessionHash: `session-${key}`, now: () => f.proof.now() };
      const device = await f.store.createDevice(`device-${key}`);
      if (opts.publish !== false) await f.store.boardEntries.publish(proof, device, { profileId: `prof-${tag}`, name: tag, country: 'DE', chosen: false });
      else await f.store.boardEntries.setVisibility(proof, device, 'public');
      return { proof, device, id: (await seeds.publicIdOf(f, a.accountId))! };
    }
    const now = (f: Harness) => f.proof.now();
    const names = async (f: Harness, s: Seat) => {
      const l = await f.store.friends.list(s.proof.accountId);
      expect(isFriendsReply(l)).toBe(true);
      return { friends: l.friends.map(p => p.name), incoming: l.incoming.map(r => r.player.name), outgoing: l.outgoing.map(r => r.player.name), allowRequests: l.allowRequests };
    };

    it('2489 one row rule on both stores: a published, live entry is a row, a friend without a flag (XX) included', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid', { publish: false });
      await f.store.boardEntries.publish(ben.proof, ben.device, { profileId: 'prof-ben', name: 'ben', country: 'XX', chosen: false });
      const benRow = { publicId: ben.id, name: 'ben', country: 'XX', level: levelFor(0), look: null };
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect((await f.store.friends.list(ann.proof.accountId)).outgoing.map(r => r.player)).toEqual([benRow]);
      expect(await f.store.friends.accept(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      expect((await f.store.friends.list(ann.proof.accountId)).friends).toEqual([{ ...benRow, score: NO_SCORE }]);
      // An entry row without a name (visibility set, never published) is no row and takes no request.
      expect(await f.store.friends.send(ann.proof.accountId, cid.id, now(f))).toBe('not-found');
    });
    it('accepting a request makes both friends: the lists show the request on both sides, then the friend', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      await seeds.xp(f, ann.proof.accountId, 'prof-ann', 5000);
      const sentAt = now(f);
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, sentAt)).toBe('sent');
      const out = await f.store.friends.list(ann.proof.accountId), inc = await f.store.friends.list(ben.proof.accountId);
      expect(out).toEqual({ friends: [], incoming: [], outgoing: [{ player: { publicId: ben.id, name: 'ben', country: 'DE', level: levelFor(0), look: null }, at: sentAt }], allowRequests: true, showStatus: true });
      expect(inc).toEqual({ friends: [], incoming: [{ player: { publicId: ann.id, name: 'ann', country: 'DE', level: levelFor(5000), look: null }, at: sentAt }], outgoing: [], allowRequests: true, showStatus: true });
      f.advance(1000);
      expect(await f.store.friends.accept(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      expect(await names(f, ann)).toEqual({ friends: ['ben'], incoming: [], outgoing: [], allowRequests: true });
      expect(await names(f, ben)).toEqual({ friends: ['ann'], incoming: [], outgoing: [], allowRequests: true });
      expect((await f.store.friends.list(ben.proof.accountId)).friends[0]).toEqual({ publicId: ann.id, name: 'ann', country: 'DE', level: levelFor(5000), look: null, score: NO_SCORE });
    });

    it('3210 names the public ids of the accepted friends by account, without open requests', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid');
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      await f.store.friends.accept(ben.proof.accountId, ann.id, now(f));
      await f.store.friends.send(cid.proof.accountId, ann.id, now(f));
      expect([...await f.store.friends.friendPublicIds(ann.proof.accountId)]).toEqual([[ben.proof.accountId, ben.id]]);
      expect([...await f.store.friends.friendPublicIds(cid.proof.accountId)]).toEqual([]);
    });

    it('refuses a request to oneself, a second request, a request to a friend, and an unknown id', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      expect(await f.store.friends.send(ann.proof.accountId, ann.id, now(f))).toBe('self');
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('already-requested');
      expect(await f.store.friends.accept(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('already-friends');
      expect(await f.store.friends.send(ben.proof.accountId, ann.id, now(f))).toBe('already-friends');
      expect(await f.store.friends.send(ann.proof.accountId, 'A'.repeat(22), now(f))).toBe('not-found');
    });

    it('accepting needs the receiver: the sender cannot accept its own request', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      expect(await f.store.friends.accept(ann.proof.accountId, ben.id, now(f))).toBe('no-request');
      expect(await f.store.friends.decline(ann.proof.accountId, ben.id, now(f))).toBe('no-request');
      expect(await names(f, ann)).toMatchObject({ friends: [], outgoing: ['ben'] });
    });

    it('two requests that meet make the pair friends at once', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await f.store.friends.send(ben.proof.accountId, ann.id, now(f))).toBe('accepted');
      expect(await names(f, ann)).toEqual({ friends: ['ben'], incoming: [], outgoing: [], allowRequests: true });
      expect(await names(f, ben)).toEqual({ friends: ['ann'], incoming: [], outgoing: [], allowRequests: true });
    });

    it('refuses a sender without a published entry', async () => {
      const f = await make();
      const bare = await account(f, 'bare', { publish: false }), ben = await account(f, 'ben');
      expect(await f.store.friends.send(bare.proof.accountId, ben.id, now(f))).toBe('no-entry');
      expect(await names(f, ben)).toMatchObject({ incoming: [] });
    });

    it('a declined sender is refused for 30 days: refused at day 29, allowed at day 31', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      expect(await f.store.friends.decline(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      expect(await f.store.friends.decline(ben.proof.accountId, ann.id, now(f))).toBe('no-request');
      expect(await names(f, ann)).toMatchObject({ outgoing: [] });
      expect(await names(f, ben)).toMatchObject({ incoming: [] });
      f.advance(29 * DAY);
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('cooldown');
      expect(await f.store.friends.relation(ann.proof.accountId, ben.proof.accountId, now(f))).toEqual({ relation: 'none', canRequest: false });
      // The receiver may still ask the sender it declined.
      expect(await f.store.friends.relation(ben.proof.accountId, ann.proof.accountId, now(f))).toEqual({ relation: 'none', canRequest: true });
      f.advance(FRIEND_DECLINE_COOLDOWN_MS - 29 * DAY + 2 * DAY);
      expect(await f.store.friends.relation(ann.proof.accountId, ben.proof.accountId, now(f))).toEqual({ relation: 'none', canRequest: true });
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await names(f, ben)).toMatchObject({ incoming: ['ann'] });
    });

    it('2485 deletes a decline when its cooldown ends; open requests stay and the sender may ask again', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid'), dan = await account(f, 'dan');
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      expect(await f.store.friends.decline(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      // An open request older than the cooldown is no decline: it stays.
      await f.store.friends.send(dan.proof.accountId, ben.id, now(f));
      f.advance(DAY);
      await f.store.friends.send(cid.proof.accountId, ben.id, now(f));
      expect(await f.store.friends.decline(ben.proof.accountId, cid.id, now(f))).toBe('ok');
      f.advance(FRIEND_DECLINE_COOLDOWN_MS - DAY - 1);
      // Inside the cooldown nothing goes and the decline still blocks the sender.
      expect(await f.store.friends.purgeDeclined(now(f))).toBe(0);
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('cooldown');
      f.advance(1);
      // Ann's cooldown ends now: her decline goes, cid's (one day younger) stays.
      expect(await f.store.friends.purgeDeclined(now(f))).toBe(1);
      expect(await f.store.friends.purgeDeclined(now(f))).toBe(0);
      expect(await f.store.friends.send(cid.proof.accountId, ben.id, now(f))).toBe('cooldown');
      expect(await f.store.friends.relation(ann.proof.accountId, ben.proof.accountId, now(f))).toEqual({ relation: 'none', canRequest: true });
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await names(f, ben)).toMatchObject({ incoming: ['ann', 'dan'] });
      f.advance(DAY);
      expect(await f.store.friends.purgeDeclined(now(f))).toBe(1);
      expect(await f.store.friends.send(cid.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await names(f, ben)).toMatchObject({ incoming: ['cid', 'ann', 'dan'] });
    });

    it('withdraws an open request; withdraw after accept and remove without a friendship are refused', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      expect(await f.store.friends.withdraw(ann.proof.accountId, ben.id)).toBe('ok');
      expect(await names(f, ben)).toMatchObject({ incoming: [] });
      expect(await f.store.friends.accept(ben.proof.accountId, ann.id, now(f))).toBe('no-request');
      // A withdrawn request starts no cooldown.
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      expect(await f.store.friends.accept(ben.proof.accountId, ann.id, now(f))).toBe('ok');
      expect(await f.store.friends.withdraw(ann.proof.accountId, ben.id)).toBe('no-request');
      expect(await f.store.friends.remove(ben.proof.accountId, ann.id)).toBe('ok');
      expect(await names(f, ann)).toMatchObject({ friends: [] });
      expect(await names(f, ben)).toMatchObject({ friends: [] });
      expect(await f.store.friends.remove(ann.proof.accountId, ben.id)).toBe('no-request');
      // Removing starts no cooldown either.
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
    });

    it('with requests switched off a request reads not-found, like an unknown or unpublished player', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), bare = await account(f, 'bare', { publish: false });
      await f.store.friends.setAllowRequests(ben.proof.accountId, false, now(f));
      expect(await names(f, ben)).toMatchObject({ allowRequests: false });
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('not-found');
      expect(await f.store.friends.send(ann.proof.accountId, bare.id, now(f))).toBe('not-found');
      expect(await f.store.friends.relation(ann.proof.accountId, ben.proof.accountId, now(f))).toEqual({ relation: 'none', canRequest: false });
      expect(await names(f, ben)).toMatchObject({ incoming: [] });
      await f.store.friends.setAllowRequests(ben.proof.accountId, true, now(f));
      expect(await f.store.friends.send(ann.proof.accountId, ben.id, now(f))).toBe('sent');
      // The switch survives a publish, and a switch set before the first publish is kept.
      await f.store.friends.setAllowRequests(bare.proof.accountId, false, now(f));
      await f.store.boardEntries.publish(bare.proof, bare.device, { profileId: 'prof-bare', name: 'bare', country: 'DE', chosen: false });
      expect(await f.store.friends.send(ann.proof.accountId, bare.id, now(f))).toBe('not-found');
      expect(await names(f, bare)).toMatchObject({ allowRequests: false });
    });

    it('2892 hosts reads name, flag and status switch of published accounts, and who is a friend of the viewer now', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid'), bare = await account(f, 'bare', { publish: false });
      const [a, b, c, d] = [ann, ben, cid, bare].map(s => s.proof.accountId) as [string, string, string, string];
      await f.store.friends.send(a, ben.id, now(f)); await f.store.friends.accept(b, ann.id, now(f));
      await f.store.friends.setShowStatus(c, false, now(f));
      const row = (name: string, friend: boolean, showStatus = true) => ({ name, country: 'DE', showStatus, friend });
      expect([...await f.store.friends.hosts(a, [b, c, d])].sort()).toEqual([[b, row('ben', true)], [c, row('cid', false, false)]].sort());
      expect([...await f.store.friends.hosts(null, [a, d])]).toEqual([[a, row('ann', false)]]);
      await f.store.friends.remove(a, ben.id);
      expect((await f.store.friends.hosts(a, [b])).get(b)?.friend).toBe(false);
      expect((await f.store.friends.hosts(a, [])).size).toBe(0);
    });
    it('2327 presence reads the public id, the friends and the status switch; an unpublished account has none', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), bare = await account(f, 'bare', { publish: false });
      expect(await f.store.friends.presence(ann.proof.accountId)).toEqual({ publicId: ann.id, friends: [], showStatus: true });
      expect(await f.store.friends.presence(bare.proof.accountId)).toBeNull();
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      await f.store.friends.accept(ben.proof.accountId, ann.id, now(f));
      await f.store.friends.setShowStatus(ben.proof.accountId, false, now(f));
      expect(await f.store.friends.presence(ben.proof.accountId)).toEqual({ publicId: ben.id, friends: [ann.proof.accountId], showStatus: false });
      expect(await f.store.friends.presence(ann.proof.accountId)).toEqual({ publicId: ann.id, friends: [ben.proof.accountId], showStatus: true });
      expect((await f.store.friends.list(ben.proof.accountId)).showStatus).toBe(false);
      // The friendships whatever the entries: an account without a published entry still has them.
      expect(await f.store.friends.friendIds(ann.proof.accountId)).toEqual([ben.proof.accountId]);
      expect(await f.store.friends.friendIds(bare.proof.accountId)).toEqual([]);
      // The switch survives a publish, and one set before the first publish is kept.
      await f.store.boardEntries.publish(ben.proof, ben.device, { profileId: 'prof-ben', name: 'ben', country: 'DE', chosen: false });
      await f.store.friends.setShowStatus(bare.proof.accountId, false, now(f));
      await f.store.boardEntries.publish(bare.proof, bare.device, { profileId: 'prof-bare', name: 'bare', country: 'DE', chosen: false });
      expect((await f.store.friends.presence(ben.proof.accountId))?.showStatus).toBe(false);
      expect((await f.store.friends.presence(bare.proof.accountId))?.showStatus).toBe(false);
    });

    it(`limits open outgoing requests to ${FRIEND_REQUESTS_OUT_MAX}`, async () => {
      const f = await make();
      const ann = await account(f, 'ann');
      for (let i = 0; i < FRIEND_REQUESTS_OUT_MAX; i++) expect(await f.store.friends.send(ann.proof.accountId, (await account(f, `p${i}`)).id, now(f))).toBe('sent');
      const last = await account(f, 'last');
      expect(await f.store.friends.send(ann.proof.accountId, last.id, now(f))).toBe('requests-limit');
      expect((await f.store.friends.list(ann.proof.accountId)).outgoing).toHaveLength(FRIEND_REQUESTS_OUT_MAX);
      // A withdrawn request frees its place.
      expect(await f.store.friends.withdraw(ann.proof.accountId, (await f.store.friends.list(ann.proof.accountId)).outgoing[0]!.player.publicId)).toBe('ok');
      expect(await f.store.friends.send(ann.proof.accountId, last.id, now(f))).toBe('sent');
    });

    it(`limits friends to ${FRIENDS_MAX} on both sides of a send and an accept`, async () => {
      const f = await make();
      const full = await account(f, 'full'), asker = await account(f, 'asker'), asked = await account(f, 'asked'), late = await account(f, 'late');
      expect(await f.store.friends.send(asker.proof.accountId, full.id, now(f))).toBe('sent');
      expect(await f.store.friends.send(full.proof.accountId, asked.id, now(f))).toBe('sent');
      for (let i = 0; i < FRIENDS_MAX; i++) {
        const p = await account(f, `f${i}`);
        expect(await f.store.friends.send(p.proof.accountId, full.id, now(f))).toBe('sent');
        expect(await f.store.friends.accept(full.proof.accountId, p.id, now(f)), `friend ${i}`).toBe('ok');
      }
      expect((await f.store.friends.list(full.proof.accountId)).friends).toHaveLength(FRIENDS_MAX);
      expect(await f.store.friends.accept(full.proof.accountId, asker.id, now(f))).toBe('friends-limit');
      expect(await f.store.friends.accept(asked.proof.accountId, full.id, now(f))).toBe('their-friends-limit');
      expect(await f.store.friends.send(late.proof.accountId, full.id, now(f))).toBe('their-friends-limit');
      expect(await f.store.friends.send(full.proof.accountId, late.id, now(f))).toBe('friends-limit');
      // Requests that meet are an accept too.
      expect(await f.store.friends.send(asked.proof.accountId, full.id, now(f))).toBe('their-friends-limit');
      expect(await names(f, asker)).toMatchObject({ friends: [], outgoing: ['full'] });
      expect(await names(f, asked)).toMatchObject({ friends: [], incoming: ['full'] });
    });

    it('tells the viewer how it stands: self, friend, outgoing, incoming, none; canRequest only for none with an entry', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid'), dan = await account(f, 'dan'), bare = await account(f, 'bare', { publish: false });
      const rel = (a: Seat, b: Seat) => f.store.friends.relation(a.proof.accountId, b.proof.accountId, now(f));
      await f.store.friends.send(ann.proof.accountId, ben.id, now(f));
      await f.store.friends.accept(ben.proof.accountId, ann.id, now(f));
      await f.store.friends.send(ann.proof.accountId, cid.id, now(f));
      expect(await rel(ann, ann)).toEqual({ relation: 'self', canRequest: false });
      expect(await rel(ann, ben)).toEqual({ relation: 'friend', canRequest: false, score: NO_SCORE });
      expect(await rel(ben, ann)).toEqual({ relation: 'friend', canRequest: false, score: NO_SCORE });
      expect(await rel(ann, cid)).toEqual({ relation: 'outgoing', canRequest: false });
      expect(await rel(cid, ann)).toEqual({ relation: 'incoming', canRequest: false });
      expect(await rel(ann, dan)).toEqual({ relation: 'none', canRequest: true });
      expect(await rel(bare, dan)).toEqual({ relation: 'none', canRequest: false });
    });

    it(`lists the newest ${FRIEND_REQUESTS_IN_LIST_MAX} incoming requests; an older one shows once a newer one is answered`, async () => {
      const f = await make();
      const me = await account(f, 'me');
      const senders: Seat[] = [];
      for (let i = 0; i <= FRIEND_REQUESTS_IN_LIST_MAX; i++) {
        f.advance(10);
        const p = await account(f, `s${i}`);
        expect(await f.store.friends.send(p.proof.accountId, me.id, now(f))).toBe('sent');
        senders.push(p);
      }
      const listed = (await f.store.friends.list(me.proof.accountId)).incoming;
      expect(listed).toHaveLength(FRIEND_REQUESTS_IN_LIST_MAX);
      expect(listed[0]!.player.name).toBe(`s${FRIEND_REQUESTS_IN_LIST_MAX}`);
      expect(listed.map(r => r.player.name)).not.toContain('s0');
      expect(await f.store.friends.decline(me.proof.accountId, senders[1]!.id, now(f))).toBe('ok');
      expect((await f.store.friends.list(me.proof.accountId)).incoming.at(-1)!.player.name).toBe('s0');
    });

    it('lists friends by name and requests newest first', async () => {
      const f = await make();
      const me = await account(f, 'me');
      for (const n of ['cora', 'abe', 'bob']) {
        const p = await account(f, n);
        await f.store.friends.send(p.proof.accountId, me.id, now(f));
        await f.store.friends.accept(me.proof.accountId, p.id, now(f));
      }
      for (const n of ['in1', 'in2']) { f.advance(10); await f.store.friends.send((await account(f, n)).proof.accountId, me.id, now(f)); }
      for (const n of ['out1', 'out2']) { f.advance(10); await f.store.friends.send(me.proof.accountId, (await account(f, n)).id, now(f)); }
      expect(await names(f, me)).toEqual({ friends: ['abe', 'bob', 'cora'], incoming: ['in2', 'in1'], outgoing: ['out2', 'out1'], allowRequests: true });
    });
    it('2329 scores each friend from both seats: settled online matches, an early ending as settled, matches before the friendship', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben'), cid = await account(f, 'cid'), dan = await account(f, 'dan');
      const [a, b, c, d] = [ann, ben, cid, dan].map(s => s.proof.accountId) as [string, string, string, string];
      const online = (id: string, seat0: string, seat1: string, winner: 0 | 1, more: Partial<SeedMatch> = {}) =>
        seeds.match(f, { id, seat0, seat1, mode: 'online', status: 'settled', winner, ...more });
      // Before the friendship: counts (maintainer decision 2026-12-10).
      await online('m1', a, b, 0);
      for (const [x, y] of [[ann, ben], [ann, cid]] as const) {
        await f.store.friends.send(x.proof.accountId, y.id, now(f));
        await f.store.friends.accept(y.proof.accountId, x.id, now(f));
      }
      await online('m2', b, a, 0, { ranked: true });
      await online('m3', a, b, 1, { ending: 'departure' });
      await online('m4', b, a, 1);
      await online('m5', a, b, 0);
      // Never counted: not settled, a bot match, a non-friend, a pair without the reader.
      await online('x-rejected', a, b, 0, { status: 'rejected' });
      await online('x-void', b, a, 1, { status: 'void' });
      await online('x-open', a, b, 0, { status: 'open' });
      await seeds.match(f, { id: 'x-playtest', seat0: a, seat1: b, mode: 'online', status: 'settled', winner: 0, playtest: true });
      await seeds.match(f, { id: 'x-playtest-2', seat0: b, seat1: a, mode: 'online', status: 'settled', winner: 0, playtest: true });
      await seeds.match(f, { id: 'x-bot', seat0: a, seat1: null, mode: 'bot', status: 'settled', winner: 0 });
      await online('x-dan', a, d, 0);
      await online('x-other', b, c, 0);
      const scores = async (s: Seat) => Object.fromEntries((await f.store.friends.list(s.proof.accountId)).friends.map(p => [p.name, p.score]));
      expect(await scores(ann)).toEqual({ ben: { won: 3, lost: 2 }, cid: NO_SCORE });
      expect(await scores(ben)).toEqual({ ann: { won: 2, lost: 3 } });
      expect(await scores(cid)).toEqual({ ann: NO_SCORE });
      expect(await f.store.friends.relation(a, b, now(f))).toEqual({ relation: 'friend', canRequest: false, score: { won: 3, lost: 2 } });
      expect(await f.store.friends.relation(b, a, now(f))).toEqual({ relation: 'friend', canRequest: false, score: { won: 2, lost: 3 } });
    });

    it('2329 gives no score to a player who is not a friend, also after a removal', async () => {
      const f = await make();
      const ann = await account(f, 'ann'), ben = await account(f, 'ben');
      const [a, b] = [ann.proof.accountId, ben.proof.accountId];
      await seeds.match(f, { id: 'm1', seat0: a, seat1: b, mode: 'online', status: 'settled', winner: 0 });
      expect(await f.store.friends.relation(a, b, now(f))).toEqual({ relation: 'none', canRequest: true });
      await f.store.friends.send(a, ben.id, now(f));
      expect(await f.store.friends.relation(a, b, now(f))).toEqual({ relation: 'outgoing', canRequest: false });
      await f.store.friends.accept(b, ann.id, now(f));
      expect(await f.store.friends.relation(a, b, now(f))).toEqual({ relation: 'friend', canRequest: false, score: { won: 1, lost: 0 } });
      expect(await f.store.friends.remove(a, ben.id)).toBe('ok');
      expect(await f.store.friends.relation(a, b, now(f))).toEqual({ relation: 'none', canRequest: true });
      expect((await f.store.friends.list(a)).friends).toEqual([]);
    });
  });
}

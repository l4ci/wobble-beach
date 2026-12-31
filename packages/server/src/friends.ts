import { FRIEND_DECLINE_COOLDOWN_MS, FRIEND_REQUESTS_IN_LIST_MAX, FRIEND_REQUESTS_OUT_MAX, FRIEND_SEARCH_RESULTS_MAX, FRIENDS_MAX, type BoardEntry, type FriendError, type FriendPlayer, type FriendRelation, type FriendSearchRow, type FriendsReply, type HeadToHead, visibilityOf } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import { storedVisibility } from './board-entry-store';
import { findable, foldName, nameRank, readFriendSearch, type FriendSearchForm } from './friend-search';
import type { LedgerBalance } from './ledger';
import { copyLook } from './look';

/**
 * Friends (#2326): requests and friendships between accounts, named by the target's public id (#2325). Every command acts for
 * the signed-in account `accountId` (the route has authenticated it) and answers a result or a `FriendError` refusal; nothing
 * of a refused command is kept. `now` is the server clock (epoch ms): it stamps requests and answers and decides the cooldown.
 *
 * The rules, in the order both stores check them (`sendRule`): a send to oneself is `self`; a target that is unknown, has no
 * published entry, is pending deletion or takes no requests is `not-found`, one reply for all; a sender without a published entry
 * is `no-entry`; then `already-friends`, `already-requested`; a request the target had sent the sender meets this one and both
 * become friends (`accepted`, limits as for an accept); then `cooldown` (the target declined this sender less than
 * `FRIEND_DECLINE_COOLDOWN_MS` ago), `requests-limit`, `friends-limit` / `their-friends-limit`. An accept checks the friends limit
 * of the actor (`friends-limit`) and the other side (`their-friends-limit`). An accepted or withdrawn request is gone; a declined
 * one stays for the cooldown, then `purgeDeclined` deletes it (#2485) unless a later request has replaced it already.
 */
export interface FriendsStore {
  /** The account's friends (by name, each with the score against them, #2329), open requests both ways (newest first; incoming the newest `FRIEND_REQUESTS_IN_LIST_MAX`) and its own switch; players without a published entry are left out. */
  list(accountId: string): Promise<FriendsReply>;
  send(accountId: string, publicId: string, now: number): Promise<'sent' | 'accepted' | FriendError>;
  accept(accountId: string, publicId: string, now: number): Promise<'ok' | FriendError>;
  decline(accountId: string, publicId: string, now: number): Promise<'ok' | FriendError>;
  withdraw(accountId: string, publicId: string): Promise<'ok' | FriendError>;
  remove(accountId: string, publicId: string): Promise<'ok' | FriendError>;
  /** The 'Allow friend requests' switch; a board entry row may exist before the first publish. */
  setAllowRequests(accountId: string, allow: boolean, now: number): Promise<void>;
  /** The 'Show my status to friends' switch (#2327), on by default; a board entry row may exist before the first publish. */
  setShowStatus(accountId: string, show: boolean, now: number): Promise<void>;
  /**
   * What the presence socket of `accountId` needs (#2327): its public id, its friends (account ids) and its switch. Null for an
   * account without a published, live entry: it has no presence (guests never reach here).
   */
  presence(accountId: string): Promise<{ publicId: string; friends: string[]; showStatus: boolean } | null>;
  /** The account ids of every friend of `accountId`, whatever its or their entries (#2327: presence after a friendship ended). */
  friendIds(accountId: string): Promise<string[]>;
  /** The account behind a public id, for a message to it (#3210); null without a published, live entry. */
  accountByPublicId(publicId: string): Promise<string | null>;
  /** The public ids of the accepted friends with a published, live entry, by account: one read for the whole list. */
  friendPublicIds(accountId: string): Promise<Map<string, string>>;
  /**
   * Of `accounts` those with a published, live entry (#2892): name and flag of the entry, the status switch, and whether each is a friend of
   * `viewer` now (null: a guest, who has none).
   */
  hosts(viewer: string | null, accounts: readonly string[]): Promise<ReadonlyMap<string, RoomHost>>;
  /** How `viewer` stands to `target` (account ids), whether it may send a request now and, only for a friend, the score (#2329). */
  relation(viewer: string, target: string, now: number): Promise<{ relation: FriendRelation; canRequest: boolean; score?: HeadToHead }>;
  /** The players the typed text `q` finds for `accountId` (#3067), best match first, at most `FRIEND_SEARCH_RESULTS_MAX`; the rule is `friend-search.ts`. */
  search(accountId: string, q: string): Promise<FriendSearchRow[]>;
  /**
   * Deletes every decline whose cooldown has ended at `now` (#2485) and answers how many; open requests stay. No rule reads such a
   * row: a send after the cooldown is the same with and without it.
   */
  purgeDeclined(now: number): Promise<number>;
}

/** What the list of tournament rooms reads of a host. */
export interface RoomHost { name: string; country: string; showStatus: boolean; friend: boolean }

/** What a send finds, read under the pair's lock: the facts `sendRule` decides on. */
export interface SendFacts {
  /** The target's account; null for an unknown public id. */
  target: string | null;
  /** The target is published, live and takes requests. */
  reachable: boolean;
  senderPublished: boolean;
  friends: boolean;
  ownOpen: boolean;
  theirOpen: boolean;
  /** When the target declined the sender's last request; null if it never did. */
  declinedAt: number | null;
  outgoing: number;
  senderFriends: number;
  targetFriends: number;
}

/** The decision of a send: a refusal, `meet` (the target's open request turns into a friendship) or `request`. */
export function sendRule(actor: string, f: SendFacts, now: number): FriendError | 'meet' | 'request' {
  if (f.target === actor) return 'self';
  if (f.target === null || !f.reachable) return 'not-found';
  if (!f.senderPublished) return 'no-entry';
  if (f.friends) return 'already-friends';
  if (f.ownOpen) return 'already-requested';
  const limit = friendsLimit(f.senderFriends, f.targetFriends);
  if (f.theirOpen) return limit ?? 'meet';
  if (inCooldown(f.declinedAt, now)) return 'cooldown';
  if (f.outgoing >= FRIEND_REQUESTS_OUT_MAX) return 'requests-limit';
  return limit ?? 'request';
}
/** The friends limit of a new friendship: the actor's first, then the other side's. */
export const friendsLimit = (actorFriends: number, otherFriends: number): FriendError | null =>
  actorFriends >= FRIENDS_MAX ? 'friends-limit' : otherFriends >= FRIENDS_MAX ? 'their-friends-limit' : null;
export const inCooldown = (declinedAt: number | null, now: number): boolean => declinedAt !== null && now - declinedAt < FRIEND_DECLINE_COOLDOWN_MS;
/** Whether `viewer` may send `target` a request now: `relation` none, the target takes requests, no cooldown, the viewer is published. */
export const canRequest = (relation: FriendRelation, targetAllows: boolean, declinedAt: number | null, viewerPublished: boolean, now: number): boolean =>
  relation === 'none' && targetAllows && !inCooldown(declinedAt, now) && viewerPublished;
/** The order of the friends list: by name (code units), then public id. */
export const byName = (a: FriendPlayer, b: FriendPlayer): number => a.name < b.name ? -1 : a.name > b.name ? 1 : a.publicId < b.publicId ? -1 : a.publicId > b.publicId ? 1 : 0;

/** What the memory friends store reads from its sibling memory stores. */
export interface MemoryFriendsSource {
  entries(): Iterable<[accountId: string, entry: BoardEntry, updatedAt: number, publicId: string]>;
  balance(accountId: string, profileId: string): Promise<LedgerBalance | null>;
  fenced(accountId: string): boolean;
  /** The account's player number; null while it has none. */
  number(accountId: string): number | null;
  /** The score of `accountId` against each of `others`; a pair that never played may be absent (`memoryMatchStore.headToHead`). */
  headToHead(accountId: string, others: readonly string[]): Map<string, HeadToHead>;
}

/** The score of a pair that never played. */
export const noScore = (): HeadToHead => ({ won: 0, lost: 0 });

interface Request { state: 'open' | 'declined'; at: number; answeredAt: number | null }

/** In-memory twin of `pgFriendsStore`. Every command runs to its end in one synchronous step after its reads, so two cannot interleave. */
export function memoryFriendsStore(source: MemoryFriendsSource): FriendsStore & { deleteAllForAccount(accountId: string): void } {
  const pairs = new Set<string>();
  /** `sender\0receiver` -> request. */
  const requests = new Map<string, Request>();
  /** Accounts that switched requests off; absent is on. */
  const noRequests = new Set<string>();
  /** Accounts that hide their status (#2327); absent is shown. */
  const hiddenStatus = new Set<string>();
  const pairKey = (a: string, b: string) => a < b ? `${a}\0${b}` : `${b}\0${a}`;
  const reqKey = (sender: string, receiver: string) => `${sender}\0${receiver}`;
  const entryOf = (accountId: string) => { for (const [id, entry, , publicId] of source.entries()) if (id === accountId) return { entry, publicId }; return null; };
  const byPublicId = (publicId: string): string | null => { for (const [id, , , p] of source.entries()) if (p === publicId) return id; return null; };
  const published = (accountId: string) => { const e = entryOf(accountId)?.entry; return !!e && e.name !== null && !source.fenced(accountId); };
  const friendsOf = (accountId: string): string[] => [...pairs].map(k => k.split('\0') as [string, string]).filter(p => p.includes(accountId)).map(([a, b]) => a === accountId ? b : a);
  const open = (sender: string, receiver: string) => requests.get(reqKey(sender, receiver))?.state === 'open';
  const outgoingOf = (accountId: string) => [...requests].filter(([k, r]) => r.state === 'open' && k.startsWith(`${accountId}\0`));
  const befriend = (a: string, b: string) => { pairs.add(pairKey(a, b)); requests.delete(reqKey(a, b)); requests.delete(reqKey(b, a)); };
  const player = async (accountId: string): Promise<FriendPlayer | null> => {
    const found = entryOf(accountId);
    // The row rule of `pgFriendsStore` (its PLAYER join) and of `send`: a published (named), live entry. Name, country and profile
    // id are set together (PostgreSQL: CHECK board_entries_published_together, migration 023; memory: `publish` writes all three).
    if (!found || !published(accountId)) return null;
    const { entry, publicId } = found;
    const xp = (await source.balance(accountId, entry.profileId!))?.xp ?? 0;
    return { publicId, name: entry.name!, country: entry.country!, level: levelFor(xp), look: copyLook(entry.look) };
  };
  const rows = async (ids: [string, number][]) => (await Promise.all(ids.map(async ([id, at]) => { const p = await player(id); return p && { player: p, at }; })))
    .filter(r => r !== null).sort((a, b) => b.at - a.at || (a.player.publicId < b.player.publicId ? -1 : 1));
  const relationOf = (viewer: string, target: string): FriendRelation =>
    viewer === target ? 'self' : pairs.has(pairKey(viewer, target)) ? 'friend' : open(viewer, target) ? 'outgoing' : open(target, viewer) ? 'incoming' : 'none';
  /** The target of an answer to a request: any account with that public id. */
  const other = (publicId: string) => byPublicId(publicId);
  return {
    async list(accountId) {
      const ids = friendsOf(accountId), scores = source.headToHead(accountId, ids);
      const friends = (await Promise.all(ids.map(async id => { const p = await player(id); return p && { ...p, score: scores.get(id) ?? noScore() }; })))
        .filter(p => p !== null).sort(byName);
      const incoming = [...requests].filter(([k, r]) => r.state === 'open' && k.endsWith(`\0${accountId}`)).map(([k, r]): [string, number] => [k.split('\0')[0]!, r.at]);
      const outgoing = outgoingOf(accountId).map(([k, r]): [string, number] => [k.split('\0')[1]!, r.at]);
      return { friends, incoming: (await rows(incoming)).slice(0, FRIEND_REQUESTS_IN_LIST_MAX), outgoing: await rows(outgoing), allowRequests: !noRequests.has(accountId), showStatus: !hiddenStatus.has(accountId) };
    },
    async send(actor, publicId, now) {
      const target = byPublicId(publicId);
      const t = target ?? '';
      const decided = sendRule(actor, {
        target, reachable: target !== null && published(t) && !noRequests.has(t), senderPublished: published(actor),
        friends: pairs.has(pairKey(actor, t)), ownOpen: open(actor, t), theirOpen: open(t, actor),
        declinedAt: requests.get(reqKey(actor, t))?.answeredAt ?? null, outgoing: outgoingOf(actor).length,
        senderFriends: friendsOf(actor).length, targetFriends: target === null ? 0 : friendsOf(t).length,
      }, now);
      if (decided === 'meet') { befriend(actor, t); return 'accepted'; }
      if (decided === 'request') { requests.set(reqKey(actor, t), { state: 'open', at: now, answeredAt: null }); return 'sent'; }
      return decided;
    },
    async accept(actor, publicId) {
      const sender = other(publicId);
      if (sender === null || !open(sender, actor)) return 'no-request';
      const limit = friendsLimit(friendsOf(actor).length, friendsOf(sender).length);
      if (limit) return limit;
      befriend(actor, sender);
      return 'ok';
    },
    async decline(actor, publicId, now) {
      const sender = other(publicId);
      if (sender === null || !open(sender, actor)) return 'no-request';
      const r = requests.get(reqKey(sender, actor))!;
      requests.set(reqKey(sender, actor), { ...r, state: 'declined', answeredAt: now });
      return 'ok';
    },
    async withdraw(actor, publicId) {
      const receiver = other(publicId);
      if (receiver === null || !open(actor, receiver)) return 'no-request';
      requests.delete(reqKey(actor, receiver));
      return 'ok';
    },
    async remove(actor, publicId) {
      const friend = other(publicId);
      if (friend === null || !pairs.delete(pairKey(actor, friend))) return 'no-request';
      return 'ok';
    },
    async setAllowRequests(accountId, allow) { if (allow) noRequests.delete(accountId); else noRequests.add(accountId); },
    async setShowStatus(accountId, show) { if (show) hiddenStatus.delete(accountId); else hiddenStatus.add(accountId); },
    async friendIds(accountId) { return friendsOf(accountId); },
    async presence(accountId) {
      const found = entryOf(accountId);
      if (!found || !published(accountId)) return null;
      return { publicId: found.publicId, friends: friendsOf(accountId), showStatus: !hiddenStatus.has(accountId) };
    },
    async accountByPublicId(publicId) {
      for (const [accountId, , , id] of source.entries()) if (id === publicId) return published(accountId) ? accountId : null;
      return null;
    },
    async friendPublicIds(accountId) {
      const friends = new Set(friendsOf(accountId));
      return new Map([...source.entries()].filter(([id]) => friends.has(id) && published(id)).map(([id, , , publicId]) => [id, publicId]));
    },
    async hosts(viewer, accounts) {
      return new Map(accounts.filter(published).map((id): [string, RoomHost] => {
        const { entry } = entryOf(id)!;
        return [id, { name: entry.name!, country: entry.country!, showStatus: !hiddenStatus.has(id), friend: viewer !== null && pairs.has(pairKey(viewer, id)) }];
      }));
    },
    async relation(viewer, target, now) {
      const relation = relationOf(viewer, target);
      const can = canRequest(relation, !noRequests.has(target), requests.get(reqKey(viewer, target))?.answeredAt ?? null, published(viewer), now);
      return relation === 'friend' ? { relation, canRequest: can, score: source.headToHead(viewer, [target]).get(target) ?? noScore() } : { relation, canRequest: can };
    },
    async search(viewer, q) {
      const search = readFriendSearch(q);
      if (!search) return [];
      const { tag } = search, wanted = search.name === null ? null : foldName(search.name), tagged = tag?.name ? foldName(tag.name) : null;
      const found: { id: string; relation: FriendSearchRow['relation']; rank: number; name: string; publicId: string }[] = [];
      for (const [id, entry, , publicId] of source.entries()) {
        const relation = relationOf(viewer, id);
        if (relation === 'self' || !published(id)) continue;
        const name = foldName(entry.name!), finds = (form: FriendSearchForm) => findable(form, relation, !noRequests.has(id), storedVisibility(visibilityOf(entry), entry.hidden));
        const hit = tag !== null && source.number(id) === tag.number && (tagged === null || name === tagged) && finds(tag.form);
        const rank = hit ? -1 : wanted !== null && finds('name') ? nameRank(name, wanted) : null;
        if (rank !== null) found.push({ id, relation, rank, name, publicId });
      }
      found.sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.publicId < b.publicId ? -1 : 1));
      return (await Promise.all(found.slice(0, FRIEND_SEARCH_RESULTS_MAX).map(async ({ id, relation }) => { const p = await player(id); return p && { player: p, relation }; }))).filter(r => r !== null);
    },
    async purgeDeclined(now) {
      let deleted = 0;
      for (const [k, r] of [...requests]) if (r.state === 'declined' && !inCooldown(r.answeredAt, now)) { requests.delete(k); deleted++; }
      return deleted;
    },
    deleteAllForAccount(accountId) {
      for (const k of [...pairs]) if (k.split('\0').includes(accountId)) pairs.delete(k);
      for (const k of [...requests.keys()]) if (k.split('\0').includes(accountId)) requests.delete(k);
      noRequests.delete(accountId);
      hiddenStatus.delete(accountId);
    },
  };
}

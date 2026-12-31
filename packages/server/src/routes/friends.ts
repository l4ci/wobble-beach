import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROUTES, isFriendRequestWrite, isFriendSearchRequest, isFriendSettingsWrite, isPublicId, type FriendError, type FriendPlayer, type FriendRefusal, type FriendRow, type FriendRequestReply, type FriendSearchReply, type FriendsReply } from '@wobble/shared';
import type { DepsOf } from '../app';
import { commandAdmission, type CommandBudget } from '../http/command-admission';
import { AuthError } from '../http/auth';
import { friendNumberBudget } from '../http/friend-number-budget';
import { holdsPlayerNumber } from '../friend-search';
import { copyLook } from '../look';
import type { Presence } from '../presence';
import type { Push } from '../push';

/** Per-account budgets of the friends routes (#2326): commands (send, answer, remove, switch) and list reads, in buckets of their own. */
export const FRIEND_COMMANDS_PER_MINUTE = 30, FRIEND_COMMANDS_PER_HOUR = 300;
export const FRIEND_READS_PER_MINUTE = 60, FRIEND_READS_PER_HOUR = 1200;
/** Searches of one account (#3067): enough for typing with a pause. Those with a player number count against `friendNumberBudget` too. */
export const FRIEND_SEARCHES_PER_MINUTE = 30, FRIEND_SEARCHES_PER_HOUR = 300;

/** The status of each refusal, as `FriendError` in the wire contract documents it. */
export const FRIEND_ERROR_STATUS: Record<FriendError, number> = {
  'not-found': 404, self: 400, 'already-friends': 409, 'already-requested': 409, cooldown: 409,
  'friends-limit': 409, 'their-friends-limit': 409, 'requests-limit': 409, 'no-request': 404, 'no-entry': 409,
};

const wirePlayer = (p: FriendPlayer): FriendPlayer => ({ publicId: p.publicId, name: p.name, country: p.country, level: p.level, look: copyLook(p.look) });
/** Field by field: only the contract's fields of a player row reach the reply, whatever the store row holds. */
const wire = (r: FriendsReply): FriendsReply => {
  const row = (x: FriendsReply['incoming'][number]) => ({ player: wirePlayer(x.player), at: x.at });
  const friend = (f: FriendRow): FriendRow => ({ ...wirePlayer(f), ...(f.score ? { score: { won: f.score.won, lost: f.score.lost } } : {}) });
  return { friends: r.friends.map(friend), incoming: r.incoming.map(row), outgoing: r.outgoing.map(row), allowRequests: r.allowRequests, showStatus: r.showStatus ?? true };
};

/**
 * Friends (#2326): the signed-in account's list, requests by public id and their answers, removal and the 'Allow friend
 * requests' switch. Every route runs `commandAdmission` first (no-store, session and device, one charge of its budget). A refusal
 * is `{ error }` with the status of `FRIEND_ERROR_STATUS`; a malformed body is 400 `invalid-friend-request`, a malformed id in the
 * path reads as no request (404 `no-request`) without a store call. The search (#3067) answers an empty list for every text that
 * finds nobody, and its text reaches no log (`quietErrors`).
 */
export function friendsRoutes(app: FastifyInstance, deps: DepsOf<'hashSecret', 'accounts' | 'friends' | 'push'>, deviceOf: (req: FastifyRequest) => Promise<string | null>, presence?: Presence, push?: Pick<Push, 'enabled' | 'plan'>): void {
  const store = deps.store.friends;
  /**
   * Over the presence socket (#2327, AC-6): the other player hears `event` and reads its list again; after a friendship began or
   * ended (`befriended`) the registry learns the actor's new friends, so both sides hear each other's state or stop hearing it.
   */
  const tell = async (actor: string, publicId: string, event: 'request' | 'friends-changed', befriended = false): Promise<void> => {
    if (!presence) return;
    // The friendships themselves, read without the entry filter: an actor without a live entry still ends the pair for both sides.
    if (befriended) presence.setFriends(actor, await store.friendIds(actor));
    presence.notify(publicId, event);
  };
  /** A message to a closed game (#3210): `type` from `actor` to the player with `publicId`. A failure never fails the request. */
  const message = async (actor: string, publicId: string, type: 'friend-request' | 'friend-accepted'): Promise<void> => {
    if (!push?.enabled) return;
    try {
      const to = await store.accountByPublicId(publicId);
      const name = to ? (await store.hosts(to, [actor])).get(actor)?.name : undefined;
      // The reply does not wait for the push service.
      if (to && name) void (await push.plan(to, { type, name, path: '/#push=friends' }, actor))?.();
    } catch { console.warn('push: friend message failed'); }
  };
  const admit = commandAdmission(app, deps, deviceOf);
  const command: CommandBudget = { family: 'f:c', perMinute: FRIEND_COMMANDS_PER_MINUTE, perHour: FRIEND_COMMANDS_PER_HOUR };
  const read: CommandBudget = { family: 'f:r', perMinute: FRIEND_READS_PER_MINUTE, perHour: FRIEND_READS_PER_HOUR };
  const search: CommandBudget = { family: 'f:s', perMinute: FRIEND_SEARCHES_PER_MINUTE, perHour: FRIEND_SEARCHES_PER_HOUR };
  const takeNumber = friendNumberBudget(deps.hashSecret);
  const options = { bodyLimit: 1024, config: { rateLimit: false as const, surface: 'board' as const } };
  const refuse = (reply: FastifyReply, error: FriendError) => reply.code(FRIEND_ERROR_STATUS[error]).send({ error } satisfies FriendRefusal);
  const done = (reply: FastifyReply, result: 'ok' | FriendError) => result === 'ok' ? reply.code(204).send() : refuse(reply, result);

  app.get(ROUTES.friendsRead.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, read);
    const list = wire(await store.list(proof.accountId));
    if (!push?.enabled || !list.friends.length) return list;
    const ids = await store.friendPublicIds(proof.accountId);
    const reachable = await deps.store.push.invitable([...ids.keys()]);
    const invitable = new Set([...reachable].map(id => ids.get(id)));
    return { ...list, friends: list.friends.map(f => ({ ...f, offlineInvite: invitable.has(f.publicId) })) };
  });
  app.post(ROUTES.friendSearch.path, { ...options, config: { ...options.config, quietErrors: true } }, async (req, reply) => {
    const { proof } = await admit(req, reply, search);
    if (!isFriendSearchRequest(req.body)) return reply.code(400).send({ error: 'invalid-friend-request' });
    if (holdsPlayerNumber(req.body.q) && !takeNumber(proof.accountId, req.ip, app.now())) throw new AuthError(429, 'rate-limit', { 'Retry-After': '60' });
    const players = await store.search(proof.accountId, req.body.q);
    return { players: players.map(r => ({ player: wirePlayer(r.player), relation: r.relation })) } satisfies FriendSearchReply;
  });
  app.post(ROUTES.friendRequestSend.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, command);
    if (!isFriendRequestWrite(req.body)) return reply.code(400).send({ error: 'invalid-friend-request' });
    const result = await store.send(proof.accountId, req.body.publicId, app.now());
    if (result !== 'sent' && result !== 'accepted') return refuse(reply, result);
    await tell(proof.accountId, req.body.publicId, result === 'sent' ? 'request' : 'friends-changed', result === 'accepted');
    await message(proof.accountId, req.body.publicId, result === 'sent' ? 'friend-request' : 'friend-accepted');
    return { result } satisfies FriendRequestReply;
  });
  /** A route on the pair (actor, `:publicId`). */
  /**
   * A route on the pair (actor, `:publicId`); a done command tells the other player (`befriended`: the friendship began or ended),
   * except a decline (`silent`): the requester is no friend and must not learn that the receiver is active.
   */
  const onPair = (action: (accountId: string, publicId: string) => Promise<'ok' | FriendError>, befriended: boolean, silent = false, type?: 'friend-accepted') => async (req: FastifyRequest<{ Params: { publicId: string } }>, reply: FastifyReply) => {
    const { proof } = await admit(req, reply, command);
    if (!isPublicId(req.params.publicId)) return refuse(reply, 'no-request');
    const result = await action(proof.accountId, req.params.publicId);
    if (result === 'ok' && !silent) await tell(proof.accountId, req.params.publicId, 'friends-changed', befriended);
    if (result === 'ok' && type) await message(proof.accountId, req.params.publicId, type);
    return done(reply, result);
  };
  app.post<{ Params: { publicId: string } }>(ROUTES.friendRequestAccept.path, options, onPair((a, p) => store.accept(a, p, app.now()), true, false, 'friend-accepted'));
  app.post<{ Params: { publicId: string } }>(ROUTES.friendRequestDecline.path, options, onPair((a, p) => store.decline(a, p, app.now()), false, true));
  app.delete<{ Params: { publicId: string } }>(ROUTES.friendRequestWithdraw.path, options, onPair((a, p) => store.withdraw(a, p), false));
  app.delete<{ Params: { publicId: string } }>(ROUTES.friendRemove.path, options, onPair((a, p) => store.remove(a, p), true));
  app.put(ROUTES.friendSettings.path, options, async (req, reply) => {
    const { proof } = await admit(req, reply, command);
    if (!isFriendSettingsWrite(req.body)) return reply.code(400).send({ error: 'invalid-friend-request' });
    await store.setAllowRequests(proof.accountId, req.body.allowRequests, app.now());
    return reply.code(204).send();
  });
}

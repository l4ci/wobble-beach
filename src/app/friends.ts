import { ROUTES, isFriendRefusal, type FriendMatch, type FriendsReply, type OwnPresence, type PresenceState } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from './account-request';
import { SIM_VERSION } from '../sim/version';
import type { FriendActionResult, FriendsUi, FriendsView } from '../ui/contracts/friends';

export interface FriendsDeps {
  /** The account API with the signed-in session; null without an account server (`off`). */
  api: AccountRequests | null;
  signedIn(): boolean;
  /** The view changed: the menu tile, the open friends list and the settings switch repaint. */
  changed(): void;
  now(): number;
  /** A friend request went out: a moment to offer messages (#3210). */
  requested?(): void;
}
export interface FriendsService extends FriendsUi {
  /** Forgets everything on an identity change; a reply still in flight is dropped. */
  connect(): void;
  /** A friend's state arrived over the presence socket (#2327). */
  setPresence(publicId: string, state: PresenceState): void;
  /** The match of a friend that this player can watch, or null (#2895). */
  setMatch(publicId: string, match: FriendMatch | null): void;
  /** The presence socket closed for good (hidden page, signed out): every friend reads offline until it reconnects. */
  clearPresence(): void;
  /** Own aggregate status from the authenticated presence socket; undefined when that socket ends. */
  setOwnPresence(value: OwnPresence | undefined): void;
}
/** The home menu reads the requests at most this often (#2326); the heartbeat and an opened list read them anyway. */
export const FRIENDS_POLL_MIN_MS = 60_000;

const OFFLINE: FriendActionResult = { ok: false, error: 'offline' };
/** The identity changed while the action ran: the answer belongs to nobody on screen now. */
const STALE: FriendActionResult = { ok: false, error: 'stale' };
const DONE: FriendActionResult = { ok: true, result: 'done' };

/**
 * Friends (#2326): the signed-in account's friends, open requests both ways and its 'Allow friend requests' switch, and the actions
 * on them. The server enforces every rule; a refusal comes back as its code (`FriendRefusal`), anything else unusable as `offline`.
 * After an action that went through, the lists are read again in the background. Never throws.
 */
export function createFriends(deps: FriendsDeps): FriendsService {
  /** Bumped only by `connect()`: an action started under another identity answers `stale` (#2578). A refresh does not bump it. */
  let epoch = 0;
  let generation = 0, status: FriendsView['status'] = 'loading', reply: FriendsReply | null = null;
  let reading: number | null = null, lastRead = -Infinity;
  const pending = new Set<string>();
  /** Friends' states by public id; offline ones are left out. */
  let presence: Record<string, PresenceState> = {};
  /** The match to watch of each friend, by public id. */
  let watch: Record<string, string> = {};
  let ownPresence: OwnPresence | undefined;
  /** When each entry's state last arrived (a counter): a read prunes only entries older than its own start. */
  const stamps = new Map<string, number>();
  let seq = 0;
  const without = (publicId: string): Record<string, string> => Object.fromEntries(Object.entries(watch).filter(([id]) => id !== publicId));
  const on = (): boolean => deps.api !== null && deps.signedIn();
  const set = (s: FriendsView['status'], r: FriendsReply | null): void => { status = s; reply = r; deps.changed(); };

  async function act(publicId: string | null, run: (api: AccountRequests) => Promise<AccountReply>, ok: (body: unknown) => FriendActionResult | null): Promise<FriendActionResult> {
    const api = deps.api;
    if (!api || !deps.signedIn()) return OFFLINE;
    const mine = epoch;
    if (publicId !== null) { pending.add(publicId); deps.changed(); }
    try {
      const res = await run(api);
      if (mine !== epoch) return STALE;
      if (res.kind === 'ok') {
        const result = ok(res.body);
        if (result) { void svc.refresh({ background: true }); return result; }
        return OFFLINE;
      }
      return res.kind === 'failed' && isFriendRefusal(res.body) ? { ok: false, error: res.body.error } : OFFLINE;
    } catch {
      return mine === epoch ? OFFLINE : STALE;
    } finally {
      if (mine === epoch && publicId !== null && pending.delete(publicId)) deps.changed();
    }
  }
  const noBody = (route: { method: string; path: string }) => (publicId: string) =>
    act(publicId, api => api.send(route, { params: { publicId }, errorBody: true }), () => DONE);

  const svc: FriendsService = {
    view: () => (on() ? { status, reply: reply && ownPresence ? { ...reply, showStatus: ownPresence.showStatus } : reply, pending: [...pending], presence, watch, ...(ownPresence ? { ownPresence } : {}) } : { status: 'off', reply: null, pending: [] }),
    async refresh(opts) {
      const api = deps.api, background = opts?.background === true;
      if (!api || !deps.signedIn() || (background && reading === generation)) return;
      const gen = ++generation, startSeq = seq;
      if (!background) set('loading', reply);
      reading = gen;
      try {
        const res = await api.send(ROUTES.friendsRead);
        if (gen !== generation) return;
        lastRead = deps.now();
        if (res.kind === 'ok' && ROUTES.friendsRead.res(res.body)) {
          // A friend who left the list keeps no state: a later re-friend must not show a stale one (#2327). A state that arrived
          // after this read started stays: the read may predate the friendship.
          const ids = new Set(res.body.friends.map(f => f.publicId));
          const keep = (id: string): boolean => ids.has(id) || (stamps.get(id) ?? 0) > startSeq;
          if (Object.keys(presence).some(id => !keep(id))) {
            presence = Object.fromEntries(Object.entries(presence).filter(([id]) => keep(id)));
            for (const id of [...stamps.keys()]) if (!(id in presence)) stamps.delete(id);
          }
          watch = Object.fromEntries(Object.entries(watch).filter(([id]) => keep(id)));
          set('ready', res.body);
        }
        else if (!background || reply === null) set('error', reply);
      } catch {
        if (gen === generation && (!background || reply === null)) set('error', reply);
      } finally {
        if (reading === gen) reading = null;
      }
    },
    poll() {
      if (!on() || reading === generation || deps.now() - lastRead < FRIENDS_POLL_MIN_MS) return;
      lastRead = deps.now();
      void svc.refresh({ background: true });
    },
    incoming: () => (on() ? reply?.incoming.length ?? 0 : 0),
    async search(q) {
      const api = deps.api, mine = epoch;
      if (!api || !deps.signedIn()) return { state: 'offline' };
      try {
        const res = await api.send(ROUTES.friendSearch, { body: { q } });
        if (mine !== epoch) return { state: 'stale' };
        if (res.kind === 'ok' && ROUTES.friendSearch.res(res.body)) return { state: 'found', players: res.body.players };
        return { state: res.kind === 'failed' && res.status === 429 ? 'limited' : 'offline' };
      } catch { return { state: mine === epoch ? 'offline' : 'stale' }; }
    },
    send: publicId => act(publicId, api => api.send(ROUTES.friendRequestSend, { body: { publicId }, errorBody: true }),
      body => (ROUTES.friendRequestSend.res(body) ? { ok: true, result: body.result } : null)).then(result => { if (result.ok) deps.requested?.(); return result; }),
    accept: noBody(ROUTES.friendRequestAccept),
    decline: noBody(ROUTES.friendRequestDecline),
    withdraw: noBody(ROUTES.friendRequestWithdraw),
    remove: noBody(ROUTES.friendRemove),
    setAllowRequests: allowRequests => act(null, api => api.send(ROUTES.friendSettings, { body: { allowRequests }, errorBody: true }), () => DONE),
    online: () => (on() ? reply?.friends.filter(f => presence[f.publicId] !== undefined).length ?? 0 : 0),
    setShowStatus: showStatus => act(null, api => api.send(ROUTES.presenceSettings, { body: { showStatus }, errorBody: true }), () => DONE),
    setPresence(publicId, state) {
      // An offline friend has no entry, so it needs no stamp either.
      if (state === 'offline') stamps.delete(publicId); else stamps.set(publicId, ++seq);
      if ((presence[publicId] ?? 'offline') === state) return;
      const next = { ...presence };
      if (state === 'offline') { delete next[publicId]; watch = without(publicId); } else next[publicId] = state;
      presence = next;
      deps.changed();
    },
    setMatch(publicId, match) {
      // A match of another version cannot be played here.
      const id = match?.sim === SIM_VERSION ? match.id : undefined;
      if (watch[publicId] === id) return;
      watch = id === undefined ? without(publicId) : { ...watch, [publicId]: id };
      deps.changed();
    },
    setOwnPresence(value) {
      if (value?.state === ownPresence?.state && value?.showStatus === ownPresence?.showStatus) return;
      ownPresence = value ? { state: value.state, showStatus: value.showStatus } : undefined;
      deps.changed();
    },
    clearPresence() {
      stamps.clear();
      if (Object.keys(presence).length === 0 && Object.keys(watch).length === 0 && ownPresence === undefined) return;
      presence = {}; watch = {}; ownPresence = undefined;
      deps.changed();
    },
    connect() {
      epoch++; generation++;
      reading = null; lastRead = -Infinity; pending.clear(); presence = {}; watch = {}; ownPresence = undefined; stamps.clear();
      set('loading', null);
    },
  };
  return svc;
}

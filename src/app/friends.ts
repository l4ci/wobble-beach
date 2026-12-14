import { ROUTES, isFriendRefusal, type FriendsReply } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from './account-request';
import type { FriendActionResult, FriendsUi, FriendsView } from '../ui/contracts/friends';

export interface FriendsDeps {
  /** The account API with the signed-in session; null without an account server (`off`). */
  api: AccountRequests | null;
  signedIn(): boolean;
  /** The view changed: the menu tile, the open friends list and the settings switch repaint. */
  changed(): void;
  now(): number;
}
export interface FriendsService extends FriendsUi {
  /** Forgets everything on an identity change; a reply still in flight is dropped. */
  connect(): void;
}
/** The home menu reads the requests at most this often (#2326); the heartbeat and an opened list read them anyway. */
export const FRIENDS_POLL_MIN_MS = 60_000;

const OFFLINE: FriendActionResult = { ok: false, error: 'offline' };
const DONE: FriendActionResult = { ok: true, result: 'done' };

/**
 * Friends (#2326): the signed-in account's friends, open requests both ways and its 'Allow friend requests' switch, and the actions
 * on them. The server enforces every rule; a refusal comes back as its code (`FriendRefusal`), anything else unusable as `offline`.
 * After an action that went through, the lists are read again in the background. Never throws.
 */
export function createFriends(deps: FriendsDeps): FriendsService {
  let generation = 0, status: FriendsView['status'] = 'loading', reply: FriendsReply | null = null;
  let reading: number | null = null, lastRead = -Infinity;
  const pending = new Set<string>();
  const on = (): boolean => deps.api !== null && deps.signedIn();
  const set = (s: FriendsView['status'], r: FriendsReply | null): void => { status = s; reply = r; deps.changed(); };

  async function act(publicId: string | null, run: (api: AccountRequests) => Promise<AccountReply>, ok: (body: unknown) => FriendActionResult | null): Promise<FriendActionResult> {
    const api = deps.api;
    if (!api || !deps.signedIn()) return OFFLINE;
    if (publicId !== null) { pending.add(publicId); deps.changed(); }
    try {
      const res = await run(api);
      if (res.kind === 'ok') {
        const result = ok(res.body);
        if (result) { void svc.refresh({ background: true }); return result; }
        return OFFLINE;
      }
      return res.kind === 'failed' && isFriendRefusal(res.body) ? { ok: false, error: res.body.error } : OFFLINE;
    } catch {
      return OFFLINE;
    } finally {
      if (publicId !== null && pending.delete(publicId)) deps.changed();
    }
  }
  const noBody = (route: { method: string; path: string }) => (publicId: string) =>
    act(publicId, api => api.send(route, { params: { publicId }, errorBody: true }), () => DONE);

  const svc: FriendsService = {
    view: () => (on() ? { status, reply, pending: [...pending] } : { status: 'off', reply: null, pending: [] }),
    async refresh(opts) {
      const api = deps.api, background = opts?.background === true;
      if (!api || !deps.signedIn() || (background && reading === generation)) return;
      const gen = ++generation;
      if (!background) set('loading', reply);
      reading = gen;
      try {
        const res = await api.send(ROUTES.friendsRead);
        if (gen !== generation) return;
        lastRead = deps.now();
        if (res.kind === 'ok' && ROUTES.friendsRead.res(res.body)) set('ready', res.body);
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
    send: publicId => act(publicId, api => api.send(ROUTES.friendRequestSend, { body: { publicId }, errorBody: true }),
      body => (ROUTES.friendRequestSend.res(body) ? { ok: true, result: body.result } : null)),
    accept: noBody(ROUTES.friendRequestAccept),
    decline: noBody(ROUTES.friendRequestDecline),
    withdraw: noBody(ROUTES.friendRequestWithdraw),
    remove: noBody(ROUTES.friendRemove),
    setAllowRequests: allowRequests => act(null, api => api.send(ROUTES.friendSettings, { body: { allowRequests }, errorBody: true }), () => DONE),
    connect() {
      generation++;
      reading = null; lastRead = -Infinity; pending.clear();
      set('loading', null);
    },
  };
  return svc;
}

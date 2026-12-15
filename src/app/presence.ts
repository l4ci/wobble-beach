import { ROUTES } from '@wobble/shared/protocol';
import type { PresenceSocket } from '../net/presence';
import type { AccountRequests } from './account-request';
import type { FriendsService } from './friends';

/** The first reconnect waits about this long; each failure doubles it up to `PRESENCE_BACKOFF_MAX_MS` (with jitter). */
export const PRESENCE_BACKOFF_MS = 1_000;
export const PRESENCE_BACKOFF_MAX_MS = 30_000;

export interface PresenceDeps {
  /** The account API with the signed-in session; null without an account server. */
  api: AccountRequests | null;
  signedIn(): boolean;
  visible(): boolean;
  /** Opens a presence socket to the server (`/api/presence`). */
  open(): PresenceSocket;
  friends: Pick<FriendsService, 'setPresence' | 'clearPresence' | 'refresh'>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  random(): number;
}

export interface PresenceService {
  /** Re-reads signed-in and visible: connects when both hold, closes otherwise (sign-out, identity change, hidden page). */
  update(): void;
  /** The identity changed: the old socket closes and, while wanted, one for the new account opens. */
  reset(): void;
  /** A match of any mode started (`true`) or ended; sent at once while connected, and again on every reconnect. */
  match(inMatch: boolean): void;
}

/**
 * The presence connection (#2327): while the player is signed in and the page is visible, one socket to the server, opened with a
 * single-use pass. Friends' states go to the friends service; a friends event reads the list again. A dropped socket reconnects with
 * exponential backoff; a hidden page closes it (the server keeps the status for its grace time, so a short switch shows nothing).
 * An account without a published board entry has no presence (409): it does not retry until the next `update`.
 */
export function createPresence(deps: PresenceDeps): PresenceService {
  let socket: PresenceSocket | null = null, timer: unknown = null, generation = 0, attempt = 0, inMatch = false, connecting = false;
  const wanted = (): boolean => deps.api !== null && deps.signedIn() && deps.visible();

  function stop(): void {
    generation++;
    if (timer !== null) { deps.clearTimeout(timer); timer = null; }
    const s = socket;
    socket = null; connecting = false; attempt = 0;
    s?.close();
    deps.friends.clearPresence();
  }
  function retry(gen: number): void {
    if (gen !== generation) return;
    connecting = false; socket = null;
    const delay = Math.min(PRESENCE_BACKOFF_MAX_MS, PRESENCE_BACKOFF_MS * 2 ** attempt) * (0.5 + deps.random() / 2);
    attempt++;
    timer = deps.setTimeout(() => { timer = null; if (gen === generation && wanted()) void connect(); }, delay);
  }
  async function connect(): Promise<void> {
    const api = deps.api, gen = generation;
    if (!api || connecting || socket) return;
    connecting = true;
    let pass: string;
    try {
      const res = await api.send(ROUTES.presencePass, { errorBody: true });
      if (gen !== generation) return;
      if (res.kind !== 'ok' || !ROUTES.presencePass.res(res.body)) {
        // Signed out, or no published entry (409): no presence until the next `update`; anything else retries.
        if (res.kind === 'signed-out' || res.kind === 'unauthorized' || (res.kind === 'failed' && res.status === 409)) { connecting = false; return; }
        retry(gen); return;
      }
      pass = res.body.pass;
    } catch {
      retry(gen); return;
    }
    connecting = false;
    const s = deps.open();
    socket = s;
    s.onOpen(() => {
      if (gen !== generation) return;
      attempt = 0;
      deps.friends.clearPresence();
      s.send({ t: 'hello', pass });
      if (inMatch) s.send({ t: 'state', state: 'match' });
    });
    s.onMessage(msg => {
      if (gen !== generation) return;
      if (msg.t === 'friend-state') deps.friends.setPresence(msg.publicId, msg.state);
      else void deps.friends.refresh({ background: true });
    });
    s.onClose(() => { if (gen === generation && socket === s) retry(gen); });
  }

  return {
    update() {
      if (!wanted()) { if (socket || timer !== null || connecting) stop(); return; }
      if (!socket && timer === null && !connecting) void connect();
    },
    reset() {
      stop();
      if (wanted()) void connect();
    },
    match(next) {
      if (next === inMatch) return;
      inMatch = next;
      socket?.send({ t: 'state', state: next ? 'match' : 'online' });
    },
  };
}

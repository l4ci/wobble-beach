import { ROUTES, type ChallengeClientMsg, type ChallengeServerMsg, type TourInviteClientMsg, type TourInviteServerMsg } from '@wobble/shared/protocol';
import type { PresenceSocket } from '../net/presence';
import type { AccountRequests } from './account-request';
import type { FriendsService } from './friends';
import type { KeyValueStore } from '../storage/kv-repository';
import { KEYS } from '../storage/keys';

/** The first reconnect waits about this long; each failure doubles it up to `PRESENCE_BACKOFF_MAX_MS` (with jitter). */
export const PRESENCE_BACKOFF_MS = 1_000;
export const PRESENCE_BACKOFF_MAX_MS = 30_000;
/**
 * Pass requests of one browser (all its tabs and reloads) in any 60 s. Every pass costs one request of the session budget
 * (60 per minute, shared with sync and the board), so presence that cannot connect never starves account sync; two devices
 * of one account also stay under the server's pass budget (`PRESENCE_PASSES_PER_MINUTE`, 10 per account).
 */
export const PRESENCE_PASSES_PER_MINUTE = 4;
const MINUTE_MS = 60_000;

/** What survives a reload: the recent pass requests, the failures in a row and the earliest next attempt. */
interface PassLog { sent: number[]; fails: number; next: number }
function readLog(kv: Pick<KeyValueStore, 'get'>, now: number): PassLog {
  try {
    const v = JSON.parse(kv.get(KEYS.presence) ?? 'null') as Partial<PassLog> | null;
    const sent = Array.isArray(v?.sent) ? v.sent.filter((t): t is number => typeof t === 'number' && t > now - MINUTE_MS && t <= now) : [];
    const fails = typeof v?.fails === 'number' && v.fails >= 0 ? Math.min(v.fails, 16) : 0;
    const next = typeof v?.next === 'number' && v.next <= now + 60 * MINUTE_MS ? v.next : 0;   // a later value is a changed clock
    return { sent, fails, next };
  } catch { return { sent: [], fails: 0, next: 0 }; }
}

export interface PresenceDeps {
  /** The account API with the signed-in session; null without an account server. */
  api: AccountRequests | null;
  signedIn(): boolean;
  visible(): boolean;
  /** The account's board entry is published; after a 409 (no entry) only its first publish asks for a pass again. */
  published(): boolean;
  /** Opens a presence socket to the server (`/api/presence`). */
  open(): PresenceSocket;
  friends: Pick<FriendsService, 'setPresence' | 'clearPresence' | 'refresh' | 'setOwnPresence' | 'setMatch'>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  random(): number;
  now(): number;
  /** Holds the pass log (`KEYS.presence`), so a reload neither restarts the backoff nor resets the per-minute cap. */
  kv: Pick<KeyValueStore, 'get' | 'set'>;
}

export interface PresenceService {
  /** Re-reads signed-in and visible: connects when both hold, closes otherwise (sign-out, identity change, hidden page). */
  update(): void;
  /** The identity changed: the old socket closes and, while wanted, one for the new account opens. */
  reset(): void;
  /** A match of any mode started (`true`) or ended; sent at once while connected, and again on every reconnect. */
  match(inMatch: boolean): void;
  /** This account plays on the seat `key` of a match that may be watched (#2895); sent like `match`, until that match ends. */
  watchSeat(key: string): void;
  /** Uses the authenticated presence socket; never opens an HTTP request. */
  sendChallenge(message: ChallengeClientMsg): boolean;
  /** Likewise for an invitation to a tournament (#2892); false as long as the server did not say that it knows them. */
  sendInvite(message: TourInviteClientMsg): boolean;
  /** Challenge messages and connection availability for the tab's challenge UI. */
  subscribe(observer: PresenceObserver): () => void;
}

export interface PresenceObserver {
  challenge(message: ChallengeServerMsg): void;
  connected(ready: boolean): void;
  /** Invitations to a tournament (#2892); `tour-invites` comes first on a server that knows them. */
  invite?(message: TourInviteServerMsg): void;
  /** What tells the server on its other connections who watches (#2895); null when the player signed out or the page hides. */
  watchPass?(pass: string | null): void;
}

/**
 * The presence connection (#2327): while the player is signed in and the page is visible, one socket to the server, opened with a
 * single-use pass. Friends' states go to the friends service; a friends event reads the list again. A dropped socket reconnects with
 * exponential backoff; a hidden page closes it (the server keeps the status for its grace time, so a short switch shows nothing).
 * An account without a published board entry has no presence (409): it does not retry until the next `update`.
 */
export function createPresence(deps: PresenceDeps): PresenceService {
  let socket: PresenceSocket | null = null, timer: unknown = null, generation = 0, inMatch = false, connecting = false;
  /** The seat of a match that may be watched. The server keeps it once it has it; one that does not know the message ends the connection. */
  let seat: { key: string; tries: number; heard: boolean } | null = null;
  let opened = false, passed = false, invites = false;
  const observers = new Set<PresenceObserver>();
  /** Twice at most, so such a server cannot keep this player from their friends for a whole match. */
  const nameSeat = (): void => { if (socket && opened && seat && !seat.heard && seat.tries < 2) { seat.tries++; socket.send({ t: 'watch-seat', key: seat.key }); } };
  const connection = (next: boolean): void => {
    if (opened === next) return;
    opened = next; invites = false;
    for (const observer of observers) observer.connected(next);
  };
  /** After a 409: whether the entry was published when the pass request began. Null: not refused. Cleared by an identity change or a first publish. */
  let refused: boolean | null = null;
  const wanted = (): boolean => deps.api !== null && deps.signedIn() && deps.visible();
  const save = (log: PassLog): void => { try { deps.kv.set(KEYS.presence, JSON.stringify(log)); } catch { /* storage full or off: this tab still backs off */ } };
  /** A refused account stays quiet until its entry turns published. */
  const blocked = (): boolean => {
    if (refused === null) return false;
    if (refused === false && deps.published()) { refused = null; return false; }
    return true;
  };
  function later(gen: number, delay: number): void {
    timer = deps.setTimeout(() => { timer = null; if (gen === generation && wanted()) void connect(); }, delay);
  }

  function stop(): void {
    generation++;
    connection(false);
    if (timer !== null) { deps.clearTimeout(timer); timer = null; }
    const s = socket;
    socket = null; connecting = false;
    s?.close();
    deps.friends.clearPresence();
    if (passed) { passed = false; for (const observer of observers) observer.watchPass?.(null); }
  }
  /** `atLeast`: the server's Retry-After of a refused pass (429, 503); the backoff never undercuts it. */
  function retry(gen: number, atLeast = 0): void {
    if (gen !== generation) return;
    connection(false);
    connecting = false; socket = null;
    deps.friends.setOwnPresence(undefined);
    const now = deps.now(), log = readLog(deps.kv, now);
    const delay = Math.max(atLeast, Math.min(PRESENCE_BACKOFF_MAX_MS, PRESENCE_BACKOFF_MS * 2 ** log.fails) * (0.5 + deps.random() / 2));
    save({ ...log, fails: log.fails + 1, next: now + delay });
    later(gen, delay);
  }
  async function connect(): Promise<void> {
    const api = deps.api, gen = generation;
    if (!api || connecting || socket || timer !== null || blocked()) return;
    const now = deps.now(), log = readLog(deps.kv, now);
    const due = Math.max(log.next, log.sent.length >= PRESENCE_PASSES_PER_MINUTE ? log.sent[0]! + MINUTE_MS : 0);
    if (due > now) { later(gen, due - now); return; }
    save({ ...log, sent: [...log.sent, now] });
    connecting = true;
    const publishedAtRequest = deps.published();
    let pass: string;
    try {
      const res = await api.send(ROUTES.presencePass, { errorBody: true });
      if (gen !== generation) return;
      if (res.kind !== 'ok' || !ROUTES.presencePass.res(res.body)) {
        // Signed out, or no published entry (409): no presence until a sign-in or the first publish; anything else retries.
        if (res.kind === 'failed' && res.status === 409) {
          refused = publishedAtRequest;
          connecting = false;
          // A first publish may have notified update while this request was still connecting. Consume it once;
          // connect keeps the existing pass budget/backoff, and its request starts published if this one did not.
          if (wanted() && !blocked()) void connect();
          return;
        }
        if (res.kind === 'signed-out' || res.kind === 'unauthorized' || refused !== null) { connecting = false; return; }
        retry(gen, res.kind === 'failed' ? res.retryAfterMs ?? 0 : 0); return;
      }
      pass = res.body.pass;
    } catch {
      retry(gen); return;
    }
    connecting = false;
    const s = deps.open();
    socket = s;
    s.onOpen(() => {
      if (gen !== generation || socket !== s) return;
      const log = readLog(deps.kv, deps.now());
      if (log.fails || log.next) save({ ...log, fails: 0, next: 0 });
      deps.friends.clearPresence();
      s.send({ t: 'hello', pass, team: true });
      if (inMatch) s.send({ t: 'state', state: 'match' });
      connection(true);
      nameSeat();
    });
    s.onMessage(msg => {
      if (gen !== generation || socket !== s) return;
      if (seat?.tries) seat.heard = true;
      if (msg.t === 'self-state') deps.friends.setOwnPresence(msg);
      else if (msg.t === 'friend-state') deps.friends.setPresence(msg.publicId, msg.state);
      else if (msg.t === 'request' || msg.t === 'friends-changed') void deps.friends.refresh({ background: true });
      else if (msg.t === 'friend-match') deps.friends.setMatch(msg.publicId, msg.match);
      else if (msg.t === 'watch-pass') { passed = true; for (const observer of observers) observer.watchPass?.(msg.pass); }
      else if (msg.t === 'tour-invites' || msg.t === 'tour-offer' || msg.t === 'tour-invite-error') {
        if (msg.t === 'tour-invites') invites = true;
        for (const observer of observers) observer.invite?.(msg);
      }
      else for (const observer of observers) observer.challenge(msg);
    });
    s.onClose(() => { if (gen === generation && socket === s) retry(gen); });
  }

  const sendOpen = (message: ChallengeClientMsg | TourInviteClientMsg): boolean => {
    if (!opened || !socket || !wanted()) return false;
    socket.send(message);
    return true;
  };
  return {
    sendChallenge: sendOpen,
    sendInvite: message => invites && sendOpen(message),
    subscribe(observer) {
      observers.add(observer);
      observer.connected(opened);
      return () => { observers.delete(observer); };
    },
    update() {
      if (!wanted()) { if (socket || timer !== null || connecting) stop(); return; }
      if (!socket && timer === null && !connecting) void connect();
    },
    reset() {
      stop();
      refused = null;
      if (wanted()) void connect();
    },
    watchSeat(key) { seat = { key, tries: 0, heard: false }; nameSeat(); },
    match(next) {
      if (next === inMatch) return;
      inMatch = next;
      if (!next) seat = null;
      socket?.send({ t: 'state', state: next ? 'match' : 'online' });
    },
  };
}

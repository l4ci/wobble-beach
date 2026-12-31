import type { RuleInputs } from '../../config/rules';
import { KEYS } from '../../storage/keys';
import type { KeyValueStore } from '../../storage/kv-repository';
import type { PushGate } from './gate';
import { parsePushTap, type PushTap } from './tap';

/** The pending invite of a tapped message arrives with the connection; this long after it, the invite is over. */
export const INVITE_GRACE_MS = 5_000;
/** Without a connection nothing is known about the invite, so after this time nothing is said. */
export const INVITE_WATCH_MS = 30_000;

/** How long the server keeps the waiting room of a host who can be told (#3210). */
export const PUSH_ROOM_MS = 10 * 60_000;
/** How often the time of the stored room is renewed while it waits. */
const ROOM_SEEN_MS = 10_000;
/** The answers that mean the room is gone; any other failure is tried again. */
const GONE: ReadonlySet<string> = new Set(['not-found', 'room-expired', 'closed']);

/** The room a host returns to; `at`: when this page last saw it waiting. */
export interface KeptRoom { code: string; seat: string; rules: RuleInputs; at: number }

export interface PushFlowDeps {
  kv: Pick<KeyValueStore, 'get' | 'set' | 'remove'>;
  conn(): { phase: string; error: string | null };
  /** The rules of the room on screen. */
  rules(): RuleInputs;
  visible(): boolean;
  resumeRoom(room: KeptRoom): void;
  roomGone(): void;
  push: Pick<PushGate, 'view' | 'subscribe' | 'hosting' | 'offer' | 'withdraw'>;
  /** The message that opened this page. */
  tap: PushTap | null;
  now(): number;
  /** The account is known. */
  ready(): boolean;
  signedIn(): boolean;
  /** No match runs: a tap may change the screen. */
  idle(): boolean;
  /** The code of the room this player opened and waits in; null otherwise. */
  hostedRoom(): string | null;
  seat(): string | null;
  /** An online room or match of this player is under way. */
  online(): boolean;
  friendsLoaded(): boolean;
  loadFriends(): void;
  /** A challenge dialog is up. */
  invited(): boolean;
  openFriends(): void;
  openLobby(): void;
  openTournament(room: string): void;
  inviteOver(): void;
}

export interface PushFlow {
  /** A message the service worker passed on to the open game. */
  tapped(url: string): void;
  connected(ready: boolean): void;
  /** The page is in front again. */
  shown(): void;
  step(): void;
}

/** What a tapped message opens (#3210), and the moment the player waits for a friend. */
export function createPushFlow(d: PushFlowDeps): PushFlow {
  let tap = d.tap, connected = false;
  let invite: { until: number; since: number | null } | null = null;
  let room: string | null = null, told: string | null = null;

  /** This page holds the stored room: it waits in it, or goes back to it. */
  let mine = false, retried = false, booted = false;
  const kept = (): KeptRoom | null => {
    try {
      const v = JSON.parse(d.kv.get(KEYS.pushRoom) ?? 'null') as Partial<KeptRoom> | null;
      return v && typeof v.code === 'string' && typeof v.seat === 'string' && typeof v.at === 'number' && typeof v.rules?.custom === 'object' ? v as KeptRoom : null;
    } catch { return null; }
  };
  const keep = (next: KeptRoom): void => { try { d.kv.set(KEYS.pushRoom, JSON.stringify(next)); } catch { /* no storage: nothing to return to */ } };
  const forget = (): void => { mine = false; try { d.kv.remove(KEYS.pushRoom); } catch { /* as above */ } };
  const gone = (): void => { forget(); d.roomGone(); };
  /** True: there was a room to speak of. */
  function goBack(): boolean {
    const stored = kept();
    if (!stored) return false;
    if (d.now() - stored.at > PUSH_ROOM_MS) { gone(); return true; }
    mine = true;
    d.resumeRoom(stored);
    return true;
  }
  /** Follows the stored room: renews it while it waits, drops it once it is used or left, returns after a lost connection. */
  function follow(hosted: string | null): void {
    const { phase, error } = d.conn();
    const stored = mine || hosted ? kept() : null;
    if (!stored) return;
    if (hosted === stored.code) { mine = true; if (d.now() - stored.at >= ROOM_SEEN_MS) keep({ ...stored, at: d.now() }); return; }
    if (!mine) return;
    if (phase === 'idle' || phase === 'found') { forget(); return; }
    if (phase !== 'failed') return;
    if (error && GONE.has(error)) { d.roomGone(); forget(); return; }
    if (!retried && d.visible() && d.idle()) { retried = true; goBack(); }
  }

  /** The server learns the room once, as soon as this device takes messages. */
  function tell(): void {
    if (!room || told === room || d.push.view().state !== 'on') return;
    const seat = d.seat();
    if (!seat) return;
    const code = told = room;
    void d.push.hosting(seat).then(ok => {
      if (!ok || room !== code) return;
      mine = true;
      keep({ code, seat, rules: d.rules(), at: d.now() });
    });
  }
  d.push.subscribe(tell);

  function open(next: PushTap): void {
    switch (next.to) {
      case 'friends': d.openFriends(); return;
      case 'tournament': d.openTournament(next.room); return;
      // The room of this player is already on screen, or the return to it is offered by the game itself.
      case 'ready': if (!d.online() && !goBack()) d.openLobby(); return;
      case 'invite': d.loadFriends(); invite = { until: d.now() + INVITE_WATCH_MS, since: null };
    }
  }
  function watch(): void {
    if (!invite) return;
    if (d.invited() || !d.signedIn() || !d.idle()) { invite = null; return; }
    if (!connected || !d.friendsLoaded()) { if (d.now() > invite.until) invite = null; return; }
    invite.since ??= d.now();
    if (d.now() - invite.since >= INVITE_GRACE_MS) { invite = null; d.inviteOver(); }
  }
  return {
    tapped(url) {
      // During a match nothing moves: the message is old by then.
      const next = parsePushTap(url.replace(/^\//, ''));
      if (next) tap = next;
    },
    connected: ready => { connected = ready; },
    shown: () => { retried = false; },
    step() {
      if (d.ready()) {
        const next = tap, first = !booted;
        tap = null; booted = true;
        if (next && d.idle()) open(next);
        // A start of the game without another wish goes back to the room that waits for this player.
        else if (!next && first && d.idle() && !d.online()) goBack();
      }
      watch();
      const hosted = d.hostedRoom();
      follow(hosted);
      if (hosted === room) { tell(); return; }
      room = hosted;
      if (!hosted) { told = null; d.push.withdraw('waiting'); return; }
      void d.push.offer('waiting');
      tell();
    },
  };
}

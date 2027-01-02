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
export const ROOM_BEAT_MS = 10_000;
/** A page that renewed the room this recently still waits in it. Wide, because a hidden page runs its timers about once a minute. */
export const BEAT_STALE_MS = 90_000;
/** The server's answers that the room is gone; every other failure keeps it. */
const GONE: ReadonlySet<string> = new Set(['not-found', 'room-expired']);

/**
 * The room a host returns to. `at`: when it was last seen waiting. `beat`: the same, but 0 once that page was closed, so
 * that another page can tell whether somebody still waits there.
 */
export interface KeptRoom { code: string; seat: string; rules: RuleInputs; account: string; at: number; beat: number }

export interface PushFlowDeps {
  kv: Pick<KeyValueStore, 'get' | 'set' | 'remove'>;
  conn(): { phase: string; error: string | null };
  /** The rules of the room on screen. */
  rules(): RuleInputs;
  visible(): boolean;
  resumeRoom(room: KeptRoom): void;
  roomGone(): void;
  /** The signed-in account; null without a session. */
  account(): string | null;
  /** The player has not opened or touched anything yet. */
  untouched(): boolean;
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
  openGoals(): void;
  /** The wardrobe on the tab of the running season. */
  openSeason(): void;
  openNews(): void;
  /** The PLAY panel on its Playtest tab. */
  openPlaytest(): void;
  inviteOver(): void;
}

export interface PushFlow {
  /** A message the service worker passed on to the open game. */
  tapped(url: string): void;
  connected(ready: boolean): void;
  /** The page is in front again. */
  shown(): void;
  /** Every `ROOM_BEAT_MS`, also while the page is hidden: says that this page still waits in the stored room. */
  beat(): void;
  /** The page is going away. */
  left(): void;
  step(): void;
}

/** What a tapped message opens (#3210), and the moment the player waits for a friend. */
export function createPushFlow(d: PushFlowDeps): PushFlow {
  let tap = d.tap, connected = false;
  let invite: { until: number; since: number | null } | null = null;
  let room: string | null = null, told: string | null = null;

  /** This page holds the stored room: it waits in it, or goes back to it. */
  let mine = false, retried = false, booted = false, tapped = false;
  const kept = (): KeptRoom | null => {
    try {
      const v = JSON.parse(d.kv.get(KEYS.pushRoom) ?? 'null') as Partial<KeptRoom> | null;
      return v && typeof v.code === 'string' && typeof v.seat === 'string' && typeof v.at === 'number' && typeof v.account === 'string' && typeof v.rules?.custom === 'object' ? v as KeptRoom : null;
    } catch { return null; }
  };
  const keep = (next: KeptRoom): void => { try { d.kv.set(KEYS.pushRoom, JSON.stringify(next)); } catch { /* no storage: nothing to return to */ } };
  const forget = (): void => { mine = false; try { d.kv.remove(KEYS.pushRoom); } catch { /* as above */ } };
  /** True: the tap or the start is answered. Only a tap is told that the room is gone. */
  function goBack(why: 'tap' | 'start' | 'lost'): boolean {
    const stored = kept(), me = d.account();
    if (!stored || !me) return false;
    if (stored.account !== me) { forget(); return false; }
    if (d.now() - stored.at > PUSH_ROOM_MS) { forget(); if (why === 'tap') d.roomGone(); return why === 'tap'; }
    // Another page waits there and keeps the room; a tap is the player's own wish to have it here.
    if (why === 'start' && stored.beat > 0 && d.now() - stored.beat < BEAT_STALE_MS) return false;
    mine = true;
    if (why !== 'lost') tapped = why === 'tap';
    d.resumeRoom(stored);
    return true;
  }
  const renew = (stored: KeptRoom): void => keep({ ...stored, at: d.now(), beat: d.now() });
  /** Follows the stored room: drops it once it is used or left, returns after a lost connection. */
  function follow(hosted: string | null): void {
    const { phase, error } = d.conn();
    const stored = mine || hosted ? kept() : null;
    if (!stored) return;
    if (hosted === stored.code) { if (!mine) { mine = true; renew(stored); } return; }
    if (!mine) return;
    if (phase === 'idle' || phase === 'found') { forget(); return; }
    if (phase !== 'failed') return;
    // Another page took the room over: it is theirs now, and so is the stored room.
    if (error === 'replaced') { mine = false; return; }
    if (error && GONE.has(error)) { forget(); if (tapped) d.roomGone(); return; }
    if (!retried && d.visible() && d.idle()) { retried = true; goBack('lost'); }
  }
  const waiting = (): KeptRoom | null => {
    const stored = mine ? kept() : null;
    return stored && d.hostedRoom() === stored.code ? stored : null;
  };

  /** The server learns the room once, as soon as this device takes messages. */
  function tell(): void {
    if (!room || told === room || d.push.view().state !== 'on') return;
    const seat = d.seat();
    if (!seat) return;
    const code = told = room;
    void d.push.hosting(seat).then(ok => {
      if (!ok || room !== code) return;
      mine = true;
      const account = d.account();
      if (account) keep({ code, seat, rules: d.rules(), account, at: d.now(), beat: d.now() });
    });
  }
  d.push.subscribe(tell);

  function open(next: PushTap): void {
    switch (next.to) {
      case 'friends': d.openFriends(); return;
      case 'goals': d.openGoals(); return;
      case 'season': d.openSeason(); return;
      case 'news': d.openNews(); return;
      case 'playtest': d.openPlaytest(); return;
      case 'tournament': d.openTournament(next.room); return;
      // The room of this player is already on screen, or the return to it is offered by the game itself.
      case 'ready': if (!d.online() && !goBack('tap')) d.openLobby(); return;
      case 'invite': d.loadFriends(); invite = { until: d.now() + INVITE_WATCH_MS, since: null }; return;
      default: next satisfies never;   // a new place needs its case here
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
    beat: () => { const stored = waiting(); if (stored) renew(stored); },
    left: () => { const stored = waiting(); if (stored) keep({ ...stored, at: d.now(), beat: 0 }); },
    step() {
      if (d.ready()) {
        const next = tap, first = !booted;
        tap = null; booted = true;
        if (next && d.idle()) open(next);
        // A start of the game without another wish goes back to the room that waits for this player.
        else if (!next && first && d.idle() && !d.online() && d.untouched()) goBack('start');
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

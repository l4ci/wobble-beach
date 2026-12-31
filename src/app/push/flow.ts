import type { PushGate } from './gate';
import { parsePushTap, type PushTap } from './tap';

/** The pending invite of a tapped message arrives with the connection; this long after it, the invite is over. */
export const INVITE_GRACE_MS = 5_000;
/** Without a connection nothing is known about the invite, so after this time nothing is said. */
export const INVITE_WATCH_MS = 30_000;

export interface PushFlowDeps {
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
  step(): void;
}

/** What a tapped message opens (#3210), and the moment the player waits for a friend. */
export function createPushFlow(d: PushFlowDeps): PushFlow {
  let tap = d.tap, connected = false;
  let invite: { until: number; since: number | null } | null = null;
  let room: string | null = null, told: string | null = null;

  /** The server learns the room once, as soon as this device takes messages. */
  function tell(): void {
    if (!room || told === room || d.push.view().state !== 'on') return;
    const seat = d.seat();
    if (!seat) return;
    told = room;
    d.push.hosting(seat);
  }
  d.push.subscribe(tell);

  function open(next: PushTap): void {
    switch (next.to) {
      case 'friends': d.openFriends(); return;
      case 'tournament': d.openTournament(next.room); return;
      // The room of this player is already on screen, or the return to it is offered by the game itself.
      case 'ready': if (!d.online()) d.openLobby(); return;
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
    step() {
      if (tap && d.ready()) {
        const next = tap;
        tap = null;
        if (d.idle()) open(next);
      }
      watch();
      const hosted = d.hostedRoom();
      if (hosted === room) return;
      room = hosted;
      if (!hosted) { told = null; d.push.withdraw('waiting'); return; }
      void d.push.offer('waiting');
      tell();
    },
  };
}

import { randomBytes } from 'node:crypto';
import { createChallenges, type ChallengeAway, type ChallengeCheck } from './challenges';
import type { Rooms } from './rooms';
import { createTournamentInvites, type TourInviteCheck } from './tournament-invites';
import type { TournamentRooms } from './tournament-rooms';
import type { ChallengeClientMsg, FriendMatch, PresenceEvent, PresenceServerMsg, PresenceState, TourInviteClientMsg } from '@wobble/shared';
import { createFixedWindow } from './fixed-window';

/** How long an account stays as it was after its last socket closed, so a reload does not flicker to offline (AC-3). */
export const PRESENCE_GRACE_MS = 15_000;
/** Reported state changes one account may make per minute; more are dropped. */
export const PRESENCE_CHANGES_PER_MINUTE = 20;
/** How long a presence pass lives: the client opens the socket right after it takes one. */
export const PRESENCE_PASS_TTL_MS = 60_000;

/** What the presence route knows of an account when its socket connects. `friends` are account ids. */
export interface PresenceAccount {
  accountId: string;
  publicId: string;
  friends: readonly string[];
  /** 'Show my status to friends'; off reads as offline to everyone. */
  showStatus: boolean;
}

/** One open presence socket of an account. */
export interface PresenceConnection {
  send(msg: PresenceServerMsg): void;
  /** Ends the socket (account deletion); absent in tests that only read messages. */
  close?(): void;
  /** What its `hello` said: this tab reads an invitation to two against two (#3248). */
  team?: boolean;
}

export interface PresenceOptions {
  now(): number;
  rooms?: Pick<Rooms, 'reserveChallenge' | 'hasChallengeReservation' | 'challengeHeld'>;
  /** The rooms a host may invite friends to (#2892). */
  tours?: Pick<TournamentRooms, 'invitable' | 'seated'>;
  graceMs?: number;
  changesPerMinute?: number;
  /** The match of each account that its friends may watch (#2895). Read with each `sweep`. */
  matches?(): ReadonlyMap<string, FriendMatch>;
}

/**
 * The presence registry (#2327): per account in memory, offline, online or in a match, sent to that account's connected
 * friends only. Several sockets of one account count as one. An account turns offline `graceMs` after its last socket closed,
 * at the next `sweep`. Synchronous and clock-injected; the route owns the sockets, the store reads and the sweep timer.
 */
export interface Presence {
  /** Charge an attempt and capture an action for authoritative store validation; completion rechecks live state. */
  prepareChallenge(accountId: string, conn: PresenceConnection, msg: ChallengeClientMsg, away?: ChallengeAway, charged?: boolean): ChallengeCheck | null;
  /** Charges one invite against the limit of the account; false, and `conn` is told so, when it is used up. */
  chargeInvite(accountId: string, conn: PresenceConnection): boolean;
  /** The account has the game open and visible: a hidden page closes its socket. */
  watching(accountId: string): boolean;
  /** The account is in a match. */
  inMatch(accountId: string): boolean;
  /** The connected account behind a public id. */
  accountOf(publicId: string): string | undefined;
  /** Synchronous registry seam for already-authorized callers; network input uses prepareChallenge. */
  challenge(accountId: string, conn: PresenceConnection, msg: ChallengeClientMsg): void;
  /** Likewise for an invitation to a tournament room or its refusal (#2892). */
  prepareTourInvite(accountId: string, conn: PresenceConnection, msg: TourInviteClientMsg): TourInviteCheck | null;
  /** A socket of `account` opened: it hears the states of its friends, and its friends hear it turn online. */
  connect(account: PresenceAccount, conn: PresenceConnection): void;
  /** A socket closed; the account turns offline only after the grace time, counted from `at` (default: now). */
  disconnect(accountId: string, conn: PresenceConnection, at?: number): void;
  /** The socket `conn` reports a match start (`match`) or end (`online`). False when the change was dropped by the limit. */
  report(accountId: string, conn: PresenceConnection, state: Exclude<PresenceState, 'offline'>): boolean;
  /** The 'Show my status to friends' switch changed. */
  setShowStatus(accountId: string, show: boolean): void;
  /**
   * The friends of `accountId` (account ids) after a friendship began or ended. Both sides are updated, whichever of them is
   * connected, and each hears the other's state (a new friend) or nothing more (a removed one).
   */
  setFriends(accountId: string, friends: readonly string[]): void;
  /** Sends a friends event to every socket of the connected account with public id `publicId`; nothing when it is not connected. */
  notify(publicId: string, event: PresenceEvent): void;
  /** The state as a friend sees it: `offline` for a hidden or absent account. */
  stateOf(accountId: string): PresenceState;
  /** How many friends of the connected account `accountId` are online or in a match. */
  friendsOnline(accountId: string): number;
  /** How many sockets `accountId` has open. */
  connections(accountId: string): number;
  /** Turns accounts offline whose grace time is over, and tells friends of a match they may watch, or that it is over. */
  sweep(): void;
  /** How many declined-challenger pauses are held (a test reads it to prove they expire). */
  challengePauses(): number;
  /** Likewise what is held for invitations: accounts with send times, and pauses. */
  tourInvitesHeld(): number;
  /** The account is gone (deletion): its friends see it offline at once, its sockets close and no friend set keeps it. */
  drop(accountId: string): void;
}

interface Entry {
  publicId: string;
  friends: Set<string>;
  showStatus: boolean;
  /** Each open socket and what it last reported. */
  conns: Map<PresenceConnection, Exclude<PresenceState, 'offline'>>;
  /** The state while no socket is open (the grace time): what the last socket left. */
  held: Exclude<PresenceState, 'offline'>;
  /** When the last socket closed; null while one is open. */
  closedAt: number | null;
  /** What the friends were last sent. */
  shown: PresenceState;
  /** Likewise the match they may watch; a friend who hears `offline` forgets it. */
  match: FriendMatch | null;
}

export function createPresence({ now, rooms, tours, matches = () => new Map(), graceMs = PRESENCE_GRACE_MS, changesPerMinute = PRESENCE_CHANGES_PER_MINUTE }: PresenceOptions): Presence {
  const entries = new Map<string, Entry>();
  const byPublic = new Map<string, string>();
  const changes = createFixedWindow(now, 60_000, { messages: changesPerMinute, bytes: Infinity }, false);

  /** The account's own state, before the switch: `match` if any socket is in a match. */
  const raw = (e: Entry): Exclude<PresenceState, 'offline'> => {
    if (e.conns.size === 0) return e.held;
    for (const s of e.conns.values()) if (s === 'match') return 'match';
    return 'online';
  };
  const visible = (e: Entry): PresenceState => e.showStatus ? raw(e) : 'offline';
  const sendTo = (accountId: string, msg: PresenceServerMsg): void => { for (const c of entries.get(accountId)?.conns.keys() ?? []) c.send(msg); };
  /** Own account status reaches all its sockets, including hidden status and aggregate match changes. */
  const publishOwn = (e: Entry, state: PresenceState = raw(e)): void => {
    for (const c of e.conns.keys()) c.send({ t: 'self-state', state, showStatus: e.showStatus });
  };
  /** Sends the account's state to its connected friends when it differs from what they were last sent. */
  const publish = (e: Entry, state: PresenceState = visible(e)): void => {
    if (state === e.shown) return;
    e.shown = state;
    const msg: PresenceServerMsg = { t: 'friend-state', publicId: e.publicId, state };
    for (const f of e.friends) sendTo(f, msg);
    if (state === 'offline') e.match = null;
  };
  /** Tells the friends which match they may watch, when it is another than before. A new match counts against the limit of changes; one over it waits for a later sweep. */
  const publishMatch = (accountId: string, e: Entry, match: FriendMatch | null): void => {
    if (e.shown === 'offline' || match?.id === e.match?.id || (match && !changes.take(`match:${accountId}`, 0))) return;
    e.match = match;
    for (const f of e.friends) sendTo(f, matchMsg(e));
  };
  const matchMsg = (e: Entry): PresenceServerMsg => ({ t: 'friend-match', publicId: e.publicId, match: e.match });
  const stateOf = (accountId: string): PresenceState => { const e = entries.get(accountId); return e ? visible(e) : 'offline'; };

  const challenges = createChallenges({
    now, newId: () => randomBytes(16).toString('base64url'),
    rooms: rooms ?? { reserveChallenge: () => ({ error: 'bad-request' }), hasChallengeReservation: () => false, challengeHeld: () => false },
    account: publicId => byPublic.get(publicId),
    peer: id => { const e = entries.get(id); return e ? { publicId: e.publicId, connections: [...e.conns.keys()] } : undefined; },
    eligible: (a, b, away) => {
      const x = entries.get(a), y = entries.get(b);
      // A friend who was sent a message may be gone; the store has already said that the two are friends and show their status.
      if (away && !y?.conns.size) {
        if (!x || !x.showStatus || y?.showStatus === false) return 'unavailable';
        if (!x.conns.size) return 'offline';
        if (!x.friends.has(b)) return 'unavailable';
        return raw(x) === 'match' ? 'busy' : undefined;
      }
      if (!x || !y || !x.showStatus || !y.showStatus) return 'unavailable';
      if (!x.conns.size || !y.conns.size) return 'offline';
      if (!x.friends.has(b) || !y.friends.has(a)) return 'unavailable';
      if (raw(x) === 'match' || raw(y) === 'match') return 'busy';
      return undefined;
    },
  });

  const invites = createTournamentInvites({
    now, room: (token, host) => tours?.invitable(token, host) ?? null, seated: id => tours?.seated(id) ?? false,
    account: publicId => byPublic.get(publicId),
    peer: id => { const e = entries.get(id); return e ? { publicId: e.publicId, connections: [...e.conns.keys()], friends: e.friends, state: visible(e) } : undefined; },
  });

  return {
    prepareTourInvite: (accountId, conn, msg) => invites.prepare(accountId, conn, msg),
    tourInvitesHeld: () => invites.held(),
    prepareChallenge: (accountId, conn, msg, away, charged) => challenges.prepare(accountId, conn, msg, away, charged),
    chargeInvite: (accountId, conn) => challenges.charge(accountId, conn),
    watching: accountId => (entries.get(accountId)?.conns.size ?? 0) > 0,
    inMatch: accountId => { const e = entries.get(accountId); return !!e && raw(e) === 'match'; },
    accountOf: publicId => byPublic.get(publicId),
    challenge: (accountId, conn, msg) => challenges.message(accountId, conn, msg),
    challengePauses: () => challenges.pairPauses(),
    connect(account, conn) {
      let e = entries.get(account.accountId);
      if (!e) {
        e = { publicId: account.publicId, friends: new Set(), showStatus: account.showStatus, conns: new Map(), held: 'online', closedAt: null, shown: 'offline', match: null };
        entries.set(account.accountId, e);
      }
      byPublic.set(account.publicId, account.accountId);
      e.friends = new Set(account.friends);
      e.showStatus = account.showStatus;
      e.closedAt = null;
      e.conns.set(conn, 'online');
      publishOwn(e);
      for (const f of e.friends) {
        const s = stateOf(f), other = entries.get(f);
        if (s !== 'offline' && other) conn.send({ t: 'friend-state', publicId: other.publicId, state: s });
        if (s !== 'offline' && other?.match) conn.send(matchMsg(other));
      }
      publish(e);
      challenges.recheck();
      challenges.arrived(account.accountId, conn);
    },
    disconnect(accountId, conn, at = now()) {
      const e = entries.get(accountId);
      if (!e || !e.conns.has(conn)) return;
      if (e.conns.size === 1) { e.held = e.conns.get(conn)!; e.closedAt = at; }
      e.conns.delete(conn);
      challenges.invalidate(accountId, 'offline', conn);
      publishOwn(e);
      publish(e);
    },
    report(accountId, conn, state) {
      const e = entries.get(accountId);
      if (!e || !e.conns.has(conn) || e.conns.get(conn) === state) return true;
      if (!changes.take(accountId, 0)) return false;
      e.conns.set(conn, state);
      if (state === 'match') { challenges.enterMatch(accountId); challenges.invalidate(accountId, 'busy'); }
      publishOwn(e);
      publish(e);
      return true;
    },
    setShowStatus(accountId, show) {
      const e = entries.get(accountId);
      if (!e) return;
      e.showStatus = show;
      if (!show) challenges.invalidate(accountId, 'unavailable');
      publishOwn(e);
      publish(e);
    },
    setFriends(accountId, friends) {
      const next = new Set(friends);
      const e = entries.get(accountId);
      const before = e ? e.friends : new Set<string>();
      for (const [id, other] of entries) {
        if (id === accountId) continue;
        const is = next.has(id), was = other.friends.has(accountId) || before.has(id);
        if (is) other.friends.add(accountId); else other.friends.delete(accountId);
        if (!e || is === was) continue;
        // A new pair hears each other's state at once; a removed pair simply stops hearing it.
        if (is) {
          const mine = visible(e), theirs = visible(other);
          if (mine !== 'offline') sendTo(id, { t: 'friend-state', publicId: e.publicId, state: mine });
          if (theirs !== 'offline') sendTo(accountId, { t: 'friend-state', publicId: other.publicId, state: theirs });
          if (e.match) sendTo(id, matchMsg(e));
          if (other.match) sendTo(accountId, matchMsg(other));
        }
      }
      if (e) e.friends = next;
      challenges.recheck();
    },
    notify(publicId, event) {
      const id = byPublic.get(publicId);
      if (id !== undefined) sendTo(id, event === 'request' ? { t: 'request' } : { t: 'friends-changed' });
    },
    stateOf,
    friendsOnline(accountId) {
      const e = entries.get(accountId);
      if (!e) return 0;
      let n = 0;
      for (const f of e.friends) if (stateOf(f) !== 'offline') n++;
      return n;
    },
    connections: accountId => entries.get(accountId)?.conns.size ?? 0,
    drop(accountId) {
      challenges.invalidate(accountId, 'offline');
      invites.drop(accountId);
      const e = entries.get(accountId);
      if (e) {
        publishOwn(e, 'offline');
        publish(e, 'offline');
        entries.delete(accountId);
        if (byPublic.get(e.publicId) === accountId) byPublic.delete(e.publicId);
        for (const c of e.conns.keys()) c.close?.();
      }
      for (const other of entries.values()) other.friends.delete(accountId);
    },
    sweep() {
      const t = now();
      changes.prune();
      challenges.sweep();
      invites.sweep();
      for (const [id, e] of entries) {
        if (e.conns.size > 0 || e.closedAt === null || t - e.closedAt < graceMs) continue;
        publish(e, 'offline');
        entries.delete(id);
        if (byPublic.get(e.publicId) === id) byPublic.delete(e.publicId);
      }
      const playing = matches();
      for (const [id, e] of entries) publishMatch(id, e, playing.get(id) ?? null);
    },
  };
}

/** Single-use passes for the presence socket: the account proves itself over HTTP, the socket redeems the pass once. */
export interface PresencePasses {
  /** A fresh pass for `accountId`, taken by `session` (its hash); it revokes this account's older live pass. */
  pass(accountId: string, session: string): { pass: string; expiresAt: number };
  /** The account and session behind `pass`, consumed; null for an unknown, used or expired pass. */
  redeem(pass: string): { accountId: string; session: string } | null;
}

export function createPresencePasses({ now, newToken }: { now(): number; newToken(): string }): PresencePasses {
  const passes = new Map<string, { accountId: string; session: string; expiresAt: number }>();
  /** Account -> its one live pass. */
  const live = new Map<string, string>();
  const drop = (pass: string, accountId: string): void => { passes.delete(pass); if (live.get(accountId) === pass) live.delete(accountId); };
  const prune = (): void => { for (const [pass, e] of passes) if (e.expiresAt <= now()) drop(pass, e.accountId); };
  return {
    pass(accountId, session) {
      prune();
      const older = live.get(accountId);
      if (older !== undefined) passes.delete(older);
      const pass = newToken(), expiresAt = now() + PRESENCE_PASS_TTL_MS;
      passes.set(pass, { accountId, session, expiresAt });
      live.set(accountId, pass);
      return { pass, expiresAt };
    },
    redeem(pass) {
      prune();
      const e = passes.get(pass);
      if (!e) return null;
      drop(pass, e.accountId);
      return { accountId: e.accountId, session: e.session };
    },
  };
}

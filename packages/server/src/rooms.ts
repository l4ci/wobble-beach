import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { eventAdmissionEndsAt, weeklyEventAt, eventForWeek, isEventPlaylist, sameEventPlaylist, type EventAdmissionStage, type EventPlaylist, type WeeklyEventDescriptor, type EventSignalMetadata, CHALLENGE_RESERVATION_MS, MATCH_LOG_TICKS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type IceServerEntry, type RankedMode, type ServerMsg, type SignalLang, type SignalPayload, type SignalRole, type Spectators, type WatchKind } from '@wobble/shared';
import { TURN_PAIR_MIN_MS, type TurnConfig } from './config';
import { createRelayAccess, type RelayName, type RelayStatus } from './relay-access';
import type { TurnLimit, TurnRefusal } from './turn-credentials';
import type { RelayMonthStore } from './relay-month-store';
import { createRelayOccupancy, fetchMetrics } from './turn-occupancy';

/** One end of a connection, as the rooms see it. */
export interface Member { send(msg: ServerMsg): void; /** Another connection took this member's seat. */ replaced?(): void; readonly address?: string }

export interface RoomsOptions {
  now(): number;
  turn?: TurnConfig;
  /** Where the traffic estimate of Cloudflare's relay is kept (#3004). Absent: in memory. */
  relayMonths?: RelayMonthStore;
  /** Receives only a refusal reason, a cumulative counter and the limit behind an `address` refusal, never an address or credential. */
  onTurnRefused?(reason: TurnRefusal, count: number, limit: TurnLimit | undefined, relay: RelayName): void;
  /** Idle lifetime for lone rooms and silent pairs. Running matches and pairs that relayed a signal are exempt. */
  idleMs: number;
  /** Uniform integer in [0, max). Defaults to a CSPRNG; tests pass a script. */
  randomInt?(max: number): number;
  /** Distinct build/playlist buckets that may wait in the quick-match queue at once. Default 64. */
  quickKeys?: number;
  /** Listings one owner (the caller's address) may hold in the quick-match queue at once. Default 2. */
  quickPerOwner?: number;
  /** Called with the members of every room a sweep dropped, whichever call ran it (create, join, quick or the timer), so the caller can close their sockets. */
  onExpire?(members: Member[], reason?: 'expired' | 'event-expired'): void;
  /** How long a seat that was lost with its socket stays reserved for the player who held it. Default 60 s, the client's reconnect window. */
  reserveMs?: number;
  /** Called after every change of who sits in a room and whether its match runs; null once the room is gone (#2895). */
  onRoom?(code: string, room: RoomView | null): void;
}

/**
 * `kind`: how the pair met; null: by a code or a challenge, so it is not public. `seats` names who sits there: it stays the same when
 * a player comes back on a new socket. `accounts`: known for ranked rooms only. `held`: the free seat waits for its player, whose socket
 * was lost; a player who left has no such seat.
 */
export interface RoomView { host: Member | null; guest: Member | null; running: boolean; kind: WatchKind | null; seats: Readonly<Record<SignalRole, string>>; accounts?: Partial<Record<SignalRole, string>>; held?: SignalRole; /** A ranked room: the mode of the passes that opened it (#2926). */ mode?: RankedMode; /** Who may watch, once the host said so. */ spectators?: Spectators; /** The tournament between devices this match belongs to: its players may watch. */ tour?: string }

/** What a link preview shows of a room: its host's name and UI language. */
export interface RoomCard { name: string; lang: SignalLang }

type EventError = 'event-expired' | 'event-unavailable';
export type CreateResult = ({ code: string; seat: string } & EventSignalMetadata) | { error: 'bad-request' | EventError };
export type JoinResult = ({ role: SignalRole; seat: string; peer: boolean; /** The host is away: how long a returning guest still waits (#3210). */ wait?: number; /** A new guest in a room whose host is away: ask for a message, then `awaitHost`. */ hostAway?: true; ice?: IceServerEntry[] } & EventSignalMetadata) | { error: 'not-found' | 'full' | 'bad-request' | EventError };

export type QuickResult = ({ code: string; role: SignalRole; waiting: boolean; seat: string; ice?: IceServerEntry[] } & EventSignalMetadata) | { error: 'bad-request' | 'queue-full' | EventError };

/** A ranked pairing: like `QuickResult`, plus the waiting host member so the caller can find the pass it redeemed. No event metadata: ranked rooms carry no playlist. */
export type RankedResult = { code: string; role: SignalRole; waiting: boolean; seat: string; host: Member; ice?: IceServerEntry[] } | { error: 'bad-request' | 'queue-full' };

export interface Rooms {
  /** Unlisted, unranked pair. Each initial secret claims its role once in either arrival order. */
  /** `tour`: the tournament (#2892) the pair plays in. */
  reserveChallenge(accounts: readonly [string, string], tour?: string): { code: string; hostSeat: string; guestSeat: string } | { error: 'bad-request' | 'busy' };
  /**
   * The host of the seat `seat` can be told by message that a guest came (#3210): an ordinary room opened with a code then
   * waits `HOST_AWAY_MS` for that host after the connection broke. One such room per `owner`, `KEPT_ROOMS_MAX` in total.
   */
  keepForHost(seat: string, owner: string): void;
  /** The new guest of a room that waits for its host waits `ms` for them; false when the room no longer waits. */
  awaitHost(member: Member, ms: number): boolean;
  /** The token of the host's seat in the room `code` (#3210): whoever opened it proves it with this. */
  hostSeat(code: string): string | undefined;
  /** One account may hold only one room whose initial challenge seats are not both claimed yet. */
  hasChallengeReservation(account: string): boolean;
  /** The pair of a challenge room may still meet or sits in it: false once one left after both came, or the room is gone. */
  challengeHeld(code: string): boolean;
  /** `card` is the host's already-sanitized display name and language; rooms made without one have no card. `turnUser` is only a reuse hint, validated when the room pairs. */
  create(member: Member, card?: RoomCard, turnUser?: string, playlist?: EventPlaylist, playtest?: true): CreateResult;
  /**
   * Takes the free role: guest, or host when the host has left. Every seat has a secret token (`seat` in the result).
   * A seat lost with its socket (`leave` with `keepSeat`) is held for `reserveMs`: only a `join` with its token gets it back, others get `full`.
   */
  join(code: string, member: Member, seat?: string, turnUser?: string): JoinResult;
  /**
   * Atomic quick match: joins the listed room that waits for `build` (role guest, the waiting host hears `peer-joined`),
   * else opens a listed room of its own and waits (`waiting`). At most one room per build/playlist is listed; a room leaves the
   * list when it fills, empties or expires.
   * Opening a listing counts against `owner` (`queue-full` beyond `quickPerOwner`); joining one does not.
   */
  quick(member: Member, build: string, owner: string, turnUser?: string, playlist?: EventPlaylist, playtest?: boolean): QuickResult;
  /**
   * Ranked queue (#1330), a queue of its own beside `quick` (build and mode, #2926 -> waiting room). `accountId` is the account that redeemed a pass for this
   * socket: one account holds at most one ranked listing across all builds and modes and never pairs with itself (`queue-full` both times). A paired
   * ranked room is flagged: `join` by code is refused unless it reconnects a held seat.
   */
  ranked(member: Member, build: string, accountId: string, turnUser?: string, mode?: RankedMode): RankedResult;
  /**
   * Tells the players who wait in the ranked queue whether somebody waits in the other mode of their build (#2926), and only on a change.
   * One of the two hears it at a time, or both could change and miss each other: from `HINT_AFTER_MS` the one who waits longer, `HINT_TURN_MS`
   * later the other one instead. The caller runs it every second.
   */
  hintOtherMode(): void;
  /** The code of the room `member` is in, if any. */
  codeOf(member: Member): string | undefined;
  /** Issues or reuses TURN only for a current seat in a paired live room. */
  turn(member: Member, turnUser?: string): IceServerEntry[] | undefined;
  /** Runs `then` when `turn` can answer `member`: at once, or while new access is on its way from Cloudflare within half a second (#3004). */
  whenTurnReady(member: Member, then: () => void): void;
  /** Cloudflare's relay: whether it gives access. Undefined for our own relay. */
  relayState(): 'starting' | 'ok' | 'failing' | 'used-up' | 'fallback' | undefined;
  /** Both relays for the admin screen (#3007). */
  relayStatus(): RelayStatus;
  /** Seats with access to Cloudflare's relay now. */
  relaySeats(): number;
  /** The relay players get now (`TURN_PROVIDER`); null: none is set up. */
  readonly relayProvider: 'cloudflare' | 'own' | null;
  /** Stores the last of the traffic estimate, when the server stops. */
  close(): Promise<void>;
  /** The card of the live code room `code`, or null when it is unknown, expired, a quick-match room or has no card. Never extends the room's life. */
  card(code: string): RoomCard | null;
  /** Sends `data` to the other member of `from`'s room; false when there is none. */
  relay(from: Member, data: SignalPayload): boolean;
  /** The host says a match runs (`true`) or not. `false` frees an ordinary room’s held seat; event rooms retain reconnect reservations through settlement. Ignored from anyone but the host. A room never told keeps its seats held always. */
  setMatch(member: Member, running: boolean): EventError | undefined;
  /** The host says who may watch (#2895). It holds as long as this host keeps the seat: also when one of the two comes back, and for a rematch. In a tournament the guest says it too, and `none` of either counts. Ignored from anyone else (`chooses`). */
  /** The side for which this member may say who watches, or null: its word does not count. */
  chooses(member: Member): SignalRole | null;
  setSpectators(member: Member, who: Spectators): void;
  /** `member`'s match runs: spectators get its inputs. Keeps the room, but no longer than a match can last. */
  playing(member: Member): void;
  /** Host-only refresh for an already paired, non-running event room. */
  playlist(member: Member, playlist: EventPlaylist): 'bad-request' | EventError | undefined;
  /** Whether `member` is in a room (as host or guest). */
  has(member: Member): boolean;
  /** Removes `member`; the one left behind hears `peer-left`. A room left empty is dropped. `keepSeat`: the member did not choose to go (its socket closed), so its seat waits for it. */
  leave(member: Member, keepSeat?: boolean): void;
  /** Drops idle lone rooms and silent pairs, returning all expired members so the caller can close them. */
  sweep(): Member[];
  readonly size: number;
}

/** How long a waiting room stays for a host who can be told by message, and how long a new guest is kept while the message is sent. */
export const HOST_AWAY_MS = 10 * 60_000, HOST_ASK_MS = 10_000;
/** Rooms kept for such a host at once. Without this bound a room would outlive its socket as often as one is opened. */
export const KEPT_ROOMS_MAX = 500;

interface Room { /** Whose host can be told by message (`keepForHost`). */ keep?: string; /** The host is away and the room waits: until when, and until when a guest there does. */ away?: { until: number; guestUntil?: number }; /** A room with the moves (#2982): nobody may watch it, because a viewer's game does not have them. */ playtest?: boolean; /** Made by quick match, ranked or the weekly event (`RoomView`). */ kind?: WatchKind; tour?: string; challenge?: { accounts: readonly [string, string]; until: number; initial: Partial<Record<SignalRole, string>> }; pairedAt?: number; handshake?: boolean; playlist?: WeeklyEventDescriptor; paired?: boolean; started?: boolean; turnUsers?: Partial<Record<SignalRole, string>>; card?: RoomCard; host: Member | null; guest: Member | null; lastActivity: number; /** Token of the seat each role holds or last held. */ seats: Record<SignalRole, string>; /** Set by the host: a match runs. Unset (an older client): hold seats always. */ match?: boolean; /** When its match started, both players present. */ matchAt?: number; /** A free seat kept for its last holder until `until`. */ reserved?: { role: SignalRole; until: number }; /** Build/playlist key this room is listed under in the quick queue. */ listed?: string; /** Ranked room (#1330): code `join` needs a held seat. */ ranked?: boolean; /** Build/mode key this ranked room is listed under while it waits. */ rankedKey?: string; /** The key of the same build in the other mode. */ otherKey?: string; /** The ranked mode it was paired for. */ mode?: RankedMode; /** When this ranked room was listed. */ listedAt?: number; /** Its host was told that somebody waits in the other mode. */ hinted?: boolean; /** What each side said about who may watch; the guest's word counts in a tournament only (`chooses`). */ spectators?: Partial<Record<SignalRole, Spectators>>; /** The account behind each seat of a ranked room. */ accounts?: Partial<Record<SignalRole, string>>; /** Who opened that listing. */ owner?: string }

const MAX_CODE_TRIES = 64;
/** So long a ranked player waits before the hint about the other mode. */
const HINT_AFTER_MS = 10_000;
/** So long the player who waits longer has the hint alone, before it goes to the other one. */
const HINT_TURN_MS = 20_000;
const rankedKeyOf = (build: string, mode: RankedMode): string => `${build}:${mode}`;
/** The most ticks a match can have, at normal speed. */
const MATCH_LONGEST_MS = MATCH_LOG_TICKS / 60 * 1_000;
const challengeToken = (): string => randomBytes(24).toString('base64url');
/** Tokens are fixed-length random secrets; compare equal-sized buffers in constant time. */
const sameToken = (given: string | undefined, expected: string | undefined): boolean => {
  if (!given || !expected) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

export function createRooms({ now, idleMs, randomInt: pick = randomInt, quickKeys = 64, quickPerOwner = 2, onExpire, reserveMs = 60_000, turn, relayMonths, onTurnRefused, onRoom }: RoomsOptions): Rooms {
  const own = turn?.cloudflare ? turn.fallback : turn;
  const relay = own?.secret && own.urls.length && own.metricsUrl ? createRelayOccupancy({ url: own.metricsUrl, now, fetchText: fetchMetrics, intervalMs: 5_000, staleMs: 20_000 }) : undefined;
  relay?.start();
  const credentials = createRelayAccess(turn, now, onTurnRefused, relay && (() => relay.read()), relayMonths);
  const rooms = new Map<string, Room>();
  /** Codes of challenge rooms by account, so the reservation check reads two short lists, not every room. A listed code may be stale; `hasChallengeReservation` re-checks the room. */
  const challengeCodes = new Map<string, Set<string>>();
  /** Removes `code` from the rooms and from the challenge index. */
  function dropRoom(code: string, room: Room): void {
    rooms.delete(code);
    if (room.keep !== undefined && kept.get(room.keep) === code) kept.delete(room.keep);
    credentials.drop(...seatKeys(room));
    onRoom?.(code, null);
    for (const account of room.challenge?.accounts ?? []) {
      const codes = challengeCodes.get(account);
      if (codes?.delete(code) && codes.size === 0) challengeCodes.delete(account);
    }
  }
  const roomOf = new Map<Member, string>();
  /** The side for which `member` may say who watches: the host of a room, and in a tournament the guest too, because either player's `none` counts there. */
  const chooses = (member: Member): SignalRole | null => {
    const room = rooms.get(roomOf.get(member) ?? '');
    return room?.host === member ? 'host' : room?.tour !== undefined && room.guest === member ? 'guest' : null;
  };
  const changed = (code: string, { host, guest, match, kind, seats, accounts, reserved, mode, spectators, tour }: Room): void => onRoom?.(code, { host, guest, running: match === true, kind: kind ?? null, seats, accounts, held: reserved?.role, mode, spectators: spectators?.guest === 'none' ? 'none' : spectators?.host, tour });
  /** Build/playlist key -> code of its one room waiting for a partner. */
  const queue = new Map<string, string>();
  /** Owner -> number of listings it holds. */
  const listings = new Map<string, number>();
  /** Build/mode key -> code of its one ranked room waiting for a partner. */
  const rankedQueue = new Map<string, string>();
  /** Account -> code of the ranked room it waits in. */
  const rankedAccounts = new Map<string, string>();
  /** Account -> the code of the one room that waits for it (`keepForHost`). */
  const kept = new Map<string, string>();
  function delist(code: string, room: Room) {
    if (room.rankedKey !== undefined) {
      if (rankedQueue.get(room.rankedKey) === code) rankedQueue.delete(room.rankedKey);
      room.rankedKey = undefined;
      const waiting = room.accounts?.host;
      if (waiting !== undefined && rankedAccounts.get(waiting) === code) rankedAccounts.delete(waiting);
    }
    if (room.listed !== undefined && queue.get(room.listed) === code) queue.delete(room.listed);
    room.listed = undefined;
    if (room.owner !== undefined) {
      const left = (listings.get(room.owner) ?? 1) - 1;
      if (left > 0) listings.set(room.owner, left); else listings.delete(room.owner);
      room.owner = undefined;
    }
  }

  function newCode(): string | null {
    for (let i = 0; i < MAX_CODE_TRIES; i++) {
      let code = '';
      for (let c = 0; c < ROOM_CODE_LENGTH; c++) code += ROOM_CODE_ALPHABET[pick(ROOM_CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    return null;
  }
  function metadata(room: Room): EventSignalMetadata { return room.playlist ? { playlist: room.playlist, serverTime: now() } : {}; }
  function admit(playlist: EventPlaylist | undefined): WeeklyEventDescriptor | EventError | undefined {
    if (playlist === undefined) return undefined;
    if (!isEventPlaylist(playlist)) return 'event-unavailable';
    const event = eventForWeek(playlist.weekId)!;
    if (now() >= eventAdmissionEndsAt(event, 'searching')) return 'event-expired';
    return sameEventPlaylist(event, weeklyEventAt(now())) ? event : 'event-unavailable';
  }
  /** The admission stage of a start request in `room`: a match already started is a rematch, an unpaired room still searches. */
  const startStage = (room: Room): EventAdmissionStage => room.started ? 'rematch' : room.paired ? 'host-start' : 'searching';
  const other = (room: Room, m: Member) => (room.host === m ? room.guest : room.host);
  /** The one pairing step of join, quick and ranked: seats `member` in the free `role` (its seat token already set), pairs and delists a room that is now full, and tells the member already waiting, if any. */
  function enter(code: string, room: Room, role: SignalRole, member: Member, turnUser: string | undefined): { waiting: Member | null; ice?: IceServerEntry[] } {
    const waiting = room.host ?? room.guest;
    room[role] = member;
    if (room.host && room.guest) { room.paired = true; credentials.back(...seatKeys(room)); room.pairedAt = now(); room.handshake = false; delist(code, room); }
    roomOf.set(member, code);
    room.lastActivity = now();
    const waitingIce = waiting ? self.turn(waiting) : undefined;
    waiting?.send({ t: 'peer-joined', ...metadata(room), ...(waitingIce ? { ice: waitingIce } : {}) });
    changed(code, room);
    return { waiting, ice: self.turn(member, turnUser) };
  }

  /** Names a seat for the relay ledger, also after its room is gone. */
  const roomIds = new WeakMap<Room, number>();
  let nextRoomId = 0;
  const seatKey = (room: Room, role: SignalRole): string => { let id = roomIds.get(room); if (id === undefined) roomIds.set(room, id = nextRoomId++); return `${id}:${role}`; };
  const seatKeys = (room: Room): [string, string] => [seatKey(room, 'host'), seatKey(room, 'guest')];

  /** The seat of `member` if it may have relay access now: in a paired live room, after the first signal of the handshake or a short wait. */
  function turnSeat(member: Member): { room: Room; role: SignalRole } | undefined {
    const room = rooms.get(roomOf.get(member) ?? '');
    if (!room?.host || !room.guest) return undefined;
    if (room.playlist && room.match !== true && now() >= eventAdmissionEndsAt(room.playlist, room.started ? 'rematch' : 'paired')) return undefined;
    const role = room.host === member ? 'host' : room.guest === member ? 'guest' : undefined;
    if (!role) return undefined;
    if (!room.handshake && now() - (room.pairedAt ?? now()) < TURN_PAIR_MIN_MS) return undefined;
    return { room, role };
  }

  const self: Rooms = {
    hasChallengeReservation(account) {
      for (const code of challengeCodes.get(account) ?? []) {
        const room = rooms.get(code);
        if (room?.challenge && now() < room.challenge.until && Object.keys(room.challenge.initial).length > 0 && room.challenge.accounts.includes(account)) return true;
      }
      return false;
    },
    challengeHeld(code) {
      const room = rooms.get(code);
      if (!room?.challenge) return false;
      return Object.keys(room.challenge.initial).length > 0 ? now() < room.challenge.until : !!(room.host && room.guest);
    },
    hostSeat: code => rooms.get(code.toUpperCase())?.seats.host,
    awaitHost(member, ms) {
      const code = roomOf.get(member), room = code === undefined ? undefined : rooms.get(code);
      if (!room?.away || room.guest !== member) return false;
      room.away.guestUntil = now() + ms;
      return true;
    },
    keepForHost(seat, owner) {
      for (const [code, room] of rooms) {
        if (!room.host || !sameToken(seat, room.seats.host)) continue;
        if (room.challenge || room.ranked || room.playlist || room.playtest || room.kind !== undefined || room.tour !== undefined) return;
        const before = kept.get(owner);
        if (before === undefined && kept.size >= KEPT_ROOMS_MAX) return;
        const old = before === undefined || before === code ? undefined : rooms.get(before);
        if (old) {
          delete old.keep;
          if (!old.host && !old.guest) { delist(before!, old); dropRoom(before!, old); }
          else delete old.away;
        }
        kept.set(owner, code);
        room.keep = owner;
        return;
      }
    },
    reserveChallenge(accounts, tour) {
      self.sweep();
      if (accounts.some(account => self.hasChallengeReservation(account))) return { error: 'busy' };
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const hostSeat = challengeToken(), guestSeat = challengeToken();
      rooms.set(code, { tour, host: null, guest: null, lastActivity: now(), seats: { host: challengeToken(), guest: challengeToken() }, challenge: { accounts: [...accounts], until: now() + CHALLENGE_RESERVATION_MS, initial: { host: hostSeat, guest: guestSeat } } });
      for (const account of accounts) challengeCodes.set(account, (challengeCodes.get(account) ?? new Set()).add(code));
      return { code, hostSeat, guestSeat };
    },
    create(member, card, turnUser, playlist, playtest) {
      const event = admit(playlist);
      if (typeof event === 'string') return { error: event };
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const seat = randomUUID();
      rooms.set(code, { playtest, playlist: event, host: member, guest: null, lastActivity: now(), card, turnUsers: turnUser ? { host: turnUser } : undefined, seats: { host: seat, guest: randomUUID() } });
      roomOf.set(member, code);
      credentials.prepare();
      return { code, seat, ...(event ? { playlist: event, serverTime: now() } : {}) };
    },
    join(code, member, seat, turnUser) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const room = rooms.get(code);
      if (!room) return { error: 'not-found' };
      // Whoever holds a seat's token takes that seat, also while the earlier socket is still open: a phone comes back before the
      // server has dropped its dead connection, or a second tab opens. It never gets the other, free seat.
      const held = seat === undefined || (room.ranked && !room.paired) ? undefined : (['host', 'guest'] as const).find(role => room[role] && sameToken(seat, room.seats[role]));
      if (held) {
        const old = room[held]!;
        roomOf.delete(old);
        room[held] = null; room.handshake = false;
        const { waiting, ice } = enter(code, room, held, member, turnUser);
        old.replaced?.();
        const left = held === 'guest' && room.away ? Math.max(0, (room.away.guestUntil ?? 0) - now()) : 0;
        return { role: held, seat: room.seats[held], peer: waiting !== null, ...(left ? { wait: left } : {}), ...metadata(room), ...(ice ? { ice } : {}) };
      }
      if (room.away) {
        const host = seat !== undefined && sameToken(seat, room.seats.host);
        const role: SignalRole = host ? 'host' : 'guest';
        if (room[role]) return { error: 'full' };
        const back = !host && seat !== undefined && sameToken(seat, room.seats.guest);
        if (host) delete room.away;
        else if (!back) {
          room.seats.guest = randomUUID();
          if (room.spectators) delete room.spectators.guest;
          if (room.turnUsers) delete room.turnUsers.guest;
          room.away.guestUntil = now() + HOST_ASK_MS;
        }
        room.reserved = undefined;
        const { waiting, ice } = enter(code, room, role, member, turnUser);
        const left = back ? Math.max(0, (room.away?.guestUntil ?? 0) - now()) : 0;
        return { role, seat: room.seats[role], peer: waiting !== null, ...(left ? { wait: left } : {}), ...(!host && !back ? { hostAway: true as const } : {}), ...(ice ? { ice } : {}) };
      }
      if (room.challenge) {
        let role: SignalRole | undefined;
        for (const candidate of ['host', 'guest'] as const) {
          const initial = room.challenge.initial[candidate];
          const initialClaim = now() < room.challenge.until && sameToken(seat, initial);
          const reconnect = room.reserved?.role === candidate && now() < room.reserved.until && sameToken(seat, room.seats[candidate]);
          if (room[candidate] === null && (initialClaim || reconnect)) { role = candidate; break; }
        }
        if (!role) return { error: 'not-found' };
        delete room.challenge.initial[role];
        room.seats[role] = challengeToken();
        if (room.reserved?.role === role) room.reserved = undefined;
        const { waiting, ice } = enter(code, room, role, member, turnUser);
        return { role, seat: room.seats[role], peer: waiting !== null, ...(ice ? { ice } : {}) };
      }
      // A ranked room is entered through the ranked queue only; a code never gets a stranger in, only the holder of a lost seat back.
      if (room.ranked && !(room.reserved && now() < room.reserved.until && seat === room.seats[room.reserved.role])) return { error: 'not-found' };
      if (room.host && room.guest) return { error: 'full' };
      const expired = room.playlist && now() >= eventAdmissionEndsAt(room.playlist, 'searching');
      const reconnect = room.paired && room.reserved && now() < room.reserved.until && seat === room.seats[room.reserved.role];
      if (expired && !reconnect) return { error: 'event-expired' };
      const role: SignalRole = room.host === null ? 'host' : 'guest';
      if (room.reserved && now() < room.reserved.until && room.reserved.role === role && seat !== room.seats[role]) return { error: 'full' };
      if (!room.reserved || room.reserved.role !== role || now() >= room.reserved.until) {
        room.seats[role] = randomUUID();
        if (room.spectators) delete room.spectators[role];   // another person: the choice was not theirs
        if (room.turnUsers) delete room.turnUsers[role];
      }
      room.reserved = undefined;
      const { waiting, ice } = enter(code, room, role, member, turnUser);
      return { role, seat: room.seats[role], peer: waiting !== null, ...metadata(room), ...(ice ? { ice } : {}) };
    },
    quick(member, build, owner, turnUser, playlist, playtest = false) {
      const event = admit(playlist);
      if (typeof event === 'string') return { error: event };
      const key = event ? `${build}:event:${event.catalogVersion}:${event.weekId}:${event.eventId}` : playtest ? `${build}:playtest` : build;
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const listed = queue.get(key);
      if (listed !== undefined) {
        const room = rooms.get(listed)!;
        room.seats.guest = randomUUID();
        const { ice } = enter(listed, room, 'guest', member, turnUser);
        return { code: listed, ...metadata(room), role: 'guest', waiting: false, seat: room.seats.guest, ...(ice ? { ice } : {}) };
      }
      if (queue.size >= quickKeys) return { error: 'queue-full' };
      if ((listings.get(owner) ?? 0) >= quickPerOwner) return { error: 'queue-full' };
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const seat = randomUUID();
      rooms.set(code, { playtest, kind: event ? 'event' : playtest ? undefined : 'quick', playlist: event, host: member, guest: null, lastActivity: now(), listed: key, owner, turnUsers: turnUser ? { host: turnUser } : undefined, seats: { host: seat, guest: randomUUID() } });
      listings.set(owner, (listings.get(owner) ?? 0) + 1);
      roomOf.set(member, code);
      credentials.prepare();
      queue.set(key, code);
      return { code, role: 'host', waiting: true, seat, ...(event ? { playlist: event, serverTime: now() } : {}) };
    },
    ranked(member, build, accountId, turnUser, mode = 'classic') {
      const key = rankedKeyOf(build, mode);
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      if (rankedAccounts.has(accountId)) return { error: 'queue-full' };
      const listed = rankedQueue.get(key);
      if (listed !== undefined) {
        const room = rooms.get(listed)!;
        const host = room.host!;
        room.seats.guest = randomUUID();
        (room.accounts ??= {}).guest = accountId;
        const { ice } = enter(listed, room, 'guest', member, turnUser);
        return { code: listed, role: 'guest', waiting: false, seat: room.seats.guest, host, ...(ice ? { ice } : {}) };
      }
      if (rankedQueue.size >= quickKeys) return { error: 'queue-full' };
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const seat = randomUUID();
      rooms.set(code, { kind: 'ranked', ranked: true, rankedKey: key, otherKey: rankedKeyOf(build, mode === 'turbo' ? 'classic' : 'turbo'), listedAt: now(), mode, accounts: { host: accountId }, host: member, guest: null, lastActivity: now(), turnUsers: turnUser ? { host: turnUser } : undefined, seats: { host: seat, guest: randomUUID() } });
      rankedQueue.set(key, code);
      rankedAccounts.set(accountId, code);
      roomOf.set(member, code);
      credentials.prepare();
      return { code, role: 'host', waiting: true, seat, host: member };
    },
    hintOtherMode() {
      const t = now();
      for (const code of rankedQueue.values()) {
        const room = rooms.get(code)!, across = rooms.get(rankedQueue.get(room.otherKey!) ?? '');
        let hint = false;
        if (across) {
          const mine = room.listedAt!, theirs = across.listedAt!;
          const first = mine < theirs || (mine === theirs && room.mode === 'classic');
          const from = Math.max(Math.min(mine, theirs) + HINT_AFTER_MS, mine, theirs);
          hint = t >= from && first === t < from + HINT_TURN_MS;
        }
        if (hint === !!room.hinted) continue;
        room.hinted = hint;
        room.host?.send({ t: 'ranked-other', waiting: hint });
      }
    },
    codeOf(member) { return roomOf.get(member); },
    turn(member, turnUser) {
      self.sweep();
      const seat = turnSeat(member);
      if (!seat) return undefined;
      const { room, role } = seat;
      const ice = credentials.issue(member.address, room.turnUsers?.[role], turnUser, seatKey(room, role));
      if (ice) (room.turnUsers ??= {})[role] = ice[0]!.username!;
      return ice;
    },
    whenTurnReady(member, then) { const seat = turnSeat(member); if (seat) credentials.whenReady(member.address, seatKey(seat.room, seat.role), then); else then(); },
    relayState() { return credentials.state(); },
    relayStatus() { return credentials.status(); },
    relaySeats() { return credentials.seats(); },
    get relayProvider() { return credentials.provider(); },
    close() { return credentials.close(); },
    card(code) {
      self.sweep();
      return rooms.get(code)?.card ?? null;
    },
    relay(from, data) {
      const room = rooms.get(roomOf.get(from) ?? '');
      const to = room && other(room, from);
      if (!room || !to) return false;
      room.lastActivity = now();
      room.handshake = true;
      to.send({ t: 'signal', data });
      return true;
    },
    leave(member, keepSeat = false) {
      const code = roomOf.get(member);
      if (code === undefined) return;
      roomOf.delete(member);
      const room = rooms.get(code)!;
      const role: SignalRole = room.host === member ? 'host' : 'guest';
      room[role] = null;
      if (keepSeat) credentials.lost(!!(room.host ?? room.guest), MATCH_LONGEST_MS, ...seatKeys(room)); else credentials.leave(...seatKeys(room));
      room.pairedAt = undefined; room.handshake = false;
      const left = room.host ?? room.guest;
      // A phone cuts the connection soon after the game is hidden: the waiting room of a host who can be told stays.
      if (role === 'host') {
        if (keepSeat && room.keep !== undefined && !left && room.match !== true) {
          delist(code, room);   // as today without a host: nobody finds it in a list
          room.away = { until: now() + HOST_AWAY_MS };
        } else delete room.away;
      }
      if (!left && !room.away && !(room.challenge && now() < room.challenge.until && Object.keys(room.challenge.initial).length)) { delist(code, room); dropRoom(code, room); return; }
      room.lastActivity = now();
      room.reserved = keepSeat && (room.match !== false || (room.playlist && room.paired)) ? { role, until: now() + reserveMs } : undefined;
      left?.send({ t: 'peer-left' });
      changed(code, room);
    },
    sweep() {
      credentials.count();
      credentials.prune();
      if (rooms.size) credentials.prepare();
      const expired: Member[] = [];
      const eventExpiredMembers: Member[] = [];
      for (const [code, room] of rooms) {
        if (room.away) {
          const guest = room.guest;
          if (guest && now() >= (room.away.guestUntil ?? 0)) {
            room.guest = null; roomOf.delete(guest); delete room.away.guestUntil;
            guest.send({ t: 'peer-left' });
            changed(code, room);
          }
          if (now() >= room.away.until && !room.guest) { delist(code, room); dropRoom(code, room); }
          continue;
        }
        const alone = room.host && room.guest ? null : room.host ?? room.guest;
        // After signaling, peers can stay linked over RTC while waiting to start or rematch.
        // Keep their signaling room for a later reconnect even when no match currently runs.
        const linked = room.match === true || room.handshake;
        const eventExpired = room.playlist && !room.paired && now() >= eventAdmissionEndsAt(room.playlist, 'searching');
        const challengeExpired = room.challenge && Object.keys(room.challenge.initial).length > 0 && now() >= room.challenge.until;
        const challengeWaiting = room.challenge && Object.keys(room.challenge.initial).length > 0 && now() < room.challenge.until;
        if (challengeWaiting) continue;
        if (!challengeExpired && ((!alone && linked) || (!eventExpired && now() - room.lastActivity < idleMs))) continue;
        const members = [room.host, room.guest].filter((m): m is Member => m !== null);
        if (eventExpired) eventExpiredMembers.push(...members);
        delist(code, room);
        dropRoom(code, room);
        for (const m of members) roomOf.delete(m);
        expired.push(...members);
      }
      if (eventExpiredMembers.length > 0) onExpire?.(eventExpiredMembers, 'event-expired');
      const idleExpired = expired.filter(member => !eventExpiredMembers.includes(member));
      if (idleExpired.length > 0) onExpire?.(idleExpired, 'expired');
      return expired;
    },
    setMatch(member, running) {
      const code = roomOf.get(member) ?? '', room = rooms.get(code);
      if (!room || room.host !== member) return;
      if (running && room.playlist && room.match !== true && now() >= eventAdmissionEndsAt(room.playlist, startStage(room))) return 'event-expired';
      if (room.match !== running) room.lastActivity = now();
      if (running && !room.match && room.guest) room.matchAt = now();
      room.match = running;
      if (running && !room.guest) credentials.lost(true, MATCH_LONGEST_MS, ...seatKeys(room));   // a rematch over the open link
      if (running) room.started = true;
      if (!running && !room.playlist) room.reserved = undefined;
      changed(code, room);
      return undefined;
    },
    chooses,
    setSpectators(member, who) {
      const code = roomOf.get(member) ?? '', room = rooms.get(code), role = chooses(member);
      if (!room || !role || room.playtest || room.spectators?.[role] === who) return;
      (room.spectators ??= {})[role] = who;
      changed(code, room);
    },
    playing(member) {
      const room = rooms.get(roomOf.get(member) ?? '');
      if (room?.match && room.matchAt !== undefined) room.lastActivity = Math.max(room.lastActivity, Math.min(now(), room.matchAt + MATCH_LONGEST_MS - idleMs));
    },
    playlist(member, playlist) {
      const room = rooms.get(roomOf.get(member) ?? '');
      if (!room || room.host !== member || !room.guest || !room.playlist || room.match === true) return 'bad-request';
      const event = admit(playlist);
      if (!event || typeof event === 'string') return event ?? 'event-unavailable';
      room.playlist = event;
      room.started = false;
      const message: ServerMsg = { t: 'playlist', playlist: event, serverTime: now() };
      room.host.send(message);
      room.guest.send(message);
      return undefined;
    },
    has(member) { return roomOf.has(member); },
    get size() { return rooms.size; },
  };
  return self;
}

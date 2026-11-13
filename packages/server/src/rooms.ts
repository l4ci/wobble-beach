import { randomInt, randomUUID } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type IceServerEntry, type ServerMsg, type SignalLang, type SignalPayload, type SignalRole } from '@wobble/shared';
import type { TurnConfig } from './config';
import { createTurnCredentials, type TurnRefusal } from './turn-credentials';

/** One end of a connection, as the rooms see it. */
export interface Member { send(msg: ServerMsg): void; readonly address?: string }

export interface RoomsOptions {
  now(): number;
  turn?: TurnConfig;
  /** Receives only a refusal reason and a cumulative counter, never an address or credential. */
  onTurnRefused?(reason: TurnRefusal, count: number): void;
  /** A room with one member lives this long without traffic. A room with two never expires. */
  idleMs: number;
  /** Uniform integer in [0, max). Defaults to a CSPRNG; tests pass a script. */
  randomInt?(max: number): number;
  /** Distinct build ids that may wait in the quick-match queue at once. Default 64. */
  quickKeys?: number;
  /** Listings one owner (the caller's address) may hold in the quick-match queue at once. Default 2. */
  quickPerOwner?: number;
  /** Called with the members of every room a sweep dropped, whichever call ran it (create, join, quick or the timer), so the caller can close their sockets. */
  onExpire?(members: Member[]): void;
  /** How long a seat that was lost with its socket stays reserved for the player who held it. Default 60 s, the client's reconnect window. */
  reserveMs?: number;
}

/** What a link preview shows of a room: its host's name and UI language. */
export interface RoomCard { name: string; lang: SignalLang }

export type CreateResult = { code: string; seat: string } | { error: 'bad-request' };
export type JoinResult = { role: SignalRole; seat: string; ice?: IceServerEntry[] } | { error: 'not-found' | 'full' | 'bad-request' };

export type QuickResult = { code: string; role: SignalRole; waiting: boolean; seat: string; ice?: IceServerEntry[] } | { error: 'bad-request' | 'queue-full' };

export interface Rooms {
  /** `card` is the host's already-sanitized display name and language; rooms made without one have no card. `turnUser` is only a reuse hint, validated when the room pairs. */
  create(member: Member, card?: RoomCard, turnUser?: string): CreateResult;
  /**
   * Takes the free role: guest, or host when the host has left. Every seat has a secret token (`seat` in the result).
   * A seat lost with its socket (`leave` with `keepSeat`) is held for `reserveMs`: only a `join` with its token gets it back, others get `full`.
   */
  join(code: string, member: Member, seat?: string, turnUser?: string): JoinResult;
  /**
   * Atomic quick match: joins the listed room that waits for `build` (role guest, the waiting host hears `peer-joined`),
   * else opens a listed room of its own and waits (`waiting`). At most one room per build is listed; a room leaves the
   * list when it fills, empties or expires.
   * Opening a listing counts against `owner` (`queue-full` beyond `quickPerOwner`); joining one does not.
   */
  quick(member: Member, build: string, owner: string, turnUser?: string): QuickResult;
  /** Issues or reuses TURN only for a current seat in a paired live room. */
  turn(member: Member, turnUser?: string): IceServerEntry[] | undefined;
  /** The card of the live code room `code`, or null when it is unknown, expired, a quick-match room or has no card. Never extends the room's life. */
  card(code: string): RoomCard | null;
  /** Sends `data` to the other member of `from`'s room; false when there is none. */
  relay(from: Member, data: SignalPayload): boolean;
  /** The host says a match runs (`true`) or not. `false` frees a held seat at once. Ignored from anyone but the host. A room never told keeps its seats held always. */
  setMatch(member: Member, running: boolean): void;
  /** Whether `member` is in a room (as host or guest). */
  has(member: Member): boolean;
  /** Removes `member`; the one left behind hears `peer-left`. A room left empty is dropped. `keepSeat`: the member did not choose to go (its socket closed), so its seat waits for it. */
  leave(member: Member, keepSeat?: boolean): void;
  /** Drops every room with one member idle past `idleMs` and returns those members, so the caller can close them. */
  sweep(): Member[];
  readonly size: number;
}

interface Room { turnUsers?: Partial<Record<SignalRole, string>>; card?: RoomCard; host: Member | null; guest: Member | null; lastActivity: number; /** Token of the seat each role holds or last held. */ seats: Record<SignalRole, string>; /** Set by the host: a match runs. Unset (an older client): hold seats always. */ match?: boolean; /** A free seat kept for its last holder until `until`. */ reserved?: { role: SignalRole; until: number }; /** Build id this room is listed under in the quick queue. */ listed?: string; /** Who opened that listing. */ owner?: string }

const MAX_CODE_TRIES = 64;

export function createRooms({ now, idleMs, randomInt: pick = randomInt, quickKeys = 64, quickPerOwner = 2, onExpire, reserveMs = 60_000, turn, onTurnRefused }: RoomsOptions): Rooms {
  const credentials = createTurnCredentials(turn, now, onTurnRefused);
  const rooms = new Map<string, Room>();
  const roomOf = new Map<Member, string>();
  /** Build id -> code of the one listed room waiting for a partner. */
  const queue = new Map<string, string>();
  /** Owner -> number of listings it holds. */
  const listings = new Map<string, number>();
  function delist(code: string, room: Room) {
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
  const other = (room: Room, m: Member) => (room.host === m ? room.guest : room.host);

  const self: Rooms = {
    create(member, card, turnUser) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const seat = randomUUID();
      rooms.set(code, { host: member, guest: null, lastActivity: now(), card, turnUsers: turnUser ? { host: turnUser } : undefined, seats: { host: seat, guest: randomUUID() } });
      roomOf.set(member, code);
      return { code, seat };
    },
    join(code, member, seat, turnUser) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const room = rooms.get(code);
      if (!room) return { error: 'not-found' };
      if (room.host && room.guest) return { error: 'full' };
      const role: SignalRole = room.host === null ? 'host' : 'guest';
      if (room.reserved && now() < room.reserved.until && room.reserved.role === role && seat !== room.seats[role]) return { error: 'full' };
      if (!room.reserved || room.reserved.role !== role || now() >= room.reserved.until) {
        room.seats[role] = randomUUID();
        if (room.turnUsers) delete room.turnUsers[role];
      }
      room.reserved = undefined;
      const waiting = room.host ?? room.guest;
      room[role] = member;
      if (room.host && room.guest) delist(code, room);
      roomOf.set(member, code);
      room.lastActivity = now();
      const waitingIce = waiting ? self.turn(waiting) : undefined;
      waiting?.send({ t: 'peer-joined', ...(waitingIce ? { ice: waitingIce } : {}) });
      const ice = self.turn(member, turnUser);
      return { role, seat: room.seats[role], ...(ice ? { ice } : {}) };
    },
    quick(member, build, owner, turnUser) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const listed = queue.get(build);
      if (listed !== undefined) {
        const room = rooms.get(listed)!;
        const host = room.host!;
        room.guest = member;
        room.seats.guest = randomUUID();
        roomOf.set(member, listed);
        room.lastActivity = now();
        delist(listed, room);
        const hostIce = self.turn(host);
        host.send({ t: 'peer-joined', ...(hostIce ? { ice: hostIce } : {}) });
        const ice = self.turn(member, turnUser);
        return { code: listed, role: 'guest', waiting: false, seat: room.seats.guest, ...(ice ? { ice } : {}) };
      }
      if (queue.size >= quickKeys) return { error: 'queue-full' };
      if ((listings.get(owner) ?? 0) >= quickPerOwner) return { error: 'queue-full' };
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      const seat = randomUUID();
      rooms.set(code, { host: member, guest: null, lastActivity: now(), listed: build, owner, turnUsers: turnUser ? { host: turnUser } : undefined, seats: { host: seat, guest: randomUUID() } });
      listings.set(owner, (listings.get(owner) ?? 0) + 1);
      roomOf.set(member, code);
      queue.set(build, code);
      return { code, role: 'host', waiting: true, seat };
    },
    turn(member, turnUser) {
      self.sweep();
      const room = rooms.get(roomOf.get(member) ?? '');
      if (!room?.host || !room.guest) return undefined;
      const role = room.host === member ? 'host' : room.guest === member ? 'guest' : undefined;
      if (!role) return undefined;
      const ice = credentials.issue(member.address, room.turnUsers?.[role], turnUser);
      if (ice) (room.turnUsers ??= {})[role] = ice[0]!.username!;
      return ice;
    },
    card(code) {
      self.sweep();
      return rooms.get(code)?.card ?? null;
    },
    relay(from, data) {
      const room = rooms.get(roomOf.get(from) ?? '');
      const to = room && other(room, from);
      if (!room || !to) return false;
      room.lastActivity = now();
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
      const left = room.host ?? room.guest;
      if (!left) { delist(code, room); rooms.delete(code); return; }
      room.lastActivity = now();
      room.reserved = keepSeat && room.match !== false ? { role, until: now() + reserveMs } : undefined;
      left.send({ t: 'peer-left' });
    },
    sweep() {
      credentials.prune();
      const expired: Member[] = [];
      for (const [code, room] of rooms) {
        const alone = room.host && room.guest ? null : room.host ?? room.guest;
        if (!alone || now() - room.lastActivity < idleMs) continue;
        delist(code, room);
        rooms.delete(code);
        roomOf.delete(alone);
        expired.push(alone);
      }
      if (expired.length > 0) onExpire?.(expired);
      return expired;
    },
    setMatch(member, running) {
      const room = rooms.get(roomOf.get(member) ?? '');
      if (!room || room.host !== member) return;
      room.match = running;
      if (!running) room.reserved = undefined;
    },
    has(member) { return roomOf.has(member); },
    get size() { return rooms.size; },
  };
  return self;
}

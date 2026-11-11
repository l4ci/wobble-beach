import { randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type ServerMsg, type SignalLang, type SignalPayload, type SignalRole } from '@wobble/shared';

/** One end of a connection, as the rooms see it. */
export interface Member { send(msg: ServerMsg): void }

export interface RoomsOptions {
  now(): number;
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
}

/** What a link preview shows of a room: its host's name and UI language. */
export interface RoomCard { name: string; lang: SignalLang }

export type CreateResult = { code: string } | { error: 'bad-request' };
export type JoinResult = { role: SignalRole } | { error: 'not-found' | 'full' | 'bad-request' };

export type QuickResult = { code: string; role: SignalRole; waiting: boolean } | { error: 'bad-request' | 'queue-full' };

export interface Rooms {
  /** `card` is the host's already-sanitized display name and language; rooms made without one have no card. */
  create(member: Member, card?: RoomCard): CreateResult;
  /** Takes the free role: guest, or host when the host has left. */
  join(code: string, member: Member): JoinResult;
  /**
   * Atomic quick match: joins the listed room that waits for `build` (role guest, the waiting host hears `peer-joined`),
   * else opens a listed room of its own and waits (`waiting`). At most one room per build is listed; a room leaves the
   * list when it fills, empties or expires.
   * Opening a listing counts against `owner` (`queue-full` beyond `quickPerOwner`); joining one does not.
   */
  quick(member: Member, build: string, owner: string): QuickResult;
  /** The card of the live code room `code`, or null when it is unknown, expired, a quick-match room or has no card. Never extends the room's life. */
  card(code: string): RoomCard | null;
  /** Sends `data` to the other member of `from`'s room; false when there is none. */
  relay(from: Member, data: SignalPayload): boolean;
  /** Whether `member` is in a room (as host or guest). */
  has(member: Member): boolean;
  /** Removes `member`; the one left behind hears `peer-left`. A room left empty is dropped. */
  leave(member: Member): void;
  /** Drops every room with one member idle past `idleMs` and returns those members, so the caller can close them. */
  sweep(): Member[];
  readonly size: number;
}

interface Room { card?: RoomCard; host: Member | null; guest: Member | null; lastActivity: number; /** Build id this room is listed under in the quick queue. */ listed?: string; /** Who opened that listing. */ owner?: string }

const MAX_CODE_TRIES = 64;

export function createRooms({ now, idleMs, randomInt: pick = randomInt, quickKeys = 64, quickPerOwner = 2, onExpire }: RoomsOptions): Rooms {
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
    create(member, card) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      rooms.set(code, { host: member, guest: null, lastActivity: now(), card });
      roomOf.set(member, code);
      return { code };
    },
    join(code, member) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const room = rooms.get(code);
      if (!room) return { error: 'not-found' };
      if (room.host && room.guest) return { error: 'full' };
      const role: SignalRole = room.host === null ? 'host' : 'guest';
      const waiting = room.host ?? room.guest;
      room[role] = member;
      if (room.host && room.guest) delist(code, room);
      roomOf.set(member, code);
      room.lastActivity = now();
      waiting?.send({ t: 'peer-joined' });
      return { role };
    },
    quick(member, build, owner) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const listed = queue.get(build);
      if (listed !== undefined) {
        const room = rooms.get(listed)!;
        const host = room.host!;
        room.guest = member;
        roomOf.set(member, listed);
        room.lastActivity = now();
        delist(listed, room);
        host.send({ t: 'peer-joined' });
        return { code: listed, role: 'guest', waiting: false };
      }
      if (queue.size >= quickKeys) return { error: 'queue-full' };
      if ((listings.get(owner) ?? 0) >= quickPerOwner) return { error: 'queue-full' };
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      rooms.set(code, { host: member, guest: null, lastActivity: now(), listed: build, owner });
      listings.set(owner, (listings.get(owner) ?? 0) + 1);
      roomOf.set(member, code);
      queue.set(build, code);
      return { code, role: 'host', waiting: true };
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
    leave(member) {
      const code = roomOf.get(member);
      if (code === undefined) return;
      roomOf.delete(member);
      const room = rooms.get(code)!;
      if (room.host === member) room.host = null; else room.guest = null;
      const left = room.host ?? room.guest;
      if (!left) { delist(code, room); rooms.delete(code); return; }
      room.lastActivity = now();
      left.send({ t: 'peer-left' });
    },
    sweep() {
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
    has(member) { return roomOf.has(member); },
    get size() { return rooms.size; },
  };
  return self;
}

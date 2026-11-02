import { randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type ServerMsg, type SignalPayload, type SignalRole } from '@wobble/shared';

/** One end of a connection, as the rooms see it. */
export interface Member { send(msg: ServerMsg): void }

export interface RoomsOptions {
  now(): number;
  /** A room with one member lives this long without traffic. A room with two never expires. */
  idleMs: number;
  /** Uniform integer in [0, max). Defaults to a CSPRNG; tests pass a script. */
  randomInt?(max: number): number;
}

export type CreateResult = { code: string } | { error: 'bad-request' };
export type JoinResult = { role: SignalRole } | { error: 'not-found' | 'full' | 'bad-request' };

export interface Rooms {
  create(member: Member): CreateResult;
  /** Takes the free role: guest, or host when the host has left. */
  join(code: string, member: Member): JoinResult;
  /** Sends `data` to the other member of `from`'s room; false when there is none. */
  relay(from: Member, data: SignalPayload): boolean;
  /** Removes `member`; the one left behind hears `peer-left`. A room left empty is dropped. */
  leave(member: Member): void;
  /** Drops every room with one member idle past `idleMs` and returns those members, so the caller can close them. */
  sweep(): Member[];
  readonly size: number;
}

interface Room { host: Member | null; guest: Member | null; lastActivity: number }

const MAX_CODE_TRIES = 64;

export function createRooms({ now, idleMs, randomInt: pick = randomInt }: RoomsOptions): Rooms {
  const rooms = new Map<string, Room>();
  const roomOf = new Map<Member, string>();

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
    create(member) {
      if (roomOf.has(member)) return { error: 'bad-request' };
      self.sweep();
      const code = newCode();
      if (!code) return { error: 'bad-request' };
      rooms.set(code, { host: member, guest: null, lastActivity: now() });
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
      roomOf.set(member, code);
      room.lastActivity = now();
      waiting?.send({ t: 'peer-joined' });
      return { role };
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
      if (!left) { rooms.delete(code); return; }
      room.lastActivity = now();
      left.send({ t: 'peer-left' });
    },
    sweep() {
      const expired: Member[] = [];
      for (const [code, room] of rooms) {
        const alone = room.host && room.guest ? null : room.host ?? room.guest;
        if (!alone || now() - room.lastActivity < idleMs) continue;
        rooms.delete(code);
        roomOf.delete(alone);
        expired.push(alone);
      }
      return expired;
    },
    get size() { return rooms.size; },
  };
  return self;
}

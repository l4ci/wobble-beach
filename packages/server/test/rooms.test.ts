import { RECONNECT_MS, ROOM_CODE_ALPHABET, type ServerMsg } from '@wobble/shared';
import { describe, expect, it } from 'vitest';
import { SIGNAL_IDLE_MS } from '../src/config';
import { createRooms, type Member } from '../src/rooms';

function setup(idleMs = 1000, picks?: number[]) {
  let now = 0;
  const queue = picks ? [...picks] : null;
  let n = 0;
  const rooms = createRooms({ now: () => now, idleMs, randomInt: max => (queue ? queue.shift()! : (n += 7) % max) });
  return { rooms, advance: (ms: number) => { now += ms; } };
}
function member(): Member & { got: ServerMsg[] } {
  const got: ServerMsg[] = [];
  return { got, send: m => { got.push(m); } };
}
const codeOf = (r: ReturnType<ReturnType<typeof setup>['rooms']['create']>) => { if (!('code' in r)) throw new Error(r.error); return r.code; };

describe('rooms', () => {
  it('creates a 4-character code from the alphabet', () => {
    const { rooms } = setup();
    const code = codeOf(rooms.create(member()));
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
  });

  it('gives another code on a collision with a living room', () => {
    const { rooms } = setup(1000, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
    expect(codeOf(rooms.create(member()))).toBe('AAAA');
    expect(codeOf(rooms.create(member()))).toBe('BBBB');
  });

  it('answers an unknown code with not-found and a third member with full', () => {
    const { rooms } = setup();
    const code = codeOf(rooms.create(member()));
    expect(rooms.join('ZZZZ', member())).toEqual({ error: 'not-found' });
    expect(rooms.join(code, member())).toEqual({ role: 'guest' });
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
  });

  it('does not let one member sit in two rooms', () => {
    const { rooms } = setup();
    const a = member();
    const code = codeOf(rooms.create(a));
    expect(rooms.create(a)).toEqual({ error: 'bad-request' });
    expect(rooms.join(code, a)).toEqual({ error: 'bad-request' });
  });

  it('relays only to the other member', () => {
    const { rooms } = setup();
    const host = member(), guest = member(), stranger = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    host.got.length = 0;
    expect(rooms.relay(host, { kind: 'offer', sdp: 'x' })).toBe(true);
    expect(guest.got).toEqual([{ t: 'signal', data: { kind: 'offer', sdp: 'x' } }]);
    expect(host.got).toEqual([]);
    expect(rooms.relay(stranger, { kind: 'offer', sdp: 'y' })).toBe(false);
  });

  it('tells the host when the guest leaves and gives a new join the guest role', () => {
    const { rooms } = setup();
    const host = member(), guest = member(), next = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    expect(host.got).toEqual([{ t: 'peer-joined' }]);
    rooms.leave(guest);
    expect(host.got).toEqual([{ t: 'peer-joined' }, { t: 'peer-left' }]);
    expect(rooms.join(code, next)).toEqual({ role: 'guest' });
    expect(host.got.at(-1)).toEqual({ t: 'peer-joined' });
  });

  it('gives a joiner the host role when the host left', () => {
    const { rooms } = setup();
    const host = member(), guest = member(), next = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(host);
    expect(guest.got.at(-1)).toEqual({ t: 'peer-left' });
    expect(rooms.join(code, next)).toEqual({ role: 'host' });
  });

  it('expires a room with one member after idleMs and drops an empty room at once', () => {
    const { rooms, advance } = setup(1000);
    const lone = member();
    const code = codeOf(rooms.create(lone));
    advance(999);
    expect(rooms.sweep()).toEqual([]);
    advance(1);
    expect(rooms.sweep()).toEqual([lone]);
    expect(rooms.join(code, member())).toEqual({ error: 'not-found' });

    const a = member(), b = member();
    const full = codeOf(rooms.create(a));
    rooms.join(full, b);
    rooms.leave(a);
    rooms.leave(b);
    expect(rooms.size).toBe(0);
    expect(rooms.join(full, member())).toEqual({ error: 'not-found' });
  });

  it('keeps a room with two members however long it is quiet, and traffic keeps a lone room alive', () => {
    const { rooms, advance } = setup(1000);
    const a = member(), b = member();
    const code = codeOf(rooms.create(a));
    rooms.join(code, b);
    advance(10_000);
    expect(rooms.sweep()).toEqual([]);
    rooms.leave(b);
    advance(900);
    expect(rooms.sweep()).toEqual([]);
    advance(100);
    expect(rooms.sweep()).toEqual([a]);
  });

  it('does not sweep a room with one member within the reconnect window, for a rejoin under the same code', () => {
    const { rooms, advance } = setup(SIGNAL_IDLE_MS);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(guest);   // the guest's link dropped: it leaves and joins again
    advance(RECONNECT_MS);
    expect(rooms.sweep()).toEqual([]);
    const again = member();
    expect(rooms.join(code, again)).toEqual({ role: 'guest' });
    expect(host.got.at(-1)).toEqual({ t: 'peer-joined' });
    expect(SIGNAL_IDLE_MS).toBeGreaterThan(RECONNECT_MS);
  });

  it('keeps the room while the host is away: the guest stays a member, the host joins back as host and the guest hears it', () => {
    const { rooms, advance } = setup(SIGNAL_IDLE_MS);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(host);   // the host's socket died with its link
    advance(RECONNECT_MS);
    expect(rooms.sweep()).toEqual([]);
    expect(rooms.relay(guest, { kind: 'ready', listener: 1 })).toBe(false);   // nobody to hear it yet: the client waits for peer-joined
    const back = member();
    expect(rooms.join(code, back)).toEqual({ role: 'host' });
    expect(guest.got.at(-1)).toEqual({ t: 'peer-joined' });
    expect(rooms.relay(guest, { kind: 'ready', listener: 1 })).toBe(true);
    expect(back.got.at(-1)).toEqual({ t: 'signal', data: { kind: 'ready', listener: 1 } });
  });
});

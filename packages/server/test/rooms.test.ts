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
    expect(rooms.join(code, member())).toEqual({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, next)).toEqual({ role: 'guest', seat: expect.any(String) });
    expect(host.got.at(-1)).toEqual({ t: 'peer-joined' });
  });

  it('gives a joiner the host role when the host left', () => {
    const { rooms } = setup();
    const host = member(), guest = member(), next = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(host);
    expect(guest.got.at(-1)).toEqual({ t: 'peer-left' });
    expect(rooms.join(code, next)).toEqual({ role: 'host', seat: expect.any(String) });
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
    expect(rooms.join(code, again)).toEqual({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, back)).toEqual({ role: 'host', seat: expect.any(String) });
    expect(guest.got.at(-1)).toEqual({ t: 'peer-joined' });
    expect(rooms.relay(guest, { kind: 'ready', listener: 1 })).toBe(true);
    expect(back.got.at(-1)).toEqual({ t: 'signal', data: { kind: 'ready', listener: 1 } });
  });
});

describe('rooms: quick match', () => {
  const seated = (r: ReturnType<ReturnType<typeof setup>['rooms']['quick']>) => { if ('error' in r) throw new Error(r.error); return r; };

  it('pairs the next seeker with the waiting one; the one after waits anew', () => {
    const { rooms } = setup();
    const a = member(), b = member(), c = member(), d = member();
    const first = seated(rooms.quick(a, 'x', 'o'));
    expect(first).toMatchObject({ role: 'host', waiting: true });
    const second = seated(rooms.quick(b, 'x', 'o'));
    expect(second).toEqual({ code: first.code, role: 'guest', waiting: false, seat: expect.any(String) });
    expect(a.got).toEqual([{ t: 'peer-joined' }]);
    const third = seated(rooms.quick(c, 'x', 'o'));
    expect(third).toMatchObject({ role: 'host', waiting: true });
    expect(third.code).not.toBe(first.code);
    expect(seated(rooms.quick(d, 'x', 'o')).code).toBe(third.code);
  });

  it('makes the next seeker wait when the waiting one left, not meet a ghost', () => {
    const { rooms } = setup();
    const a = member(), b = member();
    seated(rooms.quick(a, 'x', 'o'));
    rooms.leave(a);
    expect(seated(rooms.quick(b, 'x', 'o'))).toMatchObject({ role: 'host', waiting: true });
    expect(rooms.size).toBe(1);
  });

  it('lets a waiting room expire after idleMs and then a new seeker waits', () => {
    const { rooms, advance } = setup(1000);
    const a = member(), b = member();
    seated(rooms.quick(a, 'x', 'o'));
    advance(1000);
    expect(seated(rooms.quick(b, 'x', 'o'))).toMatchObject({ role: 'host', waiting: true });
  });

  it('keeps builds apart', () => {
    const { rooms } = setup();
    const a = member(), b = member();
    const first = seated(rooms.quick(a, 'aaa', 'o'));
    const second = seated(rooms.quick(b, 'bbb', 'o'));
    expect(second).toMatchObject({ role: 'host', waiting: true });
    expect(second.code).not.toBe(first.code);
  });

  it('unlists a room a friend joined by code: the next seeker waits anew', () => {
    const { rooms } = setup();
    const a = member(), friend = member(), b = member();
    const first = seated(rooms.quick(a, 'x', 'o'));
    expect(rooms.join(first.code, friend)).toEqual({ role: 'guest', seat: expect.any(String) });
    const next = seated(rooms.quick(b, 'x', 'o'));
    expect(next).toMatchObject({ role: 'host', waiting: true });
    expect(next.code).not.toBe(first.code);
  });

  it('refuses a new build beyond quickKeys with queue-full; a listed build still pairs', () => {
    let n = 0;
    const rooms = createRooms({ now: () => 0, idleMs: 1000, quickKeys: 2, randomInt: max => (n += 7) % max });
    const a = member(), b = member(), c = member(), d = member();
    rooms.quick(a, 'one', 'o'); rooms.quick(b, 'two', 'o');
    expect(rooms.quick(c, 'three', 'o')).toEqual({ error: 'queue-full' });
    expect(rooms.quick(d, 'one', 'o')).toMatchObject({ role: 'guest', waiting: false, seat: expect.any(String) });
  });

  it('caps the listings of one owner at quickPerOwner; another owner still lists and pairs', () => {
    let n = 0;
    const rooms = createRooms({ now: () => 0, idleMs: 1000, quickKeys: 64, quickPerOwner: 2, randomInt: max => (n += 7) % max });
    const [a, b, c, d, e] = [member(), member(), member(), member(), member()];
    expect(rooms.quick(a, 'junk-1', '1.1.1.1')).toMatchObject({ waiting: true });
    expect(rooms.quick(b, 'junk-2', '1.1.1.1')).toMatchObject({ waiting: true });
    expect(rooms.quick(c, 'junk-3', '1.1.1.1')).toEqual({ error: 'queue-full' });
    expect(rooms.quick(d, 'real', '2.2.2.2')).toMatchObject({ waiting: true });
    expect(rooms.quick(e, 'real', '3.3.3.3')).toMatchObject({ role: 'guest', waiting: false, seat: expect.any(String) });
  });

  it('frees an owner slot when a listing fills, empties or expires', () => {
    let n = 0, now = 0;
    const rooms = createRooms({ now: () => now, idleMs: 1000, quickPerOwner: 1, randomInt: max => (n += 7) % max });
    const [a, b, c, d] = [member(), member(), member(), member()];
    rooms.quick(a, 'x', 'ip');
    expect(rooms.quick(b, 'y', 'ip')).toEqual({ error: 'queue-full' });
    rooms.quick(c, 'x', 'other');            // fills a's listing
    expect(rooms.quick(b, 'y', 'ip')).toMatchObject({ waiting: true });
    rooms.leave(b);                           // empties it
    expect(rooms.quick(b, 'y', 'ip')).toMatchObject({ waiting: true });
    now = 5000;                               // expires it
    expect(rooms.quick(d, 'z', 'ip')).toMatchObject({ waiting: true });
  });

  it('does not seat a member twice', () => {
    const { rooms } = setup();
    const a = member();
    seated(rooms.quick(a, 'x', 'o'));
    expect(rooms.quick(a, 'x', 'o')).toEqual({ error: 'bad-request' });
  });

  it('reports the members of every room a create, join or quick swept, not only a timer sweep', () => {
    let now = 0;
    const expired: Member[][] = [];
    const rooms = createRooms({ now: () => now, idleMs: 1000, randomInt: (() => { let n = 0; return (max: number) => (n += 7) % max; })(), onExpire: ms => expired.push(ms) });
    const a = member(), b = member(), c = member(), d = member();
    rooms.quick(a, 'x', 'o'); now = 1000;
    rooms.quick(b, 'x', 'o');
    expect(expired).toEqual([[a]]);
    now = 3000;
    rooms.create(c);
    expect(expired).toEqual([[a], [b]]);
    now = 5000;
    rooms.join('ZZZZ', d);
    expect(expired).toEqual([[a], [b], [c]]);
  });
});

describe('rooms: seats', () => {
  function seats(reserveMs = 1000) {
    let now = 0;
    const rooms = createRooms({ now: () => now, idleMs: 60_000, reserveMs });
    return { rooms, advance: (ms: number) => { now += ms; } };
  }
  const seatOf = (r: { seat: string } | { error: string }) => { if (!('seat' in r)) throw new Error(r.error); return r.seat; };

  it('holds a seat lost with its socket for its player and refuses a stranger, until the reservation ends', () => {
    const { rooms, advance } = seats(1000);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    const seat = seatOf(rooms.join(code, guest));
    rooms.leave(guest, true);
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
    expect(rooms.join(code, member(), 'wrong')).toEqual({ error: 'full' });
    const back = member();
    expect(rooms.join(code, back, seat)).toEqual({ role: 'guest', seat });
    rooms.leave(back, true);
    advance(1000);
    expect(rooms.join(code, member())).toEqual({ role: 'guest', seat: expect.any(String) });
  });

  it('holds the host seat the same way when the host drops', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const created = rooms.create(host);
    const code = codeOf(created);
    const hostSeat = seatOf(created as { seat: string });
    rooms.join(code, guest);
    rooms.leave(host, true);
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
    expect(rooms.join(code, member(), hostSeat)).toEqual({ role: 'host', seat: hostSeat });
  });

  it('frees a seat at once when its player leaves on purpose', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(guest);
    expect(rooms.join(code, member())).toEqual({ role: 'guest', seat: expect.any(String) });
  });

  it('holds a lost seat only while the host says a match runs: lobby frees it, match holds it, the end frees it', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.setMatch(host, false);
    const first = seatOf(rooms.join(code, guest));
    rooms.leave(guest, true);
    const second = member();
    expect(rooms.join(code, second)).toEqual({ role: 'guest', seat: expect.any(String) });   // lobby: anyone takes it at once
    rooms.setMatch(host, true);
    rooms.leave(second, true);
    expect(rooms.join(code, member())).toEqual({ error: 'full' });   // match: held
    expect(rooms.join(code, member(), first)).toEqual({ error: 'full' });   // a token of an earlier seat does not fit
    rooms.setMatch(host, false);   // the match ended
    expect(rooms.join(code, member())).toEqual({ role: 'guest', seat: expect.any(String) });
  });

  it('only the host sets the match state; a room never told holds always', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.setMatch(guest, false);
    rooms.leave(guest, true);
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
  });

  it('ignores a seat token for a seat that is not reserved: a first join works as before', () => {
    const { rooms } = seats();
    const code = codeOf(rooms.create(member()));
    expect(rooms.join(code, member(), 'anything')).toEqual({ role: 'guest', seat: expect.any(String) });
  });
});

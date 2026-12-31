import { weeklyEventAt, RECONNECT_MS, ROOM_CODE_ALPHABET, type ServerMsg } from '@wobble/shared';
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
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, next)).toMatchObject({ role: 'guest', seat: expect.any(String) });
    expect(host.got.at(-1)).toEqual({ t: 'peer-joined' });
  });

  it('gives a joiner the host role when the host left', () => {
    const { rooms } = setup();
    const host = member(), guest = member(), next = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(host);
    expect(guest.got.at(-1)).toEqual({ t: 'peer-left' });
    expect(rooms.join(code, next)).toMatchObject({ role: 'host', seat: expect.any(String) });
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

  it('expires a silent paired lobby and removes both memberships at the idle boundary', () => {
    const { rooms, advance } = setup(1000);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    advance(999);
    expect(rooms.sweep()).toEqual([]);
    advance(1);
    expect(rooms.sweep()).toEqual([host, guest]);
    expect(rooms.has(host)).toBe(false);
    expect(rooms.has(guest)).toBe(false);
    expect(rooms.size).toBe(0);
    expect(rooms.join(code, member())).toEqual({ error: 'not-found' });
  });

  it('keeps a running room with two members however long it is quiet, and expires a lone room', () => {
    const { rooms, advance } = setup(1000);
    const a = member(), b = member();
    const code = codeOf(rooms.create(a));
    rooms.join(code, b);
    rooms.setMatch(a, true);
    advance(10_000);
    expect(rooms.sweep()).toEqual([]);
    rooms.leave(b);
    advance(900);
    expect(rooms.sweep()).toEqual([]);
    advance(100);
    expect(rooms.sweep()).toEqual([a]);
  });

  it('keeps an explicitly non-running pair after a signal exchange', () => {
    const { rooms, advance } = setup(1000);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.setMatch(host, false);
    advance(900);
    expect(rooms.relay(host, { kind: 'offer', sdp: 'setup' })).toBe(true);
    advance(100);
    expect(rooms.sweep()).toEqual([]);
    advance(900);
    expect(rooms.sweep()).toEqual([]);
    expect(rooms.codeOf(host)).toBe(code);
    expect(rooms.codeOf(guest)).toBe(code);
  });

  it('gives a finished match that never relayed a full lobby idle window', () => {
    const { rooms, advance } = setup(1000);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.setMatch(host, true);
    advance(10_000);
    rooms.setMatch(host, false);
    expect(rooms.sweep()).toEqual([]);
    advance(999);
    expect(rooms.sweep()).toEqual([]);
    advance(1);
    expect(rooms.sweep()).toEqual([host, guest]);
  });

  it('keeps a relayed legacy pair that never declared its match state', () => {
    const { rooms, advance } = setup(1000);
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.relay(host, { kind: 'offer', sdp: 'legacy setup' });
    advance(10_000);
    expect(rooms.sweep()).toEqual([]);
    expect(rooms.has(host)).toBe(true);
    expect(rooms.has(guest)).toBe(true);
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
    expect(rooms.join(code, again)).toMatchObject({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, back)).toMatchObject({ role: 'host', seat: expect.any(String) });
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
    expect(rooms.join(first.code, friend)).toMatchObject({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, back, seat)).toMatchObject({ role: 'guest', seat });
    rooms.leave(back, true);
    advance(1000);
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest', seat: expect.any(String) });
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
    expect(rooms.join(code, member(), hostSeat)).toMatchObject({ role: 'host', seat: hostSeat });
  });

  it('frees a seat at once when its player leaves on purpose', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.join(code, guest);
    rooms.leave(guest);
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest', seat: expect.any(String) });
  });

  it('holds a lost seat only while the host says a match runs: lobby frees it, match holds it, the end frees it', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host));
    rooms.setMatch(host, false);
    const first = seatOf(rooms.join(code, guest));
    rooms.leave(guest, true);
    const second = member();
    expect(rooms.join(code, second)).toMatchObject({ role: 'guest', seat: expect.any(String) });   // lobby: anyone takes it at once
    rooms.setMatch(host, true);
    rooms.leave(second, true);
    expect(rooms.join(code, member())).toEqual({ error: 'full' });   // match: held
    expect(rooms.join(code, member(), first)).toEqual({ error: 'full' });   // a token of an earlier seat does not fit
    rooms.setMatch(host, false);   // the match ended
    expect(rooms.join(code, member())).toMatchObject({ role: 'guest', seat: expect.any(String) });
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

  it.each(['host', 'guest'] as const)('gives the %s its seat on a new socket while the dead socket still holds it (#2931)', role => {
    const { rooms } = seats();
    const old = { host: member(), guest: member() };
    const created = rooms.create(old.host), code = codeOf(created);
    const seat = { host: seatOf(created as { seat: string }), guest: seatOf(rooms.join(code, old.guest)) };
    rooms.setMatch(old.host, true);
    const peer = old[role === 'host' ? 'guest' : 'host'], back = member();
    peer.got.length = 0;
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
    expect(rooms.join(code, member(), 'wrong')).toEqual({ error: 'full' });
    expect(rooms.join(code, back, seat[role])).toMatchObject({ role, seat: seat[role], peer: true });
    expect(peer.got).toEqual([{ t: 'peer-joined' }]);
    expect(rooms.has(old[role])).toBe(false);
    rooms.leave(old[role], true);   // the server drops the dead socket later: nobody in the room notices
    expect(peer.got).toEqual([{ t: 'peer-joined' }]);
    rooms.relay(peer, { kind: 'ready', listener: 1 });
    expect(back.got).toEqual([{ t: 'signal', data: { kind: 'ready', listener: 1 } }]);
    expect(old[role].got.filter(m => m.t === 'signal')).toEqual([]);
  });

  it('keeps the lost seat of the other player when a lone player comes back beside its own dead socket (#2931)', () => {
    const { rooms } = seats();
    const host = member(), guest = member();
    const created = rooms.create(host), code = codeOf(created);
    const hostSeat = seatOf(created as { seat: string }), guestSeat = seatOf(rooms.join(code, guest));
    rooms.setMatch(host, true);
    rooms.leave(guest, true);
    expect(rooms.join(code, member(), hostSeat)).toMatchObject({ role: 'host', seat: hostSeat, peer: false });
    expect(rooms.join(code, member())).toEqual({ error: 'full' });
    expect(rooms.join(code, member(), guestSeat)).toMatchObject({ role: 'guest', seat: guestSeat, peer: true });
  });

  it('gives the holder of an occupied seat that seat, also in a room with one player (#3210)', () => {
    const { rooms } = seats();
    const host = member(), created = rooms.create(host), code = codeOf(created);
    expect(rooms.join(code, member(), seatOf(created as { seat: string }))).toMatchObject({ role: 'host', peer: false });
    expect(rooms.has(host)).toBe(false);
  });

  it('ignores a seat token for a seat that is not reserved: a first join works as before', () => {
    const { rooms } = seats();
    const code = codeOf(rooms.create(member()));
    expect(rooms.join(code, member(), 'anything')).toMatchObject({ role: 'guest', seat: expect.any(String) });
  });
});


describe('rooms: weekly events', () => {
  function eventRooms(options: { quickKeys?: number; quickPerOwner?: number } = {}) {
    let now = Date.parse('2026-11-15T23:59:59Z');
    let n = 0;
    const expired: string[] = [];
    const rooms = createRooms({ now: () => now, idleMs: 600_000, randomInt: max => (n += 7) % max,
      onExpire: (members, reason) => { for (const m of members) { m.send({ t: 'error', code: reason ?? 'expired' }); expired.push(reason ?? 'expired'); } }, ...options });
    return { rooms, event: weeklyEventAt(now), advance: (ms: number) => { now += ms; }, current: () => weeklyEventAt(now), expired };
  }

  it('isolates Standard, event, and builds while canonicalizing rules', () => {
    const { rooms, event } = eventRooms();
    const host = member(), guest = member();
    const a = rooms.quick(host, 'a', 'host', undefined, { ...event, rules: { ball: 99 } } as unknown as typeof event);
    const standard = rooms.quick(member(), 'a', 'standard');
    const different = rooms.quick(member(), 'b', 'other', undefined, event);
    expect(a).toMatchObject({ waiting: true, playlist: event, serverTime: expect.any(Number) });
    expect(standard).toMatchObject({ waiting: true });
    expect(different).toMatchObject({ waiting: true });
    expect(rooms.quick(guest, 'a', 'guest', undefined, event)).toMatchObject({ waiting: false, playlist: event });
    expect(host.got).toEqual([expect.objectContaining({ t: 'peer-joined', playlist: event, serverTime: expect.any(Number) })]);
  });

  it('rejects invalid versions, future events and expired requests without allocating', () => {
    const { rooms, event, advance, current } = eventRooms();
    expect(rooms.create(member(), undefined, undefined, { ...event, catalogVersion: 99 } as unknown as typeof event)).toEqual({ error: 'event-unavailable' });
    const future = weeklyEventAt(event.endsAt);
    expect(rooms.quick(member(), 'a', 'x', undefined, future)).toEqual({ error: 'event-unavailable' });
    advance(1000);
    expect(current()).toEqual(future);
    expect(rooms.quick(member(), 'a', 'x', undefined, event)).toEqual({ error: 'event-expired' });
    expect(rooms.size).toBe(0);
  });

  it('enforces aggregate playlist bucket and owner caps', () => {
    const { rooms, event } = eventRooms({ quickKeys: 2, quickPerOwner: 1 });
    rooms.quick(member(), 'a', 'same');
    expect(rooms.quick(member(), 'a', 'same', undefined, event)).toEqual({ error: 'queue-full' });
    expect(rooms.quick(member(), 'a', 'other', undefined, event)).toMatchObject({ waiting: true });
    expect(rooms.quick(member(), 'b', 'third')).toEqual({ error: 'queue-full' });
    expect(rooms.quick(member(), 'a', 'same', undefined, event)).toMatchObject({ waiting: false });
  });

  it('expires unpaired rooms at reset and frees their listing caps', () => {
    const { rooms, event, advance, current, expired } = eventRooms({ quickKeys: 1, quickPerOwner: 1 });
    const host = member();
    rooms.quick(host, 'a', 'same', undefined, event);
    advance(1000);
    expect(rooms.sweep()).toEqual([host]);
    expect(expired).toEqual(['event-expired']);
    expect(rooms.quick(member(), 'a', 'same', undefined, current())).toMatchObject({ waiting: true });
  });

  it('allows a bounded initial admission but never a new stranger after expiry', () => {
    const { rooms, event, advance } = eventRooms();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host, undefined, undefined, event));
    expect(rooms.join(code, guest)).toMatchObject({ role: 'guest', playlist: event });
    advance(1001);
    expect(rooms.setMatch(host, true)).toBeUndefined();
    advance(45_000);
    expect(rooms.setMatch(host, true)).toBeUndefined(); // Running snapshot is unchanged.
    rooms.setMatch(host, false);
    expect(rooms.setMatch(host, true)).toBe('event-expired');
    rooms.leave(guest);
    expect(rooms.join(code, member())).toEqual({ error: 'event-expired' });
  });

  it('rejects initial kickoff after admission grace', () => {
    const { rooms, event, advance } = eventRooms();
    const host = member();
    const code = codeOf(rooms.create(host, undefined, undefined, event));
    rooms.join(code, member());
    advance(46_000);
    expect(rooms.setMatch(host, true)).toBe('event-expired');
  });

  it('keeps running and settling token reconnects on their captured event', () => {
    for (const running of [true, false]) {
      const { rooms, event, advance } = eventRooms();
      const host = member(), guest = member();
      const code = codeOf(rooms.create(host, undefined, undefined, event));
      const joined = rooms.join(code, guest);
      if ('error' in joined) throw new Error(joined.error);
      rooms.setMatch(host, true);
      advance(1000);
      if (!running) rooms.setMatch(host, false);
      rooms.leave(guest, true);
      expect(rooms.join(code, member())).toEqual({ error: 'event-expired' });
      expect(rooms.join(code, member(), joined.seat)).toMatchObject({ role: 'guest', playlist: event });
    }
  });

  it('refreshes only paired non-running event rooms from their host and notifies both', () => {
    const { rooms, event, advance, current } = eventRooms();
    const host = member(), guest = member();
    const code = codeOf(rooms.create(host, undefined, undefined, event));
    expect(rooms.playlist(host, event)).toBe('bad-request');
    rooms.join(code, guest);
    rooms.setMatch(host, true);
    advance(1000);
    const next = current();
    expect(rooms.playlist(host, next)).toBe('bad-request');
    rooms.setMatch(host, false);
    expect(rooms.playlist(guest, next)).toBe('bad-request');
    expect(rooms.playlist(host, event)).toBe('event-expired');
    expect(rooms.playlist(host, next)).toBeUndefined();
    expect(host.got.at(-1)).toEqual({ t: 'playlist', playlist: next, serverTime: next.startsAt });
    expect(guest.got.at(-1)).toEqual(host.got.at(-1));
    expect(rooms.setMatch(host, true)).toBeUndefined();
    const plain = member();
    rooms.join(codeOf(rooms.create(plain)), member());
    expect(rooms.playlist(plain, next)).toBe('bad-request');
  });
});


it('retains an event seat lost during gameplay when the host enters settlement', () => {
  let now = Date.parse('2026-11-15T23:59:59Z');
  const event = weeklyEventAt(now);
  const rooms = createRooms({ now: () => now, idleMs: 600_000 });
  const host = member(), guest = member();
  const created = rooms.create(host, undefined, undefined, event);
  if ('error' in created) throw new Error(created.error);
  const joined = rooms.join(created.code, guest);
  if ('error' in joined) throw new Error(joined.error);
  rooms.setMatch(host, true);
  rooms.leave(guest, true);
  now += 1000;
  rooms.setMatch(host, false);
  expect(rooms.join(created.code, member(), joined.seat)).toMatchObject({ role: 'guest', playlist: event });
  rooms.leave(host, true);
  expect(rooms.join(created.code, member(), created.seat)).toMatchObject({ role: 'host', playlist: event });
});

describe('2982 online playtest', () => {
  it('pairs playtest players with each other only, and gives nobody else the match to watch', () => {
    const seen: (string | null | undefined)[] = [];
    const rooms = createRooms({ now: () => 0, idleMs: 1000, onRoom: (_code, room) => { if (room) seen.push(room.kind); } });
    const [normal, tester, second, third] = [member(), member(), member(), member()];
    expect(rooms.quick(normal, 'x', 'o1')).toMatchObject({ waiting: true });
    const waiting = rooms.quick(tester, 'x', 'o2', undefined, undefined, true);
    expect(waiting).toMatchObject({ waiting: true });
    seen.length = 0;
    expect(rooms.quick(second, 'x', 'o3', undefined, undefined, true)).toMatchObject({ waiting: false, code: 'code' in waiting ? waiting.code : '' });
    expect(seen.every(kind => kind === null)).toBe(true);
    expect(rooms.quick(third, 'x', 'o4')).toMatchObject({ waiting: false });
  });
  it('a playtest search counts against the same limits as any other', () => {
    const rooms = createRooms({ now: () => 0, idleMs: 1000, quickKeys: 1 });
    expect(rooms.quick(member(), 'x', 'o1')).toMatchObject({ waiting: true });
    expect(rooms.quick(member(), 'x', 'o2', undefined, undefined, true)).toEqual({ error: 'queue-full' });
  });
});

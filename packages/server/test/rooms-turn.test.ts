import { createHmac } from 'node:crypto';
import { type IceServerEntry, type ServerMsg } from '@wobble/shared';
import { describe, expect, it, vi } from 'vitest';
import { TURN_USERS_PER_ADDRESS } from '../src/config';
import { createRooms, type Member } from '../src/rooms';

const turn = { urls: ['turn:relay.example:3478?transport=udp'], secret: 'a'.repeat(32) };
const ttl = 300_000;
function member(address: string): Member & { address: string; got: ServerMsg[] } {
  const got: ServerMsg[] = [];
  return { address, got, send: msg => { got.push(msg); } };
}
function setup(idleMs = 60_000) {
  let time = 1_800_000_000_000;
  const refused = vi.fn();
  const options = { now: () => time, idleMs, turn, onTurnRefused: refused };
  const rooms = createRooms(options);
  const request = (m: Member, turnUser?: string) => {
    rooms.relay(m, { kind: 'offer', sdp: 'v=0' });
    return rooms.turn(m, turnUser);
  };
  const pair = (a = member('host'), b = member('guest'), turnUser?: string) => {
    const created = rooms.create(a);
    if ('error' in created) throw new Error(created.error);
    const joined = rooms.join(created.code, b, undefined, turnUser);
    if ('error' in joined) throw new Error(joined.error);
    const hostIce = request(a);
    if (hostIce) (a.got[0] as { ice?: IceServerEntry[] }).ice = hostIce;
    joined.ice = request(b, turnUser);
    return { a, b, code: created.code, joined };
  };
  return { rooms, refused, request, pair, advance: (ms: number) => { time += ms; } };
}
const user = (ice?: IceServerEntry[]) => ice?.[0]?.username;

describe('room-bound TURN issuance', () => {
  it('counts a relayed ready as handshake evidence, so a fresh pairing gets TURN before the pairing minimum', () => {
    const { rooms } = setup();
    const a = member('host'), b = member('guest');
    const created = rooms.create(a);
    if ('error' in created) throw new Error(created.error);
    rooms.join(created.code, b);
    expect(rooms.turn(b)).toBeUndefined();
    rooms.relay(b, { kind: 'ready', listener: 1 });
    expect(rooms.turn(b)).toHaveLength(1);
  });

  it('falls back to the pairing minimum when no signal was relayed', () => {
    const { rooms, advance } = setup();
    const a = member('host'), b = member('guest');
    const created = rooms.create(a);
    if ('error' in created) throw new Error(created.error);
    rooms.join(created.code, b);
    expect(rooms.turn(b)).toBeUndefined();
    advance(10_001);
    expect(rooms.turn(b)).toHaveLength(1);
  });

  it('issues separate signed credentials to both paired seats', () => {
    const { pair } = setup();
    const { a, joined } = pair();
    expect(joined.ice).toHaveLength(1);
    const relay = joined.ice![0]!;
    expect(relay.urls).toEqual(turn.urls);
    expect(relay.username).toMatch(/^1800000300:[a-f0-9]{32}$/);
    expect(relay.credential).toBe(createHmac('sha1', turn.secret).update(relay.username!).digest('base64'));
    expect(a.got[0]).toMatchObject({ t: 'peer-joined', ice: [expect.objectContaining({ username: expect.any(String) })] });
    expect(user((a.got[0] as { ice?: IceServerEntry[] }).ice)).not.toBe(relay.username);
    expect(JSON.stringify(joined)).not.toContain(turn.secret);
  });

  it('never issues for absent or unpaired members, including quick listings', () => {
    const { rooms, request } = setup();
    const a = member('a'), b = member('b');
    expect(request(a)).toBeUndefined();
    rooms.create(a);
    expect(request(a)).toBeUndefined();
    expect(rooms.quick(b, 'build', 'b')).toMatchObject({ waiting: true });
    expect(request(b)).toBeUndefined();
  });

  it('issues to both quick-match seats only when paired', () => {
    const { rooms, request } = setup();
    const a = member('a'), b = member('b');
    rooms.quick(a, 'build', 'a');
    const result = rooms.quick(b, 'build', 'b');
    expect(result).toMatchObject({ waiting: false });
    expect(result).not.toHaveProperty('ice');
    expect(request(a)).toHaveLength(1);
    expect(request(b)).toHaveLength(1);
  });

  it('reuses at half TTL, then keeps the hourly cap until renewal is allowed', () => {
    const { pair, request, advance, refused } = setup();
    const { a } = pair();
    const first = user(request(a));
    advance(ttl / 2);
    expect(user(request(a))).toBe(first);
    advance(1);
    const renewed = user(request(a));   // a rematch or reconnect renews within the hour
    expect(renewed).toEqual(expect.any(String));
    expect(renewed).not.toBe(first);
    expect(renewed!.split(':')[1]).toBe(first!.split(':')[1]);
    for (let n = 2; n < TURN_USERS_PER_ADDRESS; n++) { advance(ttl); expect(request(a)).toHaveLength(1); }
    advance(ttl);
    expect(request(a)).toBeUndefined();
    expect(refused).toHaveBeenCalledWith('address', 1);
    advance(3_600_000);
    expect(request(a)).toHaveLength(1);
  });

  it('preserves a reserved seat credential on rejoin and rejects the old member after its seat is replaced', () => {
    const { rooms, pair, request, advance } = setup();
    const { a, b, code, joined } = pair();
    const before = user(joined.ice);
    rooms.leave(b, true);
    expect(request(a)).toBeUndefined();
    expect(request(b)).toBeUndefined();
    const back = member('guest');
    rooms.join(code, back, joined.seat);
    expect(user(request(back))).toBe(before);
    rooms.leave(back);
    advance(1000);
    const stranger = member('guest');
    rooms.join(code, stranger);
    expect(user(request(stranger))).not.toBe(before);
    expect(request(back, before)).toBeUndefined();
  });

  it('rejects refresh after leaving or expiry and never extends idle membership by a turn request', () => {
    const { rooms, pair, request, advance } = setup();
    const { a, b } = pair();
    rooms.leave(b);
    expect(request(b)).toBeUndefined();
    advance(60_000);
    expect(request(a)).toBeUndefined();
    expect(rooms.size).toBe(0);
  });

  it('reuses a known same-address username across rooms, but not a forged or other-address username', () => {
    const { rooms, pair, request } = setup();
    const { a, b, joined } = pair();
    const first = user(joined.ice)!;
    rooms.leave(a); rooms.leave(b);
    const reused = pair(member('other-host'), member('guest'), first);
    expect(user(reused.joined.ice)).toBe(first);
    const forged = pair(member('h2'), member('new'), first + 'x');
    expect(forged.joined.ice).toHaveLength(1);
    expect(user(forged.joined.ice)).not.toBe(first);
    const alien = pair(member('h3'), member('alien'), first);
    expect(user(alien.joined.ice)).not.toBe(first);
    // A caller-supplied name cannot replace the credential already cached for a live seat.
    expect(user(request(reused.b, user(forged.joined.ice)))).toBe(first);
  });

  it('retains the per-address cap through repeated create/join/leave and prunes only on expiry', () => {
    const { rooms, pair, request, advance, refused } = setup();
    const usernames = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const { a, b, joined } = pair(member('same'), member('same'));
      const hostIce = (a.got[0] as { ice?: IceServerEntry[] }).ice;
      for (const ice of [hostIce, joined.ice]) if (user(ice)) usernames.add(user(ice)!);
      rooms.leave(a); rooms.leave(b);
    }
    expect(usernames.size).toBe(1);
    expect(refused).toHaveBeenCalledTimes(20 - TURN_USERS_PER_ADDRESS);
    expect(refused).toHaveBeenLastCalledWith('address', 20 - TURN_USERS_PER_ADDRESS);
    advance(3_600_000);
    expect(user(request(pair(member('same'), member('other')).a))).toEqual(expect.any(String));
  });

  it('reuses a code host credential over more than four recreated rooms without issuing while unpaired', () => {
    const { rooms, refused, request } = setup();
    let first: string | undefined;
    const hostUsers: Array<string | undefined> = [];
    for (let i = 0; i < 6; i++) {
      const a = member('same-host'), b = member(`guest-${i}`);
      const created = rooms.create(a, undefined, first);
      expect(created).not.toHaveProperty('ice');
      expect(rooms.turn(a, first)).toBeUndefined();
      expect(a.got).toEqual([]);
      if ('error' in created) throw new Error(created.error);
      rooms.join(created.code, b);
      const ice = request(a);
      first ??= user(ice);
      hostUsers.push(user(ice));
      rooms.leave(a); rooms.leave(b);
    }
    expect(first).toEqual(expect.any(String));
    expect(hostUsers).toEqual(Array<string>(6).fill(first!));
    expect(refused).not.toHaveBeenCalled();
  });

  it.each(['unknown', 'other-address', 'aged-while-waiting'] as const)('validates a code host %s reuse hint only on pairing', kind => {
    const { rooms, pair, request, advance } = setup(ttl);
    const { a, b } = pair();
    const first = user(request(a))!;
    rooms.leave(a); rooms.leave(b);
    advance(1000);
    const host = member(kind === 'other-address' ? 'stranger' : 'host');
    const hint = kind === 'unknown' ? first + 'x' : first;
    const created = rooms.create(host, undefined, hint);
    expect(request(host, hint)).toBeUndefined();
    expect(host.got).toEqual([]);
    if ('error' in created) throw new Error(created.error);
    if (kind === 'aged-while-waiting') advance(ttl / 2 + 1);
    rooms.join(created.code, member('new-guest'));
    const ice = request(host);
    expect(user(ice)).toEqual(expect.any(String));   // a hint never revives a credential; the address renews its own
    expect(user(ice)).not.toBe(hint);
    expect(user(ice)).not.toBe(first);
  });

  it('caps the global live ledger at 100 and counts every refusal without retaining address data', () => {
    const { pair, refused, advance } = setup();
    const users = new Set<string>();
    for (let i = 0; i < 51; i++) {
      const { a, joined } = pair(member(`h${i}`), member(`g${i}`));
      for (const ice of [(a.got[0] as { ice?: IceServerEntry[] }).ice, joined.ice]) if (user(ice)) users.add(user(ice)!);
    }
    expect(users.size).toBe(100);
    expect(refused.mock.calls).toEqual([['global', 1], ['global', 2]]);
    advance(ttl);
    expect(pair(member('h-new'), member('g-new')).joined.ice).toHaveLength(1);
  });

  it('does not reuse aged presented usernames, and the hourly budget refunds nothing at expiry', () => {
    const { pair, advance } = setup();
    const first = user(pair().joined.ice);
    advance(ttl / 2 + 1);
    const second = user(pair(member('h2'), member('guest'), first).joined.ice);
    expect(second).not.toBe(first);
    advance(ttl);
    for (let n = 2; n < TURN_USERS_PER_ADDRESS; n++) { expect(pair(member(`h${n}`), member('guest'), first).joined.ice).toHaveLength(1); advance(ttl); }
    expect(pair(member('h9'), member('guest'), first).joined.ice).toBeUndefined();
    advance(3_600_000);
    expect(user(pair(member('h4'), member('guest'), first).joined.ice)).toEqual(expect.any(String));
  });
});

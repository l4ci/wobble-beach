import { describe, expect, it } from 'vitest';
import type { ServerMsg } from '@wobble/shared';
import { createRooms, type Member } from '../src/rooms';

const member = (): Member & { got: ServerMsg[] } => {
  const got: ServerMsg[] = [];
  return { got, send: msg => { got.push(msg); } };
};
function setup() {
  let time = 0;
  const rooms = createRooms({ now: () => time, idleMs: 1_000 });
  const reserve = (accounts: readonly [string, string] = ['a', 'b']) => { const r = rooms.reserveChallenge(accounts); if ('error' in r) throw new Error(r.error); return r; };
  return { rooms, reserve, at: (at: number) => { time = at; } };
}

describe('protected challenge rooms', () => {
  it('caps each account at one unclaimed reservation even in another pair or role', () => {
    const w = setup(); w.reserve();
    for (const accounts of [['a', 'c'], ['c', 'a'], ['b', 'c'], ['c', 'b']] as const) expect(w.rooms.reserveChallenge(accounts)).toEqual({ error: 'busy' });
    expect(w.rooms.size).toBe(1);
    expect(w.rooms.reserveChallenge(['c', 'd'])).not.toHaveProperty('error');
    expect(w.rooms.size).toBe(2);
  });

  it.each(['host', 'guest'] as const)('releases the account cap after both initial claims with %s arriving first, retaining the completed room', first => {
    const w = setup(), r = w.reserve(), host = member(), guest = member();
    expect(w.rooms.hasChallengeReservation('a')).toBe(true);
    expect(w.rooms.hasChallengeReservation('b')).toBe(true);
    expect(w.rooms.hasChallengeReservation('c')).toBe(false);
    const order = first === 'host' ? [[host, r.hostSeat], [guest, r.guestSeat]] as const : [[guest, r.guestSeat], [host, r.hostSeat]] as const;
    w.rooms.join(r.code, order[0][0], order[0][1]);
    expect(w.rooms.hasChallengeReservation('a')).toBe(true);
    expect(w.rooms.reserveChallenge(['a', 'c'])).toEqual({ error: 'busy' });
    w.rooms.join(r.code, order[1][0], order[1][1]);
    w.rooms.relay(host, { kind: 'offer', sdp: 'paired' });
    w.rooms.setMatch(host, true); w.rooms.setMatch(host, false);
    expect(w.rooms.hasChallengeReservation('a')).toBe(false);
    expect(w.rooms.hasChallengeReservation('b')).toBe(false);
    expect(w.rooms.reserveChallenge(['a', 'b'])).not.toHaveProperty('error');
    expect(w.rooms.size).toBe(2);
    expect(w.rooms.has(host)).toBe(true);
    expect(w.rooms.has(guest)).toBe(true);
  });

  it('releases expired unclaimed caps exactly at 60000ms without needing a timer sweep', () => {
    const w = setup(); w.reserve();
    w.at(59_999);
    expect(w.rooms.hasChallengeReservation('a')).toBe(true);
    expect(w.rooms.reserveChallenge(['a', 'c'])).toEqual({ error: 'busy' });
    w.at(60_000);
    expect(w.rooms.hasChallengeReservation('a')).toBe(false);
    expect(w.rooms.reserveChallenge(['a', 'c'])).not.toHaveProperty('error');
    expect(w.rooms.size).toBe(1);
  });

  it('room cleanup does not leave an account cap behind', () => {
    const w = setup(), r = w.reserve(), host = member(), guest = member();
    w.rooms.join(r.code, host, r.hostSeat); w.rooms.join(r.code, guest, r.guestSeat);
    w.rooms.leave(host); w.rooms.leave(guest);
    expect(w.rooms.size).toBe(0);
    expect(w.rooms.hasChallengeReservation('a')).toBe(false);
    expect(w.rooms.reserveChallenge(['a', 'b'])).not.toHaveProperty('error');
  });

  it.each(['host', 'guest'] as const)('claims %s first, rotates initial tokens and relays like an ordinary unranked room', first => {
    const w = setup(), r = w.reserve(), host = member(), guest = member();
    const order = first === 'host' ? [host, guest] : [guest, host];
    const initial = first === 'host' ? [r.hostSeat, r.guestSeat] : [r.guestSeat, r.hostSeat];
    const firstJoin = w.rooms.join(r.code, order[0]!, initial[0]);
    expect(firstJoin).toMatchObject({ role: first, peer: false });
    expect(firstJoin).not.toHaveProperty('playlist');
    if ('error' in firstJoin) throw new Error(firstJoin.error);
    expect(firstJoin.seat).not.toBe(initial[0]);
    expect(Buffer.from(firstJoin.seat, 'base64url').length).toBeGreaterThanOrEqual(16);
    expect(w.rooms.join(r.code, member(), initial[0])).toEqual({ error: 'not-found' });
    const secondJoin = w.rooms.join(r.code, order[1]!, initial[1]);
    expect(secondJoin).toMatchObject({ role: first === 'host' ? 'guest' : 'host', peer: true });
    expect(order[0]!.got).toEqual([{ t: 'peer-joined' }]);
    expect(w.rooms.relay(host, { kind: 'offer', sdp: 'test' })).toBe(true);
    expect(guest.got.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'test' } });
    expect(w.rooms.card(r.code)).toBeNull();
    expect(Buffer.from(r.hostSeat, 'base64url').length).toBeGreaterThanOrEqual(16);
    expect(Buffer.from(r.guestSeat, 'base64url').length).toBeGreaterThanOrEqual(16);
    expect(r.hostSeat).not.toBe(r.guestSeat);
  });

  it('guessed code, no token, wrong token, occupied-seat replay all have unknown-room refusal', () => {
    const w = setup(), r = w.reserve();
    const unknown = w.rooms.join('ZZZZ', member());
    expect(unknown).toEqual({ error: 'not-found' });
    expect(w.rooms.join(r.code, member())).toEqual(unknown);
    expect(w.rooms.join(r.code, member(), 'x'.repeat(32))).toEqual(unknown);
    expect(w.rooms.join(r.code, member(), r.hostSeat)).toMatchObject({ role: 'host' });
    expect(w.rooms.join(r.code, member(), r.hostSeat)).toEqual(unknown);
  });

  it('initial reservations survive idle expiry but expire at exactly 60000ms', () => {
    const w = setup(), r = w.reserve();
    w.at(59_999); expect(w.rooms.sweep()).toEqual([]); expect(w.rooms.size).toBe(1);
    w.at(60_000); w.rooms.sweep();
    expect(w.rooms.size).toBe(0);
    expect(w.rooms.join(r.code, member(), r.hostSeat)).toEqual({ error: 'not-found' });
    expect(w.rooms.join(r.code, member(), r.guestSeat)).toEqual({ error: 'not-found' });
  });

  it('drops a claimed member when the other initial reservation expires', () => {
    const w = setup(), r = w.reserve(), host = member();
    w.rooms.join(r.code, host, r.hostSeat);
    w.at(60_000);
    expect(w.rooms.sweep()).toEqual([host]);
    expect(w.rooms.has(host)).toBe(false);
    expect(w.rooms.join(r.code, member(), r.guestSeat)).toEqual({ error: 'not-found' });
  });

  it('rotates every reconnect seat and refuses each consumed token after another disconnect', () => {
    const w = setup(), r = w.reserve(), host = member(), guest = member();
    const joined = w.rooms.join(r.code, host, r.hostSeat);
    if ('error' in joined) throw new Error(joined.error);
    w.rooms.join(r.code, guest, r.guestSeat);
    w.rooms.setMatch(host, true); w.rooms.leave(host, true);
    const back = member(), reclaimed = w.rooms.join(r.code, back, joined.seat);
    if ('error' in reclaimed) throw new Error(reclaimed.error);
    expect(reclaimed.role).toBe('host');
    expect(reclaimed.seat).not.toBe(joined.seat);
    expect(Buffer.from(reclaimed.seat, 'base64url').length).toBeGreaterThanOrEqual(16);
    w.rooms.leave(back, true);
    expect(w.rooms.join(r.code, member(), r.hostSeat)).toEqual({ error: 'not-found' });
    expect(w.rooms.join(r.code, member(), joined.seat)).toEqual({ error: 'not-found' });
    expect(w.rooms.join(r.code, member(), reclaimed.seat)).toMatchObject({ role: 'host', peer: true });
  });


});

import { describe, expect, it, vi } from 'vitest';
import { roomCodeForAddress, updateRoomAddress } from '../../../src/app/room-url';

describe('room address lifecycle', () => {
  it('T3 never publishes private challenge reservations in the address bar', () => {
    for (const phase of ['waiting', 'connecting', 'found'] as const) {
      const conn = { phase, quick: false, code: 'ABCD', privateRoom: true };
      expect(roomCodeForAddress(conn)).toBeNull();
    }
  });
  it('retains code-room identity while waiting, connecting and found until leave', () => {
    for (const phase of ['waiting', 'connecting', 'found'] as const) {
      expect(roomCodeForAddress({ phase, quick: false, code: 'k7qd' })).toBe('K7QD');
    }
    for (const phase of ['idle', 'failed'] as const) {
      expect(roomCodeForAddress({ phase, quick: false, code: 'K7QD' })).toBeNull();
    }
    expect(roomCodeForAddress({ phase: 'waiting', quick: false, code: 'ABC1' })).toBeNull();
  });
  it('never publishes quick search, retry or paired codes', () => {
    for (const phase of ['waiting', 'connecting', 'found'] as const) {
      expect(roomCodeForAddress({ phase, quick: true, code: 'K7QD' })).toBeNull();
    }
  });
  it('changes only room and preserves history state, other queries and screen destination', () => {
    const loc = { href: 'https://wobble-beach.gg/en/?wbdebug=1&wbsignal=ws%3A%2F%2Flocalhost%3A20201&x=a&x=b#/play/online/status' };
    const state = { wb: { index: 3 } };
    const history = { state, replaceState: vi.fn((_: unknown, __: string, url?: string | URL | null) => { loc.href = String(url); }) };
    expect(updateRoomAddress(loc, history, 'k7qd')).toBe(true);
    const url = new URL(loc.href);
    expect(url.searchParams.get('room')).toBe('K7QD');
    expect(url.searchParams.get('wbdebug')).toBe('1');
    expect(url.searchParams.get('wbsignal')).toBe('ws://localhost:20201');
    expect(url.searchParams.getAll('x')).toEqual(['a', 'b']);
    expect(url.hash).toBe('#/play/online/status');
    expect(history.replaceState).toHaveBeenLastCalledWith(state, '', loc.href);
    expect(updateRoomAddress(loc, history, 'K7QD')).toBe(false);
    expect(history.replaceState).toHaveBeenCalledTimes(1);
    expect(updateRoomAddress(loc, history, null)).toBe(true);
    expect(new URL(loc.href).searchParams.has('room')).toBe(false);
    expect(updateRoomAddress(loc, history, null)).toBe(false);
  });
  it('removes stale/duplicate queries and refuses malformed codes', () => {
    const loc = { href: 'https://wobble-beach.gg/de/?room=K7QD&room=ABCD#/settings' };
    const history = { state: null, replaceState: vi.fn((_: unknown, __: string, url?: string | URL | null) => { loc.href = String(url); }) };
    expect(updateRoomAddress(loc, history, 'K7QD')).toBe(true);
    expect(new URL(loc.href).searchParams.getAll('room')).toEqual(['K7QD']);
    expect(updateRoomAddress(loc, history, 'K7QD&token=secret')).toBe(true);
    expect(new URL(loc.href).searchParams.has('room')).toBe(false);
    expect(new URL(loc.href).hash).toBe('#/settings');
  });
});

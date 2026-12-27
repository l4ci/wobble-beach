import { describe, expect, it } from 'vitest';
import type { ServerMsg } from '@wobble/shared';
import type { Signaling } from '../../../src/net/signaling';
import { createSignalSession } from '../../../src/app/online/signal-session';

function socket() {
  let handler: (m: ServerMsg) => void = () => {};
  const sig = { onClose() {}, onOpen() {}, onMessage(h: (m: ServerMsg) => void) { handler = h; }, close() {}, send() {} } as unknown as Signaling;
  return { sig, emit: (m: ServerMsg) => handler(m) };
}

describe('signal session seat observation', () => {
  it('detects a rejoin into a room whose opponent seat is empty', () => {
    const s = socket(), session = createSignalSession();
    session.open(() => s.sig);
    s.emit({ t: 'joined', code: 'ABCD', role: 'host', seat: 'x', peer: false });
    expect(session.peerGone).toBe(true);
    expect(session.paired).toBe(false);
    s.emit({ t: 'peer-joined' });
    expect(session.peerGone).toBe(false);
    expect(session.paired).toBe(true);
  });
  it('keeps what the server last asked for live watching on this socket, and forgets it with the socket (#2895)', () => {
    const s = socket(), session = createSignalSession();
    session.open(() => s.sig);
    expect(session.watch).toBeNull();
    s.emit({ t: 'watch', key: 'k', on: true, as: 'inputs', from: 60 });
    expect(session.watch).toEqual({ t: 'watch', key: 'k', on: true, as: 'inputs', from: 60 });
    session.open(() => socket().sig);
    expect(session.watch).toBeNull();
  });
  it('keeps the number of spectators until nobody watches, the match is another one or the socket is gone (#2895)', () => {
    const s = socket(), session = createSignalSession(), on = { t: 'watch', key: 'k', on: true, as: 'inputs', from: 0 } as const;
    session.open(() => s.sig);
    expect(session.viewers).toBe(0);
    s.emit(on); s.emit({ t: 'viewers', n: 12 }); expect(session.viewers).toBe(12);
    s.emit(on); expect(session.viewers, 'only asked for something else').toBe(12);
    s.emit({ t: 'watch', key: 'k', on: false }); expect(session.viewers).toBe(0);
    s.emit({ t: 'viewers', n: 3 }); session.forgetViewers(); expect(session.viewers).toBe(0);
    s.emit({ t: 'viewers', n: 3 }); session.open(() => socket().sig); expect(session.viewers).toBe(0);
  });
  it('treats a join that finds the opponent present as paired', () => {
    const s = socket(), session = createSignalSession();
    session.open(() => s.sig);
    s.emit({ t: 'joined', code: 'ABCD', role: 'guest', seat: 'x', peer: true });
    expect(session.peerGone).toBe(false);
    expect(session.paired).toBe(true);
  });
  it('keeps both sides in step unless the server says otherwise on this socket (#2925)', () => {
    const s = socket(), session = createSignalSession();
    session.open(() => s.sig);
    expect(session.align).toBe(true);
    s.emit({ t: 'align', on: false });
    expect(session.align).toBe(false);
    session.open(() => socket().sig);
    expect(session.align).toBe(true);
  });
  it('keeps the alignment through a rematch and starts both anew on another socket (#2895, #2925)', () => {
    const s = socket(), session = createSignalSession(), read = () => [session.align, session.viewers];
    session.open(() => s.sig);
    s.emit({ t: 'align', on: false }); s.emit({ t: 'viewers', n: 3 });
    expect(read()).toEqual([false, 3]);
    session.forgetViewers(); expect(read()).toEqual([false, 0]);
    s.emit({ t: 'viewers', n: 2 }); expect(read()).toEqual([false, 2]);
    const next = socket(); session.open(() => next.sig);
    expect(read()).toEqual([true, 0]);
    next.emit({ t: 'viewers', n: 2 }); next.emit({ t: 'align', on: false }); expect(read()).toEqual([false, 2]);
  });
  it('keeps the STUN server for the next connection, on this socket and on a new one until that one speaks (#2935)', () => {
    const s = socket(), next = socket(), session = createSignalSession();
    session.open(() => s.sig);
    expect(session.stun).toEqual([]);
    s.emit({ t: 'stun', urls: ['stun:one.test'] });
    session.open(() => next.sig);
    expect(session.stun).toEqual([{ urls: ['stun:one.test'] }]);
    next.emit({ t: 'stun', urls: ['stun:two.test'] });
    expect(session.stun).toEqual([{ urls: ['stun:two.test'] }]);
  });
});

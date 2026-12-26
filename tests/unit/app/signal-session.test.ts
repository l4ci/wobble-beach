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
});

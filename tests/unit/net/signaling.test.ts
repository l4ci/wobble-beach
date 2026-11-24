import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectSignaling } from '../../../src/net/signaling';

/** A WebSocket that stays CONNECTING until the test opens or fails it. */
class FakeSocket extends EventTarget {
  static CONNECTING = 0; static OPEN = 1;
  static last: FakeSocket;
  readyState = FakeSocket.CONNECTING;
  sent: string[] = [];
  constructor(readonly url: string) { super(); FakeSocket.last = this; }
  send(raw: string): void { this.sent.push(raw); }
  close(): void { this.dispatchEvent(new Event('close')); }
  open(): void { this.readyState = FakeSocket.OPEN; this.dispatchEvent(new Event('open')); }
  fail(): void { this.dispatchEvent(new Event('error')); this.dispatchEvent(new Event('close')); }
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('connectSignaling: onOpen (#1426)', () => {
  it('tells when the socket opens, once, and a late listener on an open socket still hears it', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const sig = connectSignaling('ws://x');
    const early = vi.fn(), late = vi.fn();
    sig.onOpen(early);
    expect(early).not.toHaveBeenCalled();
    FakeSocket.last.open();
    expect(early).toHaveBeenCalledTimes(1);
    sig.onOpen(late);
    await Promise.resolve();
    expect(late).toHaveBeenCalledTimes(1);
    FakeSocket.last.open();
    expect(early).toHaveBeenCalledTimes(1);
  });
  it('never tells for a socket that could not be opened; only onClose fires', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const sig = connectSignaling('ws://x');
    const opened = vi.fn(), closed = vi.fn();
    sig.onOpen(opened); sig.onClose(closed);
    FakeSocket.last.fail();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(opened).not.toHaveBeenCalled();
  });
});

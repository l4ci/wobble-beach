import { describe, expect, it, vi } from 'vitest';
import { createOnlineSession, type OnlineSessionPorts } from '../../../src/app/online/session';
import type { PeerLink } from '../../../src/net/webrtc';

// The attempt and its release, without the service (#2201).

function setup(over: Partial<OnlineSessionPorts> = {}) {
  const event = { release: vi.fn() };
  const ports: OnlineSessionPorts = {
    connectSignaling: vi.fn() as never, isHost: () => false, running: () => false,
    newEvent: () => event as never, newRankedWait: () => ({ deliver: () => {}, next: () => Promise.resolve(null) }),
    setLink: vi.fn(), changed: vi.fn(), now: () => 0, turn: {}, allowTurn: true, onTurnUnavailable: vi.fn(), learnPlaylist: vi.fn(),
    matchCode: () => null, skinParts: () => null, certificate: () => null, iceServers: [], ...over,
  };
  return { session: createOnlineSession(ports), ports, event };
}

describe('createOnlineSession', () => {
  it('a fresh attempt has no link; superseding releases the old one and starts a new current attempt', () => {
    const { session, ports, event } = setup();
    const first = session.attempts.current();
    const link = { close: vi.fn() } as unknown as PeerLink & { close: ReturnType<typeof vi.fn> };
    first.run(r => { r.link = link; r.linkState = 'up'; });
    const next = session.attempts.supersede();
    expect(first.isCurrent()).toBe(false);
    expect(next.isCurrent()).toBe(true);
    expect(link.close).toHaveBeenCalledTimes(1);
    expect(event.release).toHaveBeenCalledTimes(1);
    expect(ports.setLink).toHaveBeenCalledWith(false);
    expect(next.run(r => [r.link, r.linkState])).toEqual([null, 'none']);
  });

  it('withCertificate starts the transport with the base list and the certificate once the waits settled', async () => {
    const cert = {} as RTCCertificate;
    const { session } = setup({ certificate: () => Promise.resolve(cert), iceServers: [{ urls: 'stun:x' }] });
    const start = vi.fn(() => Promise.resolve({} as PeerLink));
    await session.withCertificate(session.attempts.current(), start);
    expect(start).toHaveBeenCalledWith([{ urls: 'stun:x' }], cert);
  });

  it('withCertificate rejects when the attempt was superseded while it waited', async () => {
    const { session } = setup({ matchCode: () => Promise.resolve(1) });
    const g = session.attempts.current();
    const got = session.withCertificate(g, () => Promise.resolve({} as PeerLink));
    session.attempts.supersede();
    await expect(got).rejects.toMatchObject({ reason: 'signaling-closed' });
  });
});

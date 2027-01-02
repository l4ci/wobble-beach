import { describe, expect, it, vi } from 'vitest';
import { createOnlineSession, type OnlineSessionPorts } from '../../../src/app/online/session';
import type { HelloInbox } from '../../../src/net/hello-inbox';
import type { Signaling } from '../../../src/net/signaling';
import type { PeerLink } from '../../../src/net/webrtc';

// The attempt and its release, and the signalling socket released with it, without the service (#2201).

function fakeSignaling() {
  const heard: Array<(m: unknown) => void> = [];
  return { send: vi.fn(), close: vi.fn(), onMessage: (f: (m: unknown) => void) => { heard.push(f); }, onClose: vi.fn(), onOpen: vi.fn(), hear: (m: unknown) => heard.forEach(f => f(m)) } as unknown as Signaling & { close: ReturnType<typeof vi.fn>; hear(m: unknown): void };
}

function setup(over: Partial<OnlineSessionPorts> = {}) {
  const event = { release: vi.fn() }, rematch = { release: vi.fn() };
  const ranked = { profileId: null, mode: 'classic' as const, deliver: () => {}, next: () => Promise.resolve(null) };
  const sockets: Array<ReturnType<typeof fakeSignaling>> = [];
  const ports: OnlineSessionPorts = {
    connect: vi.fn(() => { const s = fakeSignaling(); sockets.push(s); return s; }),
    isHost: () => false, running: () => false,
    freshParts: vi.fn(() => ({ event: event as never, ranked, rematch: rematch as never })),
    setLink: vi.fn(), ...over,
  };
  return { session: createOnlineSession(ports), ports, event, ranked, rematch, sockets };
}

describe('createOnlineSession attempts', () => {
  it('a fresh attempt owns nothing yet and holds the parts the other modules gave it', () => {
    const { session, event, ranked, rematch } = setup();
    expect(session.attempts.current().run(r => ({ ...r, event: r.event === (event as never), ranked: r.ranked === ranked, rematch: r.rematch === (rematch as never) })))
      .toEqual({ event: true, ranked: true, rematch: true, hs: null, link: null, linkState: 'none', inbox: null, ready: null, pinned: null, viaLink: false, challengeRules: null, report: null, ticket: null });
  });

  it('superseding releases the old attempt and starts a new current one with its own parts', () => {
    const { session, ports } = setup();
    const first = session.attempts.current();
    const next = session.attempts.supersede();
    expect(first.isCurrent()).toBe(false);
    expect(next.isCurrent()).toBe(true);
    expect(ports.freshParts).toHaveBeenCalledTimes(2);
  });

  it('releasing closes the handshake, the rematch, the link and the inbox, and tells the match the link is gone', () => {
    const { session, ports, event, rematch } = setup();
    const first = session.attempts.current();
    const link = { close: vi.fn() } as unknown as PeerLink & { close: ReturnType<typeof vi.fn> };
    const shake = { close: vi.fn() };
    const inbox = { dispose: vi.fn() } as unknown as HelloInbox & { dispose: ReturnType<typeof vi.fn> };
    first.run(r => { r.link = link; r.linkState = 'up'; r.hs = { role: 'guest', shake: shake as never }; r.inbox = inbox; });
    session.attempts.supersede();
    expect(link.close).toHaveBeenCalledTimes(1);
    expect(shake.close).toHaveBeenCalledTimes(1);
    expect(inbox.dispose).toHaveBeenCalledTimes(1);
    expect(event.release).toHaveBeenCalledTimes(1);
    expect(rematch.release).toHaveBeenCalledTimes(1);
    expect(ports.setLink).toHaveBeenCalledWith(false);
    expect(first.run(() => 1)).toBeUndefined();
  });

  it('releasing closes the open signalling socket', () => {
    const { session, sockets } = setup();
    session.signalLife.open();
    session.attempts.supersede();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.close).toHaveBeenCalledTimes(1);
  });

  it('Attempt.release of the current attempt runs the same release; of a superseded one it does nothing', () => {
    const { session, ports } = setup();
    const old = session.attempts.current();
    const cur = session.attempts.supersede();
    vi.mocked(ports.setLink).mockClear();
    old.release();
    expect(ports.setLink).not.toHaveBeenCalled();
    cur.release();
    expect(ports.setLink).toHaveBeenCalledWith(false);
  });
});

describe('createOnlineSession signal life', () => {
  it('opens sockets through the connect port', () => {
    const { session, ports, sockets } = setup();
    expect(session.signalLife.open()).toBe(sockets[0]);
    expect(ports.connect).toHaveBeenCalledTimes(1);
  });

  it('the host announces the match flag from the running port once the server seated it, once per change', () => {
    let running = false;
    const { session, sockets } = setup({ isHost: () => true, running: () => running });
    session.signalLife.open();
    session.signalLife.announce();
    expect(sockets[0]!.send).not.toHaveBeenCalled();
    sockets[0]!.hear({ t: 'room', seat: 's', code: 'ABCD' });
    session.signalLife.announce();
    session.signalLife.announce();
    running = true;
    session.signalLife.announce();
    expect(vi.mocked(sockets[0]!.send).mock.calls).toEqual([[{ t: 'match', running: false }], [{ t: 'match', running: true }]]);
  });
});

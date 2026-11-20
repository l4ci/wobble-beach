import { describe, expect, it } from 'vitest';
import type { ConnectOptions } from '../../../src/net/webrtc';
import { fakeSignaling } from './fake-webrtc';

/**
 * Compile-time contract of `connectPeer`'s options: each role states the fields it needs. `pnpm typecheck` is the
 * assertion here; an `@ts-expect-error` that no longer errors fails it.
 */
describe('ConnectOptions: one shape per role', () => {
  const common = { signaling: fakeSignaling(), iceServers: [], timeoutMs: 1000 };
  const quick = { build: 'b', pairedTimeoutMs: 1000, onSeat() {} };

  it('accepts every valid role shape', () => {
    const valid: ConnectOptions[] = [
      { ...common, role: 'host' },
      { ...common, role: 'host', card: { name: 'Ana', lang: 'de' }, onRoom() {} },
      { ...common, role: 'guest', code: 'ABCD' },
      { ...common, role: 'quick', quick },
      { ...common, role: 'host', code: 'ABCD', rejoin: { reuse: true, peerReady: 3 } },
      { ...common, role: 'guest', code: 'ABCD', rejoin: { reuse: false, seat: 'tok' } },
    ];
    expect(valid).toHaveLength(6);
  });

  it('refuses a role without the fields it needs, at compile time', () => {
    const invalid: ConnectOptions[] = [
      // @ts-expect-error a quick match needs `quick`
      { ...common, role: 'quick' },
      // @ts-expect-error a guest needs the room code
      { ...common, role: 'guest' },
      // @ts-expect-error a rejoin needs the room code
      { ...common, role: 'host', rejoin: { reuse: true } },
      // @ts-expect-error a rejoin is a host or guest, never a quick seeker
      { ...common, role: 'quick', quick, code: 'ABCD', rejoin: { reuse: true } },
      // @ts-expect-error only the quick match takes `quick`
      { ...common, role: 'guest', code: 'ABCD', quick },
      // @ts-expect-error a fresh host makes a room, it names none
      { ...common, role: 'host', code: 'ABCD' },
    ];
    expect(invalid).toHaveLength(6);
  });
});

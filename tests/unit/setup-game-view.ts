// The app installs the online match factories when the game-view chunk arrives (#2088), before any online start.
// Unit tests start online matches directly, so install them once up front, as the loaded app has them. Only these four
// modules: importing the whole chunk entry here would load the HUD before a test file's `vi.mock` of its dependencies.
import { beforeAll } from 'vitest';
import { installOnlineKit } from '../../src/game/online-match';
import { createLockstep } from '../../src/net/lockstep';
import { createRunner } from '../../src/net/runner';
import { switchChannel } from '../../src/net/switch-channel';
import { installConnection } from '../../src/net/connection';
import { createPauseControl } from '../../src/game/online-control';

installOnlineKit({ createLockstep, createRunner, createPauseControl, switchChannel });

// The connection code comes with it (#2980): the online service opens links through `net/connection`. Loaded after the test
// file, so that the file's own mocks reach it.
beforeAll(async () => {
  const [{ connectPeer }, { guestHandshake, hostHandshake }] = await Promise.all([import('../../src/net/webrtc'), import('../../src/net/handshake')]);
  installConnection({ connectPeer, hostHandshake, guestHandshake });
});

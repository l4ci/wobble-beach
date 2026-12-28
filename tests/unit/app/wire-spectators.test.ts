import { afterEach, expect, it, vi } from 'vitest';
import { buildOnline } from '../../../src/app/wire/online';
import type { createOnlineService } from '../../../src/app/online-service';

// The saved choice on its way to the online service (#2895).
type Ports = Parameters<typeof createOnlineService>[0];
const captured: { ports: Ports | null } = { ports: null };
vi.mock('../../../src/app/online-service', () => ({
  createOnlineService: (ports: Ports) => { captured.ports = ports; return { retry() {} }; },
  signalUrlFor: () => 'wss://signal.test',
}));
vi.mock('../../../src/app/online-reach', () => ({ watchReach: () => ({ retry() {} }) }));
afterEach(() => { vi.unstubAllGlobals(); });

it('lets friends watch unless the host saved that nobody may, and follows a change', () => {
  vi.stubGlobal('window', {});
  const S: { noSpectators?: true } = {};
  buildOnline({
    core: { host: { S, app: {} }, profiles: { inviteToken: () => null, recordLinkJoin() {}, secret() {}, recordLocalDeparture() {} } },
    match: { debug: { profileChannel: null, stunOnlyIce: false, signalUrl: 'wss://signal.test', build: 'test', fixture: () => null }, deps: { replay: null }, seasonCalendar: {} },
    account: { economy: null, identity: { view: { session: null } }, board: { publicIdOf: () => null }, rating: { handOver() {} } },
  } as never).onlineActions.retry();
  const who = captured.ports!.spectators!;
  expect(who()).toBe('friends');
  S.noSpectators = true;
  expect(who()).toBe('none');
});

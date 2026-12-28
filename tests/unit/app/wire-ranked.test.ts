import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOnline } from '../../../src/app/wire/online';
import type { createOnlineService } from '../../../src/app/online-service';
import type { OnlineRating } from '../../../src/config/online-view';

// Ranked Classic and Turbo (#2926) in the online wiring: the ports of the service are captured, their targets are spies.
type Ports = Parameters<typeof createOnlineService>[0];
const captured: { ports: Ports | null } = { ports: null };
vi.mock('../../../src/app/online-service', () => ({
  createOnlineService: (ports: Ports) => { captured.ports = ports; return { retry() {} }; },
  signalUrlFor: () => 'wss://signal.test',
}));
vi.mock('../../../src/app/online-reach', () => ({ watchReach: () => ({ retry() {} }) }));
beforeEach(() => { captured.ports = null; vi.stubGlobal('window', {}); });
afterEach(() => { vi.unstubAllGlobals(); });

function wired(statusHidden = false, interrupted = () => {}) {
  const calls: string[] = [], handOver = vi.fn();
  const h = {
    core: { host: { S: {}, app: {} }, profiles: { inviteToken: () => null, recordLinkJoin() {}, secret() {}, recordLocalDeparture() {} } },
    match: { debug: { profileChannel: null, stunOnlyIce: false, signalUrl: 'wss://signal.test', build: 'test', fixture: () => null }, lifecycle: { started() {} }, deps: { replay: null }, seasonCalendar: { local: () => ['weekFairy'], current: () => [] }, navigation: { changed: (replace: boolean) => { calls.push(`address:${replace}`); } } },
    menuScreens: { onlineStatus: { el: { hidden: statusHidden } } },
    live: { close() {} }, input: { settingsUi: { matchStarted: () => true } },
    profileScreens: { bonusRunScreen: { interrupted }, lazy: { when: (id: string, then: () => void) => { calls.push(`when:${id}`); then(); } }, rankedChoice: { open: () => { calls.push('open'); } } },
    account: { identity: { view: { session: null } }, board: { publicIdOf: () => null }, rating: { handOver } },
  };
  buildOnline(h as never).onlineActions.retry();
  return { ports: captured.ports!, calls, handOver };
}

describe('2926 the ranked mode in the online wiring', () => {
  it.each(['classic', 'turbo'] as const)('hands a %s result over as this mode', mode => {
    const { ports, handOver } = wired(), step: OnlineRating = { kind: 'rated', before: 1012, after: 1031, provisional: false };
    ports.rated!(step, mode);
    expect(handOver.mock.calls).toEqual([[step, mode]]);
  });
  it('the choice takes the place of the ended search in the history', () => {
    const { ports, calls } = wired();
    expect(ports.chooseRanked!(() => { calls.push('end'); })).toBe(true);
    expect(calls).toEqual(['end', 'when:m-ranked', 'open', 'address:true']);
  });
  it('opens nothing over another screen: the search card is not on show', () => {
    const { ports, calls } = wired(true);
    expect(ports.chooseRanked!(() => { calls.push('end'); })).toBe(false);
    expect(calls).toEqual([]);
  });
});

it('2950 hands the host the seasons of now for the handshake, not those of the last match', () => {
  expect(wired().ports.seasons!()).toEqual(['weekFairy']);
});

it('2976 takes the Bonus Run off the screen when an online match opens, and not before', () => {
  vi.stubGlobal('__WB_DEBUG_HOOK__', false);
  const interrupted = vi.fn(), ports = wired(false, interrupted).ports;
  expect(interrupted).not.toHaveBeenCalled();
  ports.openMatch(false);
  expect(interrupted).toHaveBeenCalledOnce();
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ROUTES } from '@wobble/shared/protocol';
import { buildOnline } from '../../../src/app/wire/online';
import { createEconomyService } from '../../../src/app/economy-service';
import { writeEconomyCache } from '../../../src/storage/account-economy';
import type { createOnlineService } from '../../../src/app/online-service';

// The online service is the boundary here: its ports are captured, the economy service behind them stays real.
type Ports = Parameters<typeof createOnlineService>[0];
const captured: { ports: Ports | null } = { ports: null };
vi.mock('../../../src/app/online-service', () => ({
  createOnlineService: (ports: Ports) => { captured.ports = ports; return { retry() {} }; },
  signalUrlFor: () => 'wss://signal.test',
}));
vi.mock('../../../src/app/online-reach', () => ({ watchReach: () => ({ retry() {} }) }));

const session = { accountId: 'acc', csrfToken: 'csrf' };
const entry = { gold: 10, xp: 5, owned: [], revision: 1 };

function seatClosedWith(accounts: Record<string, Record<string, typeof entry>>): ReturnType<typeof vi.fn> {
  const values = new Map<string, string>();
  const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
  // An account with no profile is a `live: false` answer; stamped now, so it still counts (#2531).
  const off = Object.keys(accounts).filter(id => Object.keys(accounts[id]!).length === 0);
  writeEconomyCache(kv, { version: 1, accounts, ...(off.length ? { offAt: Object.fromEntries(off.map(id => [id, Date.now()])) } : {}) });
  const send = vi.fn(async () => ({ kind: 'error' as const, status: 0 }));
  const economy = createEconomyService({
    kv, api: { send } as never, online: () => true, newRequestId: () => 'r', session: () => session, changed() {}, pending: () => 0,
  });
  const h = {
    core: { host: { S: {}, app: {} }, profiles: { inviteToken: () => null, recordLinkJoin() {}, secret() {}, recordLocalDeparture() {} } },
    match: { debug: { profileChannel: null, stunOnlyIce: false, signalUrl: 'wss://signal.test', build: 'test', fixture: () => null }, deps: { replay: null }, seasonCalendar: {} },
    account: { economy, identity: { view: { session } }, board: { publicIdOf: () => null }, rating: { handOver() {} } },
  };
  buildOnline(h as never).onlineActions.retry();
  captured.ports!.seatClosed!('p1');
  return send;
}

beforeEach(() => { captured.ports = null; vi.stubGlobal('window', {}); });
afterEach(() => { vi.unstubAllGlobals(); });

it('sends no economy request when an online seat closes while the economy switch is off', async () => {
  const send = seatClosedWith({ acc: {} });
  await new Promise(r => setTimeout(r, 0));
  expect(send).not.toHaveBeenCalled();
});

it('re-reads the economy when an online seat closes while the switch is on', async () => {
  const send = seatClosedWith({ acc: { p1: entry } });
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith(ROUTES.accountEconomy, expect.objectContaining({ params: { profileId: 'p1' } }));
});

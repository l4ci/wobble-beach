import { describe, expect, it, vi } from 'vitest';
import { createAdminService } from '../../../src/app/admin-service';
import type { AccountReply } from '../../../src/app/account-request';
import type { AccountView } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf } from './memory-account';
const stats = { asOf: '2026-11-03T00:00:00.000Z', accounts: { total: 4, new7Days: 1, new30Days: 2, unknownCreatedAt: 1 }, devices: { guests: 3, new7Days: 1, new30Days: 2 }, storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 } };
const reply = (value: unknown = stats, status = 200) => replyOf(status, value);
const SESSION_ONLY = { session: 'required', device: 'none' };
/** The adapter answers from a queue: each request takes the next reply (or a promise the test settles later). */
function setup(opts: { api?: boolean } = {}) {
  const clock = { now: 1_000, timers: [] as { at: number; fn: () => void }[] };
  const account: { value: AccountView } = { value: { enabled: true, busy: false, pendingConfirmation: false, status: 'idle', session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } } };
  const queue: (AccountReply | Promise<AccountReply>)[] = [], refreshAccount = vi.fn(async () => {});
  const mem = memoryAccount(() => queue.shift() ?? replyOf(0));
  const service = createAdminService({ api: opts.api === false ? null : mem.api, account: () => account.value, refreshAccount, changed() {},
    now: () => clock.now, schedule: (ms, fn) => { clock.timers.push({ at: clock.now + ms, fn }); } });
  const advance = (ms: number) => { clock.now += ms; for (const t of clock.timers.filter(t => t.at <= clock.now)) { clock.timers.splice(clock.timers.indexOf(t), 1); t.fn(); } };
  const later = () => { let resolve!: (r: AccountReply) => void; const promise = new Promise<AccountReply>(done => { resolve = done; }); return { promise, resolve }; };
  return { service, queue, requests: mem.requests, account, refreshAccount, later, advance };
}
describe('224 authorized aggregate client', () => {
  it('requires confirmed admin and sends the session alone', async () => {
    const { service, queue, requests, account } = setup(); queue.push(reply());
    account.value = { ...account.value, session: null }; await service.refresh(); expect(requests).toHaveLength(0);
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh(); expect(requests).toHaveLength(0);
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh();
    expect(requests).toEqual([{ method: 'GET', path: '/admin/stats', body: null, auth: SESSION_ONLY }]);
    expect(service.view.stats).toEqual(stats);
  });
  it('sends nothing without an account API', async () => {
    const { service, requests } = setup({ api: false }); await service.refresh(); await service.loadAccounts();
    expect(requests).toHaveLength(0); expect(service.view.stats).toBeNull();
  });
  it.each(['logout', 'switch', 'revoke', 'logout-start'] as const)('ignores delayed 200 after %s, including auth ABA', async action => {
    const { service, queue, account, later } = setup(); const slow = later(); queue.push(slow.promise);
    const pending = service.refresh(); const original = account.value;
    account.value = { ...original, busy: action === 'logout-start', session: action === 'logout' ? null : { ...original.session!, accountId: action === 'switch' ? 'b' : 'a', isAdmin: action !== 'revoke' } };
    service.syncAuth(); expect(service.view.stats).toBeNull();
    account.value = original; service.syncAuth(); slow.resolve(reply()); await pending;
    expect(service.view.stats).toBeNull();
  });
  it('lets the newer request win when replies arrive out of order', async () => {
    const { service, queue, later } = setup(); const slow = later();
    queue.push(slow.promise, reply({ ...stats, accounts: { ...stats.accounts, total: 8 } }));
    const old = service.refresh(); await service.refresh(); slow.resolve(reply()); await old;
    expect(service.view.stats?.accounts.total).toBe(8);
  });
  it.each([401, 403])('clears old figures and revalidates the existing account after HTTP %s', async code => {
    const { service, queue, refreshAccount } = setup(); queue.push(reply(), reply({}, code));
    await service.refresh(); await service.refresh(); expect(service.view.stats).toBeNull(); expect(service.view.allowed).toBe(false); expect(refreshAccount).toHaveBeenCalledOnce();
  });
  it('clears figures during refresh and error, with retry available', async () => {
    const { service, queue } = setup(); queue.push(reply(), replyOf(0), reply());
    await service.refresh(); const pending = service.refresh(); expect(service.view.stats).toBeNull(); expect(service.view.status).toBe('loading');
    await pending; expect(service.view.status).toBe('error'); await service.refresh(); expect(service.view.status).toBe('ready');
  });
  it('shows error on a reply of status 0 (deadline) and keeps late aggregates hidden', async () => {
    const { service, queue } = setup(); queue.push(replyOf(0));
    const pending = service.refresh(); expect(service.view.status).toBe('loading');
    await pending;
    expect(service.view.status).toBe('error'); expect(service.view.stats).toBeNull();
    await Promise.resolve(); expect(service.view.status).toBe('error'); expect(service.view.stats).toBeNull();
  });
});

const accountPage = { asOf: stats.asOf, accounts: [{ accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: null }], nextCursor: 'next,cursor' };
it('995 reads account pages separately with the session alone and resets on auth change', async () => {
  const { service, queue, requests, account } = setup(); queue.push(reply(accountPage), reply(accountPage));
  await service.loadAccounts();
  expect(requests[0]).toEqual({ method: 'GET', path: '/admin/accounts', body: null, auth: SESSION_ONLY });
  expect(service.view.accounts).toEqual(accountPage);
  await service.loadAccounts(accountPage.nextCursor);
  expect(requests[1].path).toBe('/admin/accounts?cursor=next%2Ccursor');
  expect(requests[1].auth).toEqual(SESSION_ONLY);
  account.value = { ...account.value, session: null }; service.syncAuth();
  expect(service.view.accounts).toBeNull();
  await service.loadAccounts(); expect(requests).toHaveLength(2);
});
it.each(['logout', 'switch', 'revoke'] as const)('995 ignores delayed account page after %s', async action => {
  const { service, queue, account, later } = setup(); const slow = later(); queue.push(slow.promise);
  const pending = service.loadAccounts();
  account.value = { ...account.value, session: action === 'logout' ? null : { ...account.value.session!, accountId: action === 'switch' ? 'b' : 'a', isAdmin: action !== 'revoke' } };
  service.syncAuth(); slow.resolve(reply(accountPage)); await pending;
  expect(service.view.accounts).toBeNull();
});
it('995 newer page wins, failure clears private rows, refresh recovers, and denial clears both surfaces', async () => {
  const { service, queue, refreshAccount, later } = setup(); const slow = later();
  queue.push(slow.promise, reply({ ...accountPage, nextCursor: null }));
  const old = service.loadAccounts(); await service.loadAccounts('new'); slow.resolve(reply(accountPage)); await old;
  expect(service.view.accounts?.nextCursor).toBeNull();
  queue.push(replyOf(0)); await service.loadAccounts();
  expect(service.view.accounts).toBeNull(); expect(service.view.accountsStatus).toBe('error');
  queue.push(reply(accountPage)); await service.loadAccounts();
  expect(service.view.accountsStatus).toBe('ready');
  queue.push(reply()); await service.refresh();
  queue.push(reply({}, 403)); await service.loadAccounts('next');
  expect(service.view.accounts).toBeNull(); expect(service.view.stats).toBeNull();
  expect(service.view.allowed).toBe(false); expect(refreshAccount).toHaveBeenCalledOnce();
});
it('995 rejects malformed pages and a reply of status 0 leaves no rows', async () => {
  const { service, queue } = setup();
  queue.push(reply({ ...accountPage, accounts: [{ accountId: '<script>', lastOnlineAt: 'yesterday' }] }));
  await service.loadAccounts(); expect(service.view.accountsStatus).toBe('error');
  queue.push(replyOf(0)); await service.loadAccounts();
  expect(service.view.accountsStatus).toBe('error'); expect(service.view.accounts).toBeNull();
});

describe('429 from the per-session budget (#1655)', () => {
  it('shows too many requests and sends nothing more until Retry-After has passed', async () => {
    const { service, queue, requests, advance } = setup();
    queue.push(replyOf(429, { error: 'rate-limit' }, 60_000));
    // One refusal holds both reads: the accounts list sends nothing while the stats wait.
    await service.refresh(); await service.loadAccounts();
    expect(service.view.status).toBe('rate-limited'); expect(service.view.accountsStatus).toBe('rate-limited');
    for (let i = 0; i < 15; i++) { await service.refresh(); await service.loadAccounts(); }
    expect(requests).toHaveLength(1);
    advance(59_999); await service.refresh(); expect(requests).toHaveLength(1);
    advance(1); expect(service.view.status).toBe('idle'); expect(service.view.accountsStatus).toBe('idle');
    queue.push(reply(), replyOf(200, { asOf: stats.asOf, accounts: [], nextCursor: null }));
    await service.refresh(); await service.loadAccounts();
    expect(requests).toHaveLength(3); expect(service.view.stats).toEqual(stats); expect(service.view.accountsStatus).toBe('ready');
  });
  it('waits one minute when the 429 carries no Retry-After', async () => {
    const { service, queue, requests, advance } = setup(); queue.push(replyOf(429, undefined, null));
    await service.refresh(); advance(59_000); await service.refresh();
    expect(requests).toHaveLength(1); expect(service.view.status).toBe('rate-limited');
    advance(1_000); expect(service.view.status).toBe('idle');
  });
});

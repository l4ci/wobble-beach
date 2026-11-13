import { describe, expect, it, vi, afterEach } from 'vitest';
import { createAdminService } from '../../../src/app/admin-service';
import type { AccountView } from '../../../src/ui/contracts/account';
const stats = { asOf: '2026-11-03T00:00:00.000Z', accounts: { total: 4, new7Days: 1, new30Days: 2, unknownCreatedAt: 1 }, devices: { guests: 3, new7Days: 1, new30Days: 2 }, storage: { databaseBytes: null, documents: 0, tombstones: 0, documentBytes: 0, accountDocuments: 0, accountDocumentBytes: 0 } };
const reply = (value: unknown = stats, status = 200) => new Response(JSON.stringify(value), { status });
function setup(timeoutMs?: number) {
  const account: { value: AccountView } = { value: { enabled: true, busy: false, pendingConfirmation: false, status: 'idle', session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } } };
  const fetch = vi.fn<typeof globalThis.fetch>(), refreshAccount = vi.fn(async () => {});
  const service = createAdminService({ origin: '/api', fetch, account: () => account.value, refreshAccount, changed() {}, timeoutMs });
  return { service, fetch, account, refreshAccount };
}
afterEach(() => vi.useRealTimers());
describe('224 authorized aggregate client', () => {
  it('requires confirmed admin and uses only same-origin session cookies', async () => {
    const { service, fetch, account } = setup(); fetch.mockResolvedValue(reply());
    account.value = { ...account.value, session: null }; await service.refresh(); expect(fetch).not.toHaveBeenCalled();
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: false, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh(); expect(fetch).not.toHaveBeenCalled();
    account.value = { ...account.value, session: { accountId: 'a', isAdmin: true, email: 'p@example.com', csrfToken: 'c' } }; await service.refresh();
    expect(fetch.mock.calls[0]).toMatchObject(['/api/admin/stats', { credentials: 'same-origin', cache: 'no-store', method: 'GET' }]);
    expect(fetch.mock.calls[0][1]?.headers).toBeUndefined(); expect(service.view.stats).toEqual(stats);
  });
  it.each(['logout', 'switch', 'revoke', 'logout-start'] as const)('ignores delayed 200 after %s, including auth ABA', async action => {
    const { service, fetch, account } = setup(); let resolve!: (res: Response) => void;
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const pending = service.refresh(); const original = account.value;
    account.value = { ...original, busy: action === 'logout-start', session: action === 'logout' ? null : { ...original.session!, accountId: action === 'switch' ? 'b' : 'a', isAdmin: action !== 'revoke' } };
    service.syncAuth(); expect(service.view.stats).toBeNull();
    account.value = original; service.syncAuth(); resolve(reply()); await pending;
    expect(service.view.stats).toBeNull();
  });
  it('lets the newer request win when replies arrive out of order', async () => {
    const { service, fetch } = setup(); let resolve!: (res: Response) => void;
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValueOnce(reply({ ...stats, accounts: { ...stats.accounts, total: 8 } }));
    const old = service.refresh(); await service.refresh(); resolve(reply()); await old;
    expect(service.view.stats?.accounts.total).toBe(8);
  });
  it.each([401, 403])('clears old figures and revalidates the existing account after HTTP %s', async code => {
    const { service, fetch, refreshAccount } = setup(); fetch.mockResolvedValueOnce(reply()).mockResolvedValueOnce(reply({}, code));
    await service.refresh(); await service.refresh(); expect(service.view.stats).toBeNull(); expect(service.view.allowed).toBe(false); expect(refreshAccount).toHaveBeenCalledOnce();
  });
  it('clears figures during refresh and error, with retry available', async () => {
    const { service, fetch } = setup(); fetch.mockResolvedValueOnce(reply()).mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce(reply());
    await service.refresh(); const pending = service.refresh(); expect(service.view.stats).toBeNull(); expect(service.view.status).toBe('loading');
    await pending; expect(service.view.status).toBe('error'); await service.refresh(); expect(service.view.status).toBe('ready');
  });
  it.each([15_000, 20])('keeps late aggregates hidden after deadline %s', async deadline => {
    vi.useFakeTimers(); const { service, fetch } = setup(deadline === 15_000 ? undefined : deadline); let resolve!: (res: Response) => void;
    fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; })); const pending = service.refresh();
    await vi.advanceTimersByTimeAsync(deadline - 1);
    expect(service.view.status).toBe('loading');
    await vi.advanceTimersByTimeAsync(1); await pending; resolve(reply()); await vi.advanceTimersByTimeAsync(0);
    expect(service.view.status).toBe('error'); expect(service.view.stats).toBeNull();
  });
});

const accountPage = { asOf: stats.asOf, accounts: [{ accountId: '00000000-0000-4000-8000-000000000001', lastOnlineAt: null }], nextCursor: 'next,cursor' };
it('995 reads account pages separately with same-origin no-store and resets on auth change', async () => {
  const { service, fetch, account } = setup(); fetch.mockResolvedValue(reply(accountPage));
  await service.loadAccounts();
  expect(fetch.mock.calls[0]).toMatchObject(['/api/admin/accounts', { credentials: 'same-origin', cache: 'no-store', method: 'GET' }]);
  expect(service.view.accounts).toEqual(accountPage);
  await service.loadAccounts(accountPage.nextCursor);
  expect(fetch.mock.calls[1][0]).toBe('/api/admin/accounts?cursor=next%2Ccursor');
  account.value = { ...account.value, session: null }; service.syncAuth();
  expect(service.view.accounts).toBeNull();
  await service.loadAccounts(); expect(fetch).toHaveBeenCalledTimes(2);
});
it.each(['logout', 'switch', 'revoke'] as const)('995 ignores delayed account page after %s', async action => {
  const { service, fetch, account } = setup(); let resolve!: (r: Response) => void;
  fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const pending = service.loadAccounts();
  account.value = { ...account.value, session: action === 'logout' ? null : { ...account.value.session!, accountId: action === 'switch' ? 'b' : 'a', isAdmin: action !== 'revoke' } };
  service.syncAuth(); resolve(reply(accountPage)); await pending;
  expect(service.view.accounts).toBeNull();
});
it('995 newer page wins, failure clears private rows, refresh recovers, and denial clears both surfaces', async () => {
  const { service, fetch, refreshAccount } = setup(); let resolve!: (r: Response) => void;
  fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValueOnce(reply({ ...accountPage, nextCursor: null }));
  const old = service.loadAccounts(); await service.loadAccounts('new'); resolve(reply(accountPage)); await old;
  expect(service.view.accounts?.nextCursor).toBeNull();
  fetch.mockRejectedValueOnce(new Error('offline')); await service.loadAccounts();
  expect(service.view.accounts).toBeNull(); expect(service.view.accountsStatus).toBe('error');
  fetch.mockResolvedValueOnce(reply(accountPage)); await service.loadAccounts();
  expect(service.view.accountsStatus).toBe('ready');
  fetch.mockResolvedValueOnce(reply()); await service.refresh();
  fetch.mockResolvedValueOnce(reply({}, 403)); await service.loadAccounts('next');
  expect(service.view.accounts).toBeNull(); expect(service.view.stats).toBeNull();
  expect(service.view.allowed).toBe(false); expect(refreshAccount).toHaveBeenCalledOnce();
});
it('995 rejects malformed pages and times out without restoring late rows', async () => {
  vi.useFakeTimers(); const { service, fetch } = setup(20);
  fetch.mockResolvedValueOnce(reply({ ...accountPage, accounts: [{ accountId: '<script>', lastOnlineAt: 'yesterday' }] }));
  await service.loadAccounts(); expect(service.view.accountsStatus).toBe('error');
  let resolve!: (r: Response) => void;
  fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const pending = service.loadAccounts(); await vi.advanceTimersByTimeAsync(20); await pending;
  resolve(reply(accountPage)); await vi.advanceTimersByTimeAsync(0);
  expect(service.view.accountsStatus).toBe('error'); expect(service.view.accounts).toBeNull();
});

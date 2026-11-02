import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApiOrigin, createAccountService, takeAccountToken } from '../../../src/app/account-service';

const identity = { accountId: 'server-account', isAdmin: false, csrfToken: 'server-csrf' };
const reply = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const setup = (responses: Response[] = [], token: string | null = null, origin: string | null = '/api') => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => responses.shift() ?? reply({}, 401));
  const changed = vi.fn();
  const service = createAccountService({ origin, fetch, token, changed });
  return { service, fetch, changed };
};
afterEach(() => vi.useRealTimers());

describe('223 account identity service', () => {
  it('has no network activity before an explicit action and remains guest without an API', async () => {
    const { service, fetch } = setup([], 'secret', null);
    expect(service.view).toMatchObject({ enabled: false, session: null, status: 'unavailable' });
    await service.refresh(); await service.requestLink('a@example.com'); await service.confirm(); await service.logout();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('requests a neutral email response with same-origin cookies and never role or device data', async () => {
    const { service, fetch } = setup([reply({ status: 'sent' }, 202)]);
    await service.requestLink(' a@example.com ');
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]).toMatchObject(['/api/account/login', { method: 'POST', credentials: 'same-origin', cache: 'no-store', body: '{"email":"a@example.com"}' }]);
    expect(service.view).toMatchObject({ status: 'sent', session: null, busy: false });
  });
  it('refresh never consumes a pending link; explicit confirmation alone supplies its token', async () => {
    const { service, fetch } = setup([reply({}, 401), reply(identity)], 'secret');
    await service.refresh();
    expect(service.view.pendingConfirmation).toBe(true);
    expect(fetch.mock.calls[0]).toMatchObject(['/api/account', { method: 'GET' }]);
    expect(fetch.mock.calls[0][1]?.body).toBeUndefined();
    await service.confirm();
    expect(fetch.mock.calls[1]).toMatchObject(['/api/account/confirm', { method: 'POST', headers: { 'X-Wobble-Confirm': '1' }, body: '{"token":"secret"}' }]);
    expect(service.view).toMatchObject({ session: identity, pendingConfirmation: false });
    await service.confirm();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('accepts roles only from validated server sessions and refreshes role revocation', async () => {
    const { service } = setup([reply({ ...identity, isAdmin: true }), reply(identity), reply({ ...identity, isAdmin: 'true' })]);
    await service.refresh(); expect(service.view.session?.isAdmin).toBe(true);
    await service.refresh(); expect(service.view.session?.isAdmin).toBe(false);
    await service.refresh(); expect(service.view.status).toBe('error');
    expect(service.view.session?.isAdmin).toBe(false);
  });
  it('signs out using the session CSRF token, clearing identity only after success', async () => {
    const { service, fetch } = setup([reply(identity), reply({}, 500), reply(null, 204)]);
    await service.refresh(); await service.logout();
    expect(service.view.session).toEqual(identity);
    expect(service.view.status).toBe('error');
    await service.logout();
    expect(fetch.mock.calls[2]).toMatchObject(['/api/account/logout', { method: 'POST', headers: { 'X-CSRF-Token': 'server-csrf' } }]);
    expect(service.view.session).toBeNull();
  });
  it.each([[429, 'rate-limited'], [503, 'unavailable'], [400, 'error'], [500, 'error']])('shows HTTP %s as %s without accepting a link', async (code, status) => {
    const { service } = setup([reply({}, code as number)], 'secret');
    await service.confirm();
    expect(service.view).toMatchObject({ status, pendingConfirmation: true, session: null, busy: false });
  });
  it('clears an expired session on 401', async () => {
    const { service } = setup([reply(identity), reply({}, 401)]);
    await service.refresh(); await service.refresh();
    expect(service.view).toMatchObject({ session: null, status: 'idle' });
  });
  it('rejects malformed and non-JSON login/session responses', async () => {
    const { service } = setup([reply({}), new Response('no'), reply({ ...identity, csrfToken: '' })]);
    await service.requestLink('a@example.com'); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view).toMatchObject({ status: 'error', session: null });
  });
  it('serializes actions and never accepts late completion after its deadline', async () => {
    vi.useFakeTimers();
    let resolve!: (value: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(done => { resolve = done; }));
    const service = createAccountService({ origin: '/api', fetch, changed() {}, timeoutMs: 10 });
    const pending = service.refresh();
    await service.requestLink('ignored@example.com');
    expect(fetch).toHaveBeenCalledOnce();
    expect(service.view.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(10); await pending;
    expect(service.view).toMatchObject({ status: 'error', busy: false });
    resolve(reply({ ...identity, isAdmin: true }));
    await vi.runAllTimersAsync();
    expect(service.view.session).toBeNull();
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
  it('handles network failure without leaking it to the UI', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error('secret request data'));
    const service = createAccountService({ origin: '/api', fetch, changed() {} });
    await service.requestLink('a@example.com');
    expect(service.view).toMatchObject({ status: 'error', busy: false, session: null });
  });
});

describe('223 email link intake and API origin', () => {
  it('removes just the link token immediately while preserving room/search/hash navigation', () => {
    const replaceState = vi.fn();
    expect(takeAccountToken({ href: 'https://game.test/play?room=ABCD#account-token=a%2Bb&other=x' }, { replaceState })).toBe('a+b');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/play?room=ABCD#other=x');
  });
  it('removes empty tokens and leaves ordinary navigation untouched', () => {
    const replaceState = vi.fn();
    expect(takeAccountToken({ href: 'https://game.test/#account-token=' }, { replaceState })).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    replaceState.mockClear();
    expect(takeAccountToken({ href: 'https://game.test/#other=x' }, { replaceState })).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
  it.each([[undefined, null], ['', null], ['/api/', '/api'], ['https://game.test/api', '/api'], ['https://other.test/api', null], ['//other.test/api', null], ['/api?secret=x', null]])('accepts only configured same-origin API %s', (config, expected) => {
    expect(accountApiOrigin(config ?? undefined, 'https://game.test')).toBe(expected);
  });
});

describe('223 links arriving on an already open page', () => {
  it('queues a fresh link without auto-confirming or losing it to an older in-flight confirmation', async () => {
    let resolve!: (value: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockImplementationOnce(() => new Promise(done => { resolve = done; }))
      .mockResolvedValueOnce(reply({ ...identity, accountId: 'new-account' }));
    const service = createAccountService({ origin: '/api', fetch, token: 'old-token', changed() {} });
    expect(typeof service.receiveToken).toBe('function');
    const confirming = service.confirm();
    service.receiveToken('new-token');
    expect(fetch).toHaveBeenCalledOnce();
    expect(service.view.pendingConfirmation).toBe(true);
    resolve(reply(identity)); await confirming;
    expect(service.view.pendingConfirmation).toBe(true);
    expect(fetch.mock.calls[0][1]?.body).toBe('{"token":"old-token"}');
    await service.confirm();
    expect(fetch.mock.calls[1][1]?.body).toBe('{"token":"new-token"}');
    expect(service.view).toMatchObject({ pendingConfirmation: false, session: { accountId: 'new-account' } });
  });
});

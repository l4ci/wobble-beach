import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApiOrigin, createAccountService, takeAccountToken, takeAccountLinks, takeReplayLink } from '../../../src/app/account-service';

const identity = { accountId: 'server-account', isAdmin: false, email: 'player@example.com', csrfToken: 'server-csrf' };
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
  it('keeps the e-mail with the session, treats a missing or empty one as undefined and drops it on 401', async () => {
    const { service } = setup([reply({ ...identity, email: 'other@example.com' }), reply({ accountId: 'a', isAdmin: false, csrfToken: 'c' }), reply({ ...identity, email: '' }), reply({}, 401)]);
    await service.refresh(); expect(service.view.session?.email).toBe('other@example.com');
    await service.refresh(); expect(service.view).toMatchObject({ status: 'idle', session: { accountId: 'a' } });
    expect(service.view.session?.email).toBeUndefined();
    await service.refresh(); expect(service.view.session?.email).toBeUndefined();
    await service.refresh(); expect(service.view.session).toBeNull();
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
  it('shows a persistent signed-out notice after an expired session on 401', async () => {
    const { service } = setup([reply(identity), reply({}, 401), reply({}, 401)]);
    await service.refresh(); await service.refresh();
    expect(service.view).toMatchObject({ session: null, status: 'signed-out' });
    await service.refresh();
    expect(service.view.status).toBe('signed-out');
  });
  it.each([false, true])('reports a rejected link independently of a live session (%s), including after refresh', async signedIn => {
    const { service, fetch } = setup([
      reply(signedIn ? identity : {}, signedIn ? 200 : 401),
      reply({ error: 'invalid-link' }, 401),
      reply(signedIn ? identity : {}, signedIn ? 200 : 401),
      reply({ status: 'sent' }, 202),
    ], 'used-or-expired');
    await service.refresh();
    await service.confirm();
    expect(service.view).toMatchObject({ status: 'invalid-link', session: signedIn ? identity : null, pendingConfirmation: false });
    await service.confirm();
    expect(fetch).toHaveBeenCalledTimes(2);
    // Reopening the account screen reads the cookie; that must not hide the rejected link.
    await service.refresh();
    expect(service.view).toMatchObject({ status: 'invalid-link', session: signedIn ? identity : null });
    await service.requestLink('a@example.com');
    expect(service.view.status).toBe('sent');
    service.receiveToken('fresh');
    expect(service.view).toMatchObject({ status: 'idle', pendingConfirmation: true });
  });
  it('does not discard a newer link delivered while an older confirmation is in flight', async () => {
    let resolve!: (response: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValueOnce(reply(identity));
    const service = createAccountService({ origin: '/api', token: 'old', fetch, changed() {} });
    const pending = service.confirm();
    service.receiveToken('new');
    resolve(reply({ error: 'invalid-link' }, 401));
    await pending;
    expect(service.view).toMatchObject({ status: 'idle', pendingConfirmation: true });
    await service.confirm();
    expect(fetch.mock.calls[1][1]?.body).toBe('{"token":"new"}');
    expect(service.view.session).toEqual(identity);
  });
  it('rejects malformed and non-JSON login/session responses', async () => {
    const { service } = setup([reply({}), new Response('no'), reply({ ...identity, csrfToken: '' })]);
    await service.requestLink('a@example.com'); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view).toMatchObject({ status: 'error', session: null });
  });
  it.each([undefined, 10])('serializes actions and never accepts late identity after deadline %s', async timeoutMs => {
    vi.useFakeTimers();
    let resolve!: (value: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(done => { resolve = done; }));
    const service = createAccountService({ origin: '/api', fetch, changed() {}, timeoutMs });
    const pending = service.refresh();
    await service.requestLink('ignored@example.com');
    expect(fetch).toHaveBeenCalledOnce();
    expect(service.view.busy).toBe(true);
    await vi.advanceTimersByTimeAsync((timeoutMs ?? 15_000) - 1);
    expect(service.view.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(1); await pending;
    expect(service.view).toMatchObject({ status: 'error', busy: false });
    resolve(reply({ ...identity, isAdmin: true }));
    await vi.runAllTimersAsync();
    expect(service.view.session).toBeNull();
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

describe('223 startup account identity ordering', () => {
  it('a second refresh waits for the active identity read before guest cloud may start', async () => {
    let resolve!: (response: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(done => { resolve = done; }));
    const service = createAccountService({ origin: '/api', fetch, changed() {} });
    const first = service.refresh(); let finished = false;
    const boot = service.refresh().then(() => { finished = true; });
    await Promise.resolve(); expect(finished).toBe(false); expect(fetch).toHaveBeenCalledOnce();
    resolve(reply(identity)); await first; await boot;
    expect(service.view.session).toEqual(identity); expect(finished).toBe(true);
  });
});

describe('223 deletion link intake', () => {
  it('removes a deletion secret from the URL before any request without consuming it', () => {
    const replaceState = vi.fn();
    expect(takeAccountToken({ href: 'https://game.test/?room=ABCD#account-delete-token=delete-secret&other=x' }, { replaceState })).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?room=ABCD#other=x');
  });
});

describe('223 explicit account deletion', () => {
  it('captures both secret fragments in memory and cleans them in one operation without a network action', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/play#account-token=login&account-delete-token=delete&other=x' }, { replaceState })).toEqual({ login: 'login', deletion: 'delete' });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/play#other=x');
  });
  it('requests a separate deletion email with session CSRF, and never treats that request as final confirmation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply({ status: 'sent' }, 202));
    const service = createAccountService({ origin: '/api', fetch, changed() {} });
    await service.refresh(); await service.requestDeletion();
    expect(fetch.mock.calls[1]).toMatchObject(['/api/account/delete-link', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': 'server-csrf' }, body: '{}' }]);
    expect(service.view).toMatchObject({ deletionStatus: 'sent', session: identity, pendingDeletion: false });
  });
  it('reading a deletion link does not consume it; final confirmation first persists the cloud fence then sends the bound token', async () => {
    let durable = false;
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockImplementationOnce(async (_url, init) => {
      expect(durable).toBe(true); expect(init?.body).toBe('{"token":"delete-secret","confirm":true}'); return reply(null, 204);
    });
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'delete-secret', beforeDelete: async () => { durable = true; return true; }, changed() {} });
    await service.refresh(); expect(fetch).toHaveBeenCalledOnce(); expect(service.view.pendingDeletion).toBe(true);
    await service.confirmDeletion();
    expect(fetch.mock.calls[1]).toMatchObject(['/api/account/delete', { method: 'POST', headers: { 'X-CSRF-Token': 'server-csrf' } }]);
    expect(service.view).toMatchObject({ deletionStatus: 'deleted', session: null, pendingDeletion: false });
  });
  it('refuses deletion if the disable marker could not be committed, retaining the grant and local identity', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply(identity));
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'secret', beforeDelete: async () => false, changed() {} });
    await service.refresh(); await service.confirmDeletion();
    expect(fetch).toHaveBeenCalledOnce();
    expect(service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true, session: identity });
  });
  it('a failed or response-lost deletion never claims success or revives cloud sync', async () => {
    const beforeDelete = vi.fn(async () => true);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockRejectedValueOnce(new Error('response lost'));
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'secret', beforeDelete, changed() {} });
    await service.refresh(); await service.confirmDeletion();
    expect(beforeDelete).toHaveBeenCalledOnce();
    expect(service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true, session: identity });
  });
  it.each([[403, 'error'], [429, 'rate-limited'], [503, 'unavailable']])('reports deletion HTTP %s as %s without discarding local state', async (code, status) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply({}, code as number));
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'secret', beforeDelete: async () => true, changed() {} });
    await service.refresh(); await service.confirmDeletion(); expect(service.view.deletionStatus).toBe(status); expect(service.view.pendingDeletion).toBe(true);
  });
  it.each([[429, 'rate-limited'], [503, 'unavailable']])('dismissDeletion clears a failed request (%s) so the box can close and the next request starts fresh', async (code, status) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply({}, code as number));
    const changed = vi.fn();
    const service = createAccountService({ origin: '/api', fetch, changed });
    await service.refresh(); await service.requestDeletion();
    expect(service.view.deletionStatus).toBe(status);
    changed.mockClear(); service.dismissDeletion();
    expect(service.view.deletionStatus).toBe('idle'); expect(changed).toHaveBeenCalledOnce();
  });
  it('dismissDeletion leaves the final stage alone', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply({}, 403));
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'secret', beforeDelete: async () => true, changed() {} });
    await service.refresh(); await service.confirmDeletion();
    service.dismissDeletion();
    expect(service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true });
  });
  it('a stale browser grant needs a current session and cannot trigger a request while signed out', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const service = createAccountService({ origin: '/api', fetch, deletionToken: 'secret', beforeDelete: async () => true, changed() {} });
    await service.confirmDeletion(); await service.requestDeletion(); expect(fetch).not.toHaveBeenCalled();
  });
  it('probes the retained scoped bearer before cookie401 can hide a deleted cloud, and persists the disable signal', async () => {
    const onCloudDeleted = vi.fn(async () => {});
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply({ error: 'cloud-deleted' }, 410));
    const service = createAccountService({ origin: '/api', fetch, deviceToken: () => 'retained-device', onCloudDeleted, changed() {} });
    await service.refresh(); expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer retained-device' });
    expect(onCloudDeleted).toHaveBeenCalledOnce(); expect(service.view).toMatchObject({ status: 'cloud-deleted', session: null });
  });
  it('a fresh explicit login link does not attach a revoked old bearer to account discovery or confirmation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply({}, 401)).mockResolvedValueOnce(reply(identity));
    const service = createAccountService({ origin: '/api', fetch, token: 'fresh-login', deviceToken: () => 'revoked-device', changed() {} });
    await service.refresh(); await service.confirm();
    expect((fetch.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect((fetch.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(service.view.session).toEqual(identity);
  });
});

describe('223 stale account discovery revocation', () => {
  it('does not claim a newly selected cloud was deleted when the intake callback identifies an obsolete bearer response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(reply({ error: 'cloud-deleted' }, 410));
    const onCloudDeleted = vi.fn(async (_device: string | null) => false);
    const service = createAccountService({ origin: '/api', fetch, deviceToken: () => 'old-scope', onCloudDeleted, changed() {} });
    await service.refresh(); expect(onCloudDeleted).toHaveBeenCalledWith('old-scope');
    expect(service.view.status).toBe('error');
  });
});

it('URL navigation scrubs both account secrets without erasing owned history state', () => {
  const state = { wbNav: { v: 1, index: 7, identity: 12 } }, replaceState = vi.fn();
  const history = { state, replaceState };
  expect(takeAccountLinks({ href: 'https://game.test/en/?room=K7QD#account-token=login&account-delete-token=delete' }, history)).toEqual({ login: 'login', deletion: 'delete' });
  expect(replaceState).toHaveBeenCalledExactlyOnceWith(state, '', '/en/?room=K7QD');
  expect(JSON.stringify(replaceState.mock.calls)).not.toMatch(/login|delete/);
});

it('consumes only the replay token and preserves account links, query and path', async () => {
  const replaceState = vi.fn();
  expect(takeReplayLink({ href: 'https://wobble-beach.gg/en/?x=1#replay=a%2Fb&account-token=login' }, { replaceState })).toBe('a/b');
  expect(replaceState).toHaveBeenCalledWith(null, '', '/en/?x=1#account-token=login');
  expect(takeAccountLinks({ href: 'https://wobble-beach.gg/#account-token=login' }, { replaceState }).login).toBe('login');
  replaceState.mockClear();
  expect(takeReplayLink({ href: 'https://wobble-beach.gg/#replay=' }, { replaceState })).toBe('');
  expect(replaceState).toHaveBeenCalledWith(null, '', '/');
  replaceState.mockClear();
  expect(takeReplayLink({ href: 'https://wobble-beach.gg/#account-token=login' }, { replaceState })).toBeNull();
  expect(replaceState).not.toHaveBeenCalled();
});

it('URL navigation replay consumption preserves owned history state and unrelated fragment fields', () => {
  const state = { wbNav: { v: 1, index: 8, identity: 12 }, marker: 'retained' }, replaceState = vi.fn();
  const history = { state, replaceState };
  expect(takeReplayLink({ href: 'https://game.test/en/?room=K7QD#replay=shared&account-token=login' }, history)).toBe('shared');
  expect(replaceState).toHaveBeenCalledExactlyOnceWith(state, '', '/en/?room=K7QD#account-token=login');
  expect(state).toEqual({ wbNav: { v: 1, index: 8, identity: 12 }, marker: 'retained' });
});

 it('keeps an active session on network failure and distinguishes a fresh guest from a returning signed-out device', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockRejectedValueOnce(new Error('offline'));
  const service = createAccountService({ origin: '/api', fetch, changed() {} });
  await service.refresh(); await service.refresh();
  expect(service.view).toMatchObject({ session: identity, status: 'error' });
  const guest = setup([reply({}, 401)]).service;
  await guest.refresh(); expect(guest.view.status).toBe('idle');
 });

it('retains the signed-out notice across reload and awaits confirmed sign-out cleanup, including explicit logout', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply({}, 401)).mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply(null, 204));
  const onSignedOut = vi.fn(async () => {});
  const service = createAccountService({ origin: '/api', fetch, wasSignedOut: () => true, onSignedOut, changed() {} });
  expect(service.view.status).toBe('signed-out');
  await service.refresh(); expect(service.view.status).toBe('signed-out');
  expect(onSignedOut).toHaveBeenCalledOnce();
  await service.refresh(); expect(service.view.status).toBe('idle');
  await service.logout(); expect(service.view).toMatchObject({ session: null, status: 'signed-out' });
  expect(onSignedOut).toHaveBeenCalledTimes(2);
});

it('completes explicit logout when the server reports the session already ended', async () => {
  const onSignedOut = vi.fn(async () => {});
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(reply(identity)).mockResolvedValueOnce(reply({}, 401));
  const account = createAccountService({ origin: '/api', fetch, onSignedOut, changed() {} });
  await account.refresh(); await account.logout();
  expect(account.view).toMatchObject({ session: null, status: 'signed-out' });
  expect(onSignedOut).toHaveBeenCalledOnce();
});

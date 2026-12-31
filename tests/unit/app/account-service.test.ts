import { describe, expect, it, vi } from 'vitest';
import type { AccountReply } from '../../../src/app/account-request';
import { accountApiOrigin, createAccountService, guestImportNoteOf, takeAccountLinks, takeReplayLink } from '../../../src/app/account-service';
import { memoryAccount, replyOf } from './memory-account';

const identity = { accountId: 'server-account', isAdmin: false, email: 'player@example.com', csrfToken: 'server-csrf' };
const reply = (body: unknown, status = 200) => replyOf(status, body);
/** The in-memory adapter answering from a queue; an exhausted queue answers 401. */
const answering = (responses: AccountReply[]) => memoryAccount(() => responses.shift() ?? reply({}, 401));
/** The in-memory adapter whose first request stays open until `resolve`, and whose later requests answer from `rest`. */
const holding = (rest: AccountReply[] = []) => {
  let resolve!: (reply: AccountReply) => void, first = true;
  const mem = memoryAccount(() => { if (first) { first = false; return new Promise<AccountReply>(done => { resolve = done; }); } return rest.shift() ?? reply({}, 401); });
  return { mem, resolve: (r: AccountReply) => resolve(r) };
};
const setup = (responses: AccountReply[] = [], token: string | null = null, enabled = true) => {
  const mem = answering(responses);
  const changed = vi.fn();
  const service = createAccountService({ requests: enabled ? mem.for : null, token, changed });
  return { service, requests: mem.requests, changed };
};
const make = (responses: AccountReply[] = [], extra: Partial<Parameters<typeof createAccountService>[0]> = {}) => {
  const mem = answering(responses);
  return { service: createAccountService({ requests: mem.for, changed() {}, ...extra }), requests: mem.requests };
};

describe('223 account identity service', () => {
  it('has no network activity before an explicit action and remains guest without an API', async () => {
    const { service, requests } = setup([], 'secret', false);
    expect(service.view).toMatchObject({ enabled: false, session: null, status: 'unavailable' });
    await service.refresh(); await service.requestLink('a@example.com'); await service.confirm(); await service.logout();
    expect(requests).toHaveLength(0);
  });
  it('requests a neutral email response and never role or device data', async () => {
    const { service, requests } = setup([reply({ status: 'sent' }, 202)]);
    await service.requestLink(' a@example.com ');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: 'POST', path: '/account/login', body: { email: 'a@example.com' }, auth: { session: 'none', device: 'none' } });
    expect(service.view).toMatchObject({ status: 'sent', session: null, busy: false });
  });
  it('shows a server email rejection specifically and reads its error body', async () => {
    const { service } = setup([reply({ error: 'email' }, 400)]);
    await service.requestLink('player@example.com');
    expect(service.view).toMatchObject({ status: 'email', session: null, busy: false });
  });
  it('refresh never consumes a pending link; explicit confirmation alone supplies its token', async () => {
    const { service, requests } = setup([reply({}, 401), reply(identity)], 'secret');
    await service.refresh();
    expect(service.view.pendingConfirmation).toBe(true);
    expect(requests[0]).toMatchObject({ method: 'GET', path: '/account', auth: { session: 'none', device: 'none' }, body: null });
    await service.confirm();
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/account/confirm', headers: { 'X-Wobble-Confirm': '1' }, body: { token: 'secret' }, auth: { session: 'none', device: 'none' } });
    expect(service.view).toMatchObject({ session: identity, pendingConfirmation: false });
    await service.confirm();
    expect(requests).toHaveLength(2);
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
  it('keeps tag on session reads, link confirmation and code sign-in, and supports older servers', async () => {
    const read = setup([reply({ ...identity, tag: 4821 }), reply(identity)]).service;
    await read.refresh(); expect(read.view.session).toMatchObject({ tag: 4821 });
    await read.refresh(); expect(read.view.session?.tag).toBeUndefined();
    expect(read.view.session).toMatchObject(identity);
    const link = setup([reply({ ...identity, tag: 4821 })], 'secret').service;
    await link.confirm(); expect(link.view.session).toMatchObject({ tag: 4821 });
    const code = setup([reply({ ...identity, tag: 4821 })]).service;
    await code.submitCode('123456'); expect(code.view.session).toMatchObject({ tag: 4821 });
  });
  it('signs out using the session CSRF token, clearing identity only after success', async () => {
    const { service, requests } = setup([reply(identity), reply({}, 500), reply(null, 204)]);
    await service.refresh(); await service.logout();
    expect(service.view.session).toEqual(identity);
    expect(service.view.status).toBe('error');
    await service.logout();
    expect(requests[2]).toMatchObject({ method: 'POST', path: '/account/logout', auth: { session: 'required', device: 'none' } });
    expect(service.view.session).toBeNull();
  });
  it.each([[429, 'rate-limited'], [503, 'unavailable'], [400, 'error'], [500, 'error']])('shows HTTP %s as %s without accepting a link', async (code, status) => {
    const { service } = setup([reply({}, code as number)], 'secret');
    await service.confirm();
    expect(service.view).toMatchObject({ status, pendingConfirmation: true, session: null, busy: false });
  });
  it('names the wait of a refused link request and drops it with the next request (#2312)', async () => {
    const { service } = setup([replyOf(429, {}, 30_000), replyOf(429, {}), reply({ ok: true }, 202)]);
    await service.requestLink('a@b.test');
    expect(service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: 30_000 });
    await service.requestLink('a@b.test');
    expect(service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: undefined });
  });
  it('shows a persistent signed-out notice after an expired session on 401', async () => {
    const { service } = setup([reply(identity), reply({}, 401), reply({}, 401)]);
    await service.refresh(); await service.refresh();
    expect(service.view).toMatchObject({ session: null, status: 'signed-out' });
    await service.refresh();
    expect(service.view.status).toBe('signed-out');
  });
  it('a session read that finds no session keeps the open mail and its address, also after an earlier sign-out (#2780)', async () => {
    for (const signedOut of [false, true]) {
      const { service } = make([reply({ status: 'sent' }, 202), reply({}, 401), reply({ error: 'wrong-code' }, 401), reply({}, 401)], { wasSignedOut: () => signedOut });
      await service.requestLink(' a@example.com '); await service.refresh();
      expect(service.view).toMatchObject({ status: 'sent', mailTo: 'a@example.com' });
      await service.submitCode('000000'); await service.refresh();
      expect(service.view).toMatchObject({ status: 'wrong-code', mailTo: 'a@example.com' });
    }
  });
  it('a session read that finds a session, or gets no answer, ends the open mail step (#2780)', async () => {
    for (const [answer, status] of [[reply(identity), 'idle'], [replyOf(429, {}), 'rate-limited'], [replyOf(503), 'unavailable']] as const) {
      const { service } = make([reply({ status: 'sent' }, 202), answer]);
      await service.requestLink('a@example.com'); await service.refresh();
      expect(service.view.status).toBe(status);
      expect(service.view.mailTo).toBeUndefined();
    }
  });
  it('keeps the wrong-browser message across a refresh', async () => {
    const { service } = setup([reply({ error: 'wrong-browser' }, 401), reply({}, 401)], 'other-browser-link');
    await service.confirm();
    await service.refresh();
    expect(service.view.status).toBe('wrong-browser');
  });
  it('tells a link opened in another browser apart from an expired one', async () => {
    const { service } = setup([reply({ error: 'wrong-browser' }, 401)], 'other-browser-link');
    await service.confirm();
    expect(service.view).toMatchObject({ status: 'wrong-browser', pendingConfirmation: false });
  });
  it.each([false, true])('reports a rejected link independently of a live session (%s), including after refresh', async signedIn => {
    const { service, requests } = setup([
      reply(signedIn ? identity : {}, signedIn ? 200 : 401),
      reply({ error: 'invalid-link' }, 401),
      reply(signedIn ? identity : {}, signedIn ? 200 : 401),
      reply({ status: 'sent' }, 202),
    ], 'used-or-expired');
    await service.refresh();
    await service.confirm();
    expect(service.view).toMatchObject({ status: 'invalid-link', session: signedIn ? identity : null, pendingConfirmation: false });
    await service.confirm();
    expect(requests).toHaveLength(2);
    // Reopening the account screen reads the cookie; that must not hide the rejected link.
    await service.refresh();
    expect(service.view).toMatchObject({ status: 'invalid-link', session: signedIn ? identity : null });
    await service.requestLink('a@example.com');
    expect(service.view.status).toBe('sent');
    service.receiveToken('fresh');
    expect(service.view).toMatchObject({ status: 'idle', pendingConfirmation: true });
  });
  it('does not discard a newer link delivered while an older confirmation is in flight', async () => {
    const { mem, resolve } = holding([reply(identity)]);
    const service = createAccountService({ requests: mem.for, token: 'old', changed() {} });
    const pending = service.confirm();
    service.receiveToken('new');
    resolve(reply({ error: 'invalid-link' }, 401));
    await pending;
    expect(service.view).toMatchObject({ status: 'idle', pendingConfirmation: true });
    await service.confirm();
    expect(mem.requests[1].body).toEqual({ token: 'new' });
    expect(service.view.session).toEqual(identity);
  });
  it('rejects malformed and non-JSON login/session responses', async () => {
    const { service } = setup([reply({}), replyOf(200), reply({ ...identity, csrfToken: '' })]);
    await service.requestLink('a@example.com'); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view.status).toBe('error');
    await service.refresh(); expect(service.view).toMatchObject({ status: 'error', session: null });
  });
  it('serializes actions and never accepts late identity after the deadline', async () => {
    const { mem, resolve } = holding();
    const service = createAccountService({ requests: mem.for, changed() {} });
    const pending = service.refresh();
    expect(await service.requestLink('ignored@example.com'), 'tells the caller that nothing was sent').toBe(false);
    expect(mem.requests).toHaveLength(1);
    expect(service.view.busy).toBe(true);
    resolve(replyOf(0)); await pending;
    expect(service.view).toMatchObject({ status: 'error', busy: false });
    resolve(reply({ ...identity, isAdmin: true }));
    await Promise.resolve();
    expect(service.view.session).toBeNull();
    expect(mem.requests).toHaveLength(1);
  });
  it('handles network failure without leaking it to the UI', async () => {
    const { service } = setup([replyOf(0)]);
    await service.requestLink('a@example.com');
    expect(service.view).toMatchObject({ status: 'error', busy: false, session: null });
  });
});

describe('223 email link intake and API origin', () => {
  it('removes just the link token immediately while preserving room/search/hash navigation', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/play?room=ABCD#account-token=a%2Bb&other=x' }, { replaceState }).login).toBe('a+b');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/play?room=ABCD#other=x');
  });
  it('reads the masked address the link names and scrubs it with the token', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/#account-token=t&account-hint=p%2A%2A%2A%40example.com&other=x' }, { replaceState })).toEqual({ login: 't', deletion: null, hint: 'p***@example.com' });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/#other=x');
  });
  it('removes empty tokens and leaves ordinary navigation untouched', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/#account-token=' }, { replaceState }).login).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    replaceState.mockClear();
    expect(takeAccountLinks({ href: 'https://game.test/#other=x' }, { replaceState }).login).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
  it.each([[undefined, null], ['', null], ['/api/', '/api'], ['https://game.test/api', '/api'], ['https://other.test/api', null], ['//other.test/api', null], ['/api?secret=x', null]])('accepts only configured same-origin API %s', (config, expected) => {
    expect(accountApiOrigin(config ?? undefined, 'https://game.test')).toBe(expected);
  });
});

describe('223 links arriving on an already open page', () => {
  it('queues a fresh link without auto-confirming or losing it to an older in-flight confirmation', async () => {
    const { mem, resolve } = holding([reply({ ...identity, accountId: 'new-account' })]);
    const service = createAccountService({ requests: mem.for, token: 'old-token', changed() {} });
    expect(typeof service.receiveToken).toBe('function');
    const confirming = service.confirm();
    service.receiveToken('new-token');
    expect(mem.requests).toHaveLength(1);
    expect(service.view.pendingConfirmation).toBe(true);
    resolve(reply(identity)); await confirming;
    expect(service.view.pendingConfirmation).toBe(true);
    expect(mem.requests[0].body).toEqual({ token: 'old-token' });
    await service.confirm();
    expect(mem.requests[1].body).toEqual({ token: 'new-token' });
    expect(service.view).toMatchObject({ pendingConfirmation: false, session: { accountId: 'new-account' } });
  });
});

describe('223 startup account identity ordering', () => {
  it('a second refresh waits for the active identity read before guest cloud may start', async () => {
    const { mem, resolve } = holding();
    const service = createAccountService({ requests: mem.for, changed() {} });
    const first = service.refresh(); let finished = false;
    const boot = service.refresh().then(() => { finished = true; });
    await Promise.resolve(); expect(finished).toBe(false); expect(mem.requests).toHaveLength(1);
    resolve(reply(identity)); await first; await boot;
    expect(service.view.session).toEqual(identity); expect(finished).toBe(true);
  });
});

describe('223 deletion link intake', () => {
  it('removes a deletion secret from the URL before any request without consuming it', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/?room=ABCD#account-delete-token=delete-secret&other=x' }, { replaceState }).login).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?room=ABCD#other=x');
  });
});

describe('223 explicit account deletion', () => {
  it('captures both secret fragments in memory and cleans them in one operation without a network action', () => {
    const replaceState = vi.fn();
    expect(takeAccountLinks({ href: 'https://game.test/play#account-token=login&account-delete-token=delete&other=x' }, { replaceState })).toEqual({ login: 'login', deletion: 'delete', hint: null });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/play#other=x');
  });
  it('requests a separate deletion email with the session, and never treats that request as final confirmation', async () => {
    const { service, requests } = make([reply(identity), reply({ status: 'sent' }, 202)]);
    await service.refresh(); await service.requestDeletion();
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/account/delete-link', auth: { session: 'required', device: 'if-held' }, body: {} });
    expect(service.view).toMatchObject({ deletionStatus: 'sent', session: identity, pendingDeletion: false });
  });
  it('sends the language the game shows with the deletion email request (2031)', async () => {
    let shown: 'fr' | 'pl' = 'fr';
    const { service, requests } = make([reply(identity), reply({ status: 'sent' }, 202)], { language: () => shown });
    await service.refresh(); shown = 'pl'; await service.requestDeletion();
    expect(requests[1]).toMatchObject({ path: '/account/delete-link', body: { lang: 'pl' } });
  });
  it.each([[403, 'error'], [429, 'rate-limited'], [503, 'unavailable']])('reports deletion HTTP %s as %s without discarding local state', async (code, status) => {
    const { service } = make([reply(identity), reply({}, code as number)], { deletionToken: 'secret', beforeDelete: async () => true });
    await service.refresh(); await service.confirmDeletion(); expect(service.view.deletionStatus).toBe(status); expect(service.view.pendingDeletion).toBe(true);
  });
  it.each([[429, 'rate-limited'], [503, 'unavailable']])('dismissDeletion clears a failed request (%s) so the box can close and the next request starts fresh', async (code, status) => {
    const changed = vi.fn();
    const { service } = make([reply(identity), reply({}, code as number)], { changed });
    await service.refresh(); await service.requestDeletion();
    expect(service.view.deletionStatus).toBe(status);
    changed.mockClear(); service.dismissDeletion();
    expect(service.view.deletionStatus).toBe('idle'); expect(changed).toHaveBeenCalledOnce();
  });
  it('dismissDeletion leaves the final stage alone', async () => {
    const { service } = make([reply(identity), reply({}, 403)], { deletionToken: 'secret', beforeDelete: async () => true });
    await service.refresh(); await service.confirmDeletion();
    service.dismissDeletion();
    expect(service.view).toMatchObject({ deletionStatus: 'error', pendingDeletion: true });
  });
  it('the final deletion sends the session and a held device secret', async () => {
    const { service, requests } = make([reply(identity), reply(null, 204)], { deletionToken: 'secret', beforeDelete: async () => true, deviceToken: () => 'device-secret' });
    await service.refresh(); await service.confirmDeletion();
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/account/delete', auth: { session: 'required', device: 'if-held' }, body: { token: 'secret', confirm: true }, device: 'device-secret' });
  });
  it('a stale browser grant needs a current session and cannot trigger a request while signed out', async () => {
    const { service, requests } = make([], { deletionToken: 'secret', beforeDelete: async () => true });
    await service.confirmDeletion(); await service.requestDeletion(); expect(requests).toHaveLength(0);
  });
  it('a fresh explicit login link does not attach a revoked old bearer to account discovery or confirmation', async () => {
    const { service, requests } = make([reply({}, 401), reply(identity)], { token: 'fresh-login', deviceToken: () => 'revoked-device' });
    await service.refresh(); await service.confirm();
    expect(requests[0].device).toBeNull();
    expect(requests[1].device).toBeNull();
    expect(service.view.session).toEqual(identity);
  });
});


it('URL navigation scrubs both account secrets without erasing owned history state', () => {
  const state = { wbNav: { v: 1, index: 7, identity: 12 } }, replaceState = vi.fn();
  const history = { state, replaceState };
  expect(takeAccountLinks({ href: 'https://game.test/en/?room=K7QD#account-token=login&account-delete-token=delete' }, history)).toEqual({ login: 'login', deletion: 'delete', hint: null });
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
  const { service } = make([reply(identity), replyOf(0)]);
  await service.refresh(); await service.refresh();
  expect(service.view).toMatchObject({ session: identity, status: 'error' });
  const guest = setup([reply({}, 401)]).service;
  await guest.refresh(); expect(guest.view.status).toBe('idle');
});

describe('sign-in code', () => {
  it('posts the six digits without a session and signs in like the link', async () => {
    const { service, requests } = setup([reply({ status: 'sent' }, 202), reply(identity)]);
    await service.requestLink('a@example.com');
    await service.submitCode('123456');
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/account/login/code', body: { code: '123456' }, auth: { session: 'none', device: 'none' } });
    expect(service.view).toMatchObject({ session: identity, status: 'idle', pendingConfirmation: false, busy: false });
  });
  it('strips spaces and dashes between the digits before it sends', async () => {
    for (const pasted of ['123 456', '123-456', ' 123456 ', '1 2 3 - 4 5 6', '123–456', '123\n456']) {
      const { service, requests } = setup([reply(identity)]);
      await service.submitCode(pasted);
      expect(requests[0].body).toEqual({ code: '123456' });
    }
  });
  it('keeps leading zeros as text', async () => {
    const { service, requests } = setup([reply(identity)]);
    await service.submitCode('000042');
    expect(requests[0].body).toEqual({ code: '000042' });
  });
  it('treats anything that is not six digits as a wrong code without a request', async () => {
    for (const bad of ['', '12345', '1234567', 'abcdef', '12a456']) {
      const { service, requests } = setup();
      await service.submitCode(bad);
      expect(requests, bad).toHaveLength(0);
      expect(service.view.status).toBe('wrong-code');
    }
  });
  it.each([
    [401, { error: 'wrong-code' }, 'wrong-code'],
    [401, { error: 'expired' }, 'code-expired'],
    [429, { error: 'too-many-attempts' }, 'code-locked'],
    [429, { error: 'rate-limit' }, 'rate-limited'],
    [400, { error: 'code' }, 'wrong-code'],
    [503, { error: 'account-unavailable' }, 'unavailable'],
    [500, {}, 'error'],
  ] as const)('maps %i %j to %s and stays signed out', async (code, body, want) => {
    const { service } = setup([reply(body, code)]);
    await service.submitCode('123456');
    expect(service.view).toMatchObject({ status: want, session: null, busy: false });
  });
  it('keeps the field usable after a wrong code: the next try goes out and can sign in', async () => {
    const { service, requests } = setup([reply({ error: 'wrong-code' }, 401), reply(identity)]);
    await service.submitCode('111111');
    await service.submitCode('222222');
    expect(requests).toHaveLength(2);
    expect(service.view).toMatchObject({ session: identity, status: 'idle' });
  });
  it('reports a network failure as an error and does not sign in', async () => {
    const { service } = setup([replyOf(0)]);
    await service.submitCode('123456');
    expect(service.view).toMatchObject({ status: 'error', session: null, busy: false });
  });
  it('does nothing without an API, and one request at a time', async () => {
    const off = setup([], null, false);
    await off.service.submitCode('123456');
    expect(off.requests).toHaveLength(0);
    const { service, requests } = setup([reply(identity)]);
    await Promise.all([service.submitCode('123456'), service.submitCode('123456')]);
    expect(requests).toHaveLength(1);
  });
  it('binds the wait of a refused request to that request (#2579)', async () => {
    // Link then code: the older link wait never shows for a code request.
    const a = setup([replyOf(429, {}, 90_000), replyOf(429, { error: 'rate-limit' }), replyOf(429, { error: 'too-many-attempts' }, 120_000), reply(identity)]);
    await a.service.requestLink('a@b.test');
    expect(a.service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: 90_000 });
    await a.service.submitCode('123456');
    expect(a.service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: undefined });
    // The code request's own wait shows, and the next code request drops it.
    await a.service.submitCode('123456');
    expect(a.service.view).toMatchObject({ status: 'code-locked', retryAfterMs: 120_000 });
    await a.service.submitCode('123456');
    expect(a.service.view).toMatchObject({ session: identity, retryAfterMs: undefined });
    // Code then link: the older code wait never shows for a link request.
    const b = setup([replyOf(429, { error: 'rate-limit' }, 120_000), replyOf(429, {}), reply({ status: 'sent' }, 202)]);
    await b.service.submitCode('123456');
    expect(b.service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: 120_000 });
    await b.service.requestLink('a@b.test');
    expect(b.service.view).toMatchObject({ status: 'rate-limited', retryAfterMs: undefined });
    // A request that is not refused shows no wait either.
    const c = setup([replyOf(429, { error: 'rate-limit' }, 120_000), reply({ error: 'wrong-code' }, 401)]);
    await c.service.submitCode('123456');
    await c.service.submitCode('123456');
    expect(c.service.view).toMatchObject({ status: 'wrong-code', retryAfterMs: undefined });
  });
  it('drops a received link token once the code has signed in', async () => {
    const { service } = setup([reply(identity)], 'secret');
    expect(service.view.pendingConfirmation).toBe(true);
    await service.submitCode('123456');
    expect(service.view).toMatchObject({ session: identity, pendingConfirmation: false });
  });
});

describe('economy of a save reply (#1347)', () => {
  it('maps economy live to the guest-import note, and shadow, no field or no reply to none', () => {
    expect(guestImportNoteOf({ economy: 'live' })).toBe(true);
    expect(guestImportNoteOf({ economy: 'shadow' })).toBe(false);
    expect(guestImportNoteOf({})).toBe(false);
    expect(guestImportNoteOf(null)).toBe(false);
    expect(guestImportNoteOf(undefined)).toBe(false);
  });
  it('ignores an economy value the client does not know', () => {
    expect(guestImportNoteOf({ economy: 'LIVE' })).toBe(false);
    expect(guestImportNoteOf({ economy: true })).toBe(false);
    expect(guestImportNoteOf('live')).toBe(false);
  });
});

describe('3210 the messages end with the session', () => {
  it('after the server ended it, never before or after a refused sign-out', async () => {
    const accountEnded = vi.fn();
    const { service } = make([reply(identity), reply({}, 500), reply(null, 204)], { accountEnded });
    await service.refresh(); await service.logout();
    expect(accountEnded).not.toHaveBeenCalled();
    await service.logout();
    expect(accountEnded).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { AccountReply } from '../../../src/app/account-request';
import { createAccountService } from '../../../src/app/account-service';
import { memoryAccount, replyOf } from './memory-account';

const identity = { accountId: 'a-1', isAdmin: false, email: 'player@example.com', csrfToken: 'csrf-1' };
const reply = (status: number, body: unknown = {}) => replyOf(status, body);
const sent = () => reply(202, { status: 'sent' });
const NO_REPLY: AccountReply = { kind: 'failed', status: 0, body: undefined, retryAfterMs: null };
const IDLE = { stage: 'idle', problem: null };

/** A signed-in service; every later request answers from `answers`, in order. */
async function signedIn(...answers: AccountReply[]) {
  const queue = [reply(200, identity), ...answers];
  const mem = memoryAccount(() => queue.shift() ?? NO_REPLY);
  const onSignedOut = vi.fn(async () => {});
  const service = createAccountService({ requests: mem.for, changed() {}, language: () => 'de', onSignedOut });
  await service.refresh();
  return { service, onSignedOut, state: () => service.view.signOutOthers, later: () => mem.requests.slice(1) };
}

describe('2649 sign out other devices', () => {
  it('asks for a code, then confirms it, and stays signed in', async () => {
    const f = await signedIn(sent(), reply(204, null));
    expect(f.state()).toEqual(IDLE);
    await f.service.requestSignOutOthers?.();
    expect(f.state()).toEqual({ stage: 'code', problem: null });
    await f.service.confirmSignOutOthers?.('048-213');
    expect(f.state()).toEqual({ stage: 'done', problem: null });
    expect(f.later()).toMatchObject([
      { method: 'POST', path: '/account/logout-others/code', body: { lang: 'de' }, auth: { session: 'required', device: 'none' } },
      { method: 'POST', path: '/account/logout-others', body: { code: '048213', confirm: true }, auth: { session: 'required', device: 'none' } },
    ]);
    expect(f.service.view).toMatchObject({ session: identity, status: 'idle', busy: false });
    expect(f.onSignedOut).not.toHaveBeenCalled();
  });

  it('cancelling sends nothing and forgets the attempt', async () => {
    const f = await signedIn(sent());
    await f.service.requestSignOutOthers?.();
    f.service.dismissSignOutOthers?.();
    expect(f.state()).toEqual(IDLE);
    expect(f.later()).toHaveLength(1);
  });

  it('a code without six digits is a wrong code without a request', async () => {
    const f = await signedIn(sent());
    await f.service.requestSignOutOthers?.();
    await f.service.confirmSignOutOthers?.('12 34');
    expect(f.state()).toEqual({ stage: 'code', problem: 'wrong-code' });
    expect(f.later()).toHaveLength(1);
  });

  it.each([
    ['a wrong code keeps the field', reply(403, { error: 'wrong-code' }), { stage: 'code', problem: 'wrong-code' }],
    ['an expired code asks for a new one', reply(403, { error: 'code-expired' }), { stage: 'idle', problem: 'code-expired' }],
    ['a locked code asks for a new one', reply(429, { error: 'too-many-attempts' }), { stage: 'idle', problem: 'code-locked' }],
    ['a rate limit keeps the field', reply(429, { error: 'rate-limit' }), { stage: 'code', problem: 'rate-limited' }],
    ['a refused request ended nothing', reply(400, { error: 'confirmation-required' }), { stage: 'code', problem: 'failed' }],
    ['no answer leaves the result unknown', NO_REPLY, { stage: 'code', problem: 'unknown', unsettled: true }],
    ['a server error leaves the result unknown', reply(503), { stage: 'code', problem: 'unknown', unsettled: true }],
  ] as const)('%s', async (_name, answer, want) => {
    const f = await signedIn(sent(), answer);
    await f.service.requestSignOutOthers?.();
    await f.service.confirmSignOutOthers?.('048213');
    expect(f.state()).toEqual(want);
    expect(f.service.view).toMatchObject({ session: identity, status: 'idle', busy: false });
    expect(f.later()).toHaveLength(2);
  });

  it('after a lost answer the same code settles it, and nothing is sent before the player asks again', async () => {
    const f = await signedIn(sent(), NO_REPLY, reply(204, null));
    await f.service.requestSignOutOthers?.();
    await f.service.confirmSignOutOthers?.('048213');
    expect(f.later()).toHaveLength(2);
    await f.service.confirmSignOutOthers?.('048213');
    expect(f.state()).toEqual({ stage: 'done', problem: null });
    expect(f.later()[2]).toEqual(f.later()[1]);
  });

  it.each([
    ['a rate limit', reply(429, { error: 'rate-limit' }), { stage: 'code', problem: 'rate-limited', unsettled: true }],
    ['a wrong code', reply(403, { error: 'wrong-code' }), { stage: 'code', problem: 'wrong-code', unsettled: true }],
    ['a locked code', reply(429, { error: 'too-many-attempts' }), { stage: 'idle', problem: 'code-locked', unsettled: true }],
    ['any other refusal, which proves nothing about the first try', reply(400), { stage: 'code', problem: 'unknown', unsettled: true }],
  ] as const)('a lost answer stays unsettled through %s, a new code and Cancel, until a confirmation goes through', async (_name, refusal, want) => {
    const f = await signedIn(sent(), NO_REPLY, refusal, sent(), reply(204, null));
    await f.service.requestSignOutOthers?.();
    await f.service.confirmSignOutOthers?.('048213');
    await f.service.confirmSignOutOthers?.('048213');
    expect(f.state()).toEqual(want);
    f.service.dismissSignOutOthers?.();
    expect(f.state()).toEqual({ stage: 'idle', problem: null, unsettled: true });
    await f.service.requestSignOutOthers?.();
    expect(f.state()).toEqual({ stage: 'code', problem: null, unsettled: true });
    await f.service.confirmSignOutOthers?.('111222');
    expect(f.state()).toEqual({ stage: 'done', problem: null });
  });

  it.each([
    ['no answer', NO_REPLY, 'failed'], ['the mail service down', reply(503), 'failed'], ['a bad reply', reply(202, {}), 'failed'], ['a rate limit', reply(429), 'rate-limited'],
  ] as const)('%s for the code request leaves the request open', async (_name, answer, problem) => {
    const f = await signedIn(answer);
    await f.service.requestSignOutOthers?.();
    expect(f.state()).toEqual({ stage: 'idle', problem });
  });

  it('a lost session is read again: signed out when it is gone', async () => {
    const f = await signedIn(reply(401), reply(401));
    await f.service.requestSignOutOthers?.();
    expect(f.later().map(r => r.path)).toEqual(['/account/logout-others/code', '/account']);
    expect(f.service.view).toMatchObject({ session: null, status: 'signed-out', signOutOthers: IDLE });
    expect(f.onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('a newer sign-in of another tab is kept and starts from the beginning', async () => {
    const newer = { ...identity, csrfToken: 'csrf-2' };
    const f = await signedIn(sent(), reply(403, { error: 'csrf' }), reply(200, newer));
    await f.service.requestSignOutOthers?.();
    await f.service.confirmSignOutOthers?.('048213');
    expect(f.service.view).toMatchObject({ session: newer, signOutOthers: IDLE });
    expect(f.onSignedOut).not.toHaveBeenCalled();
  });

  it('needs a session, and a second press while a request runs sends nothing', async () => {
    const guest = memoryAccount(() => sent());
    const out = createAccountService({ requests: guest.for, changed() {} });
    await out.requestSignOutOthers?.();
    expect(guest.requests).toHaveLength(0);
    const f = await signedIn(sent(), reply(204, null));
    await f.service.requestSignOutOthers?.();
    await Promise.all([f.service.confirmSignOutOthers?.('048213'), f.service.confirmSignOutOthers?.('048213')]);
    expect(f.later()).toHaveLength(2);
  });
});

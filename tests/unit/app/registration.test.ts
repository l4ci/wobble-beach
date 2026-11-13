import { describe, expect, it, vi } from 'vitest';
import { createIdentity } from '../../../src/app/identity';
import { createVisitTracker } from '../../../src/app/visit-tracker';
import type { VisitMessage } from '@wobble/shared/protocol';

const session = { accountId: 'account-id', isAdmin: false, email: 'private@example.com', csrfToken: 'csrf' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('983 registration notification', () => {
  it.each(['link', 'code'] as const)('consumes the transient signal once from a %s sign-in through identity', async method => {
    const messages: VisitMessage[] = [];
    let tick!: () => void;
    const tracker = createVisitTracker({
      send: msg => { messages.push(msg); }, beacon() {},
      schedule: fn => { tick = fn; return () => {}; },
      visibility: { hidden: () => false, onChange() {} }, onPageHide() {},
      referrer: () => '', path: () => '/', host: () => 'game.test', newId: () => '11111111-1111-4111-8111-111111111111',
    });
    const onRegistered = vi.fn(() => tracker.event('registered'));
    const responses = [reply({ ...session, firstActivation: true }), reply({ ...session, firstActivation: true }), reply({ ...session, firstActivation: false })];
    const identity = createIdentity({ origin: '/api', cloud: null, token: 'first-link',
      fetch: vi.fn(async () => responses.shift()!), onRegistered,
    });
    tracker.start();
    const signIn = () => method === 'link' ? identity.confirm() : identity.submitCode('123456');
    await signIn(); tick();
    expect(onRegistered.mock.calls).toEqual([[]]);
    expect(identity.view.session).toEqual(session);
    expect(identity.view.session).not.toHaveProperty('firstActivation');
    // A session read cannot emit a registration, even if an older server returns a stale signal.
    await identity.refresh(); tick();
    identity.receiveToken('later-link'); await signIn(); tick();
    expect(onRegistered).toHaveBeenCalledOnce();
    expect(messages.flatMap(m => m.events ?? [])).toEqual([{ seq: 1, kind: 'registered' }]);
  });

  it.each([undefined, false, 'true', 1])('does not notify for a missing, false or malformed signal (%s)', async firstActivation => {
    const onRegistered = vi.fn();
    const identity = createIdentity({ origin: '/api', cloud: null, token: 'link', fetch: vi.fn(async () => reply({ ...session, firstActivation })), onRegistered });
    await identity.confirm();
    expect(onRegistered).not.toHaveBeenCalled();
    expect(identity.view.status).toBe(firstActivation === undefined || firstActivation === false ? 'idle' : 'error');
  });

  it('ignores first-activation hints on rejected or invalid sign-in replies', async () => {
    const onRegistered = vi.fn();
    const responses = [reply({ ...session, firstActivation: true }, 401), reply({ firstActivation: true })];
    const identity = createIdentity({ origin: '/api', cloud: null, fetch: vi.fn(async () => responses.shift()!), onRegistered });
    await identity.submitCode('123456'); await identity.submitCode('123456');
    expect(onRegistered).not.toHaveBeenCalled();
    expect(identity.view.session).toBeNull();
  });

  it('keeps a successful sign-in when telemetry throws', async () => {
    const identity = createIdentity({ origin: '/api', cloud: null, fetch: vi.fn(async () => reply({ ...session, firstActivation: true })),
      onRegistered() { throw new Error('telemetry unavailable'); },
    });
    await identity.submitCode('123456');
    expect(identity.view.status).toBe('idle');
    expect(identity.view.session).toEqual(session);
  });
});

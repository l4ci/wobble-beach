import { describe, expect, it, vi } from 'vitest';
import { startHeartbeat } from '../../../src/app/account-heartbeat';
import { createAccountService } from '../../../src/app/account-service';
import type { AccountReply } from '../../../src/app/account-request';
import { memoryAccount, replyOf } from './memory-account';

const MIN = 60_000;
function setup(state: { signedIn: boolean; visible: boolean }, send = vi.fn(async () => {})) {
  let now = 0, tick: () => void = () => {};
  const hb = startHeartbeat({ send, signedIn: () => state.signedIn, visible: () => state.visible, now: () => now, every: 5 * MIN, setInterval: fn => { tick = fn; } });
  return { hb, send, fire: () => tick(), at: (t: number) => { now = t; } };
}
describe('941 heartbeat', () => {
  it('beats only while signed in and visible; guests send nothing', () => {
    const state = { signedIn: false, visible: true };
    const h = setup(state);
    h.fire(); expect(h.send).not.toHaveBeenCalled();
    state.signedIn = true; state.visible = false; h.fire(); expect(h.send).not.toHaveBeenCalled();
    state.visible = true; h.fire(); expect(h.send).toHaveBeenCalledOnce();
  });
  it('beats on becoming visible only when the last beat is older than one interval', () => {
    const h = setup({ signedIn: true, visible: true });
    h.at(10 * MIN); h.hb.shown(); expect(h.send).toHaveBeenCalledTimes(1);
    h.at(12 * MIN); h.hb.shown(); expect(h.send).toHaveBeenCalledTimes(1);
    h.at(15 * MIN); h.hb.shown(); expect(h.send).toHaveBeenCalledTimes(2);
  });
  it('a failed send is swallowed', async () => {
    const h = setup({ signedIn: true, visible: true }, vi.fn(async () => { throw new Error('offline'); }));
    expect(() => h.fire()).not.toThrow();
    await Promise.resolve();
  });
});
describe('2326 heartbeat tick', () => {
  it('runs the tick with each beat (the friends list reads its requests), never for a guest or a hidden page', () => {
    const state = { signedIn: true, visible: true }, tick = vi.fn();
    let fire: () => void = () => {};
    startHeartbeat({ send: vi.fn(async () => {}), tick, signedIn: () => state.signedIn, visible: () => state.visible, now: () => 0, every: 5 * MIN, setInterval: fn => { fire = fn; } });
    fire(); expect(tick).toHaveBeenCalledTimes(1);
    state.visible = false; fire(); state.visible = true; state.signedIn = false; fire();
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
describe('941 account service heartbeat', () => {
  const session = { accountId: 'a', isAdmin: false, csrfToken: 'csrf1', previousVisit: '2026-11-10T10:00:00.000Z' };
  const make = (responses: AccountReply[]) => {
    const mem = memoryAccount(() => responses.shift() ?? replyOf(204, null));
    return { requests: mem.requests, service: createAccountService({ requests: mem.for, changed: vi.fn() }) };
  };
  it('sends nothing without a session', async () => {
    const { service, requests } = make([]);
    await service.heartbeat(); expect(requests).toHaveLength(0);
  });
  it('posts with the session, and a failure or a 401 changes no status and keeps the session', async () => {
    const { service, requests } = make([replyOf(200, session), replyOf(204, null), replyOf(0), replyOf(401, {})]);
    await service.refresh();
    expect(service.view.session).toMatchObject(session);
    await service.heartbeat();
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/account/heartbeat', auth: { session: 'required', device: 'none' } });
    await service.heartbeat(); await service.heartbeat();
    expect(service.view).toMatchObject({ status: 'idle', session: { accountId: 'a' } });
  });
});

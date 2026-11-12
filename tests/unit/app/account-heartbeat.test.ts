import { describe, expect, it, vi } from 'vitest';
import { startHeartbeat } from '../../../src/app/account-heartbeat';
import { createAccountService } from '../../../src/app/account-service';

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
describe('941 account service heartbeat', () => {
  const session = { accountId: 'a', isAdmin: false, csrfToken: 'csrf1', previousVisit: '2026-11-10T10:00:00.000Z' };
  const make = (responses: Array<Response | Error>) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => { const r = responses.shift(); if (r instanceof Error) throw r; return r ?? new Response(null, { status: 204 }); });
    return { fetch, service: createAccountService({ origin: '/api', fetch, changed: vi.fn() }) };
  };
  it('sends nothing without a session', async () => {
    const { service, fetch } = make([]);
    await service.heartbeat(); expect(fetch).not.toHaveBeenCalled();
  });
  it('posts with the csrf token, and a failure or a 401 changes no status and keeps the session', async () => {
    const { service, fetch } = make([new Response(JSON.stringify(session)), new Response(null, { status: 204 }), new Error('offline'), new Response(null, { status: 401 })]);
    await service.refresh();
    expect(service.view.session).toMatchObject(session);
    await service.heartbeat();
    expect(fetch.mock.calls[1]).toMatchObject(['/api/account/heartbeat', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': 'csrf1' } }]);
    await service.heartbeat(); await service.heartbeat();
    expect(service.view).toMatchObject({ status: 'idle', session: { accountId: 'a' } });
  });
});

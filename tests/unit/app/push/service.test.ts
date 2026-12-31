import { describe, expect, it, vi } from 'vitest';
import { defaultPushSettings, ROUTES, type PushSettings } from '@wobble/shared/protocol';
import type { AccountReply, AccountRequests } from '../../../../src/app/account-request';
import type { PushDevice } from '../../../../src/app/push/device';
import { createPushService, PUSH_OFFERS_MAX } from '../../../../src/app/push/service';

const ok = (body: unknown, status = 200): AccountReply => ({ kind: 'ok', status, body });

function setup(over: { permission?: NotificationPermission; push?: boolean; on?: boolean; signedIn?: boolean; stored?: PushSettings; subscribed?: boolean; answer?: NotificationPermission } = {}) {
  let permission = over.permission ?? 'default', signedIn = over.signedIn ?? true;
  const sub = { endpoint: 'https://push.test/1', toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn(async () => true) } as unknown as PushSubscription;
  let current: PushSubscription | null = over.subscribed ? sub : null;
  const sent: { path: string; method: string; body: unknown }[] = [];
  const api: AccountRequests = {
    usable: () => true,
    send: async (route, opts) => {
      sent.push({ path: route.path, method: route.method, body: opts?.body });
      if (route === ROUTES.pushState) return ok(over.on === false ? { on: false } : { on: true, key: 'k', ...(over.stored ? { subscription: over.stored } : {}) });
      if (route === ROUTES.pushSave) return ok((opts?.body as { settings?: PushSettings }).settings ?? over.stored ?? defaultPushSettings());
      return ok(null, 204);
    },
  };
  const device: PushDevice = {
    facts: () => ({ ua: 'Chrome', maxTouchPoints: 0, standalone: false, push: over.push ?? true, permission }),
    ask: vi.fn(async () => { permission = over.answer ?? 'granted'; return permission; }),
    current: async () => current,
    subscribe: vi.fn(async () => { current = sub; return sub; }),
    timeZone: () => 'Europe/Berlin',
  };
  const store = new Map<string, string>(), openTab = vi.fn();
  const service = createPushService({
    api, device, signedIn: () => signedIn, lang: () => 'de', kv: { get: k => store.get(k) ?? null, set: (k, v) => { store.set(k, v); } },
    signIn: vi.fn(), openTab, later: vi.fn(),
  });
  const paths = (): string[] => sent.map(s => `${s.method} ${s.path}`);
  return { service, sent, paths, device, sub, openTab, store, signOut: () => { signedIn = false; } };
}
const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe('push service', () => {
  it('a start saves the existing subscription again, without the choices', async () => {
    const t = setup({ permission: 'granted', subscribed: true, stored: defaultPushSettings() });
    await t.service.sync();
    expect(t.paths()).toEqual(['GET /account/push', 'PUT /account/push/subscription']);
    expect(t.sent[1]!.body).toEqual({ endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a', lang: 'de', timeZone: 'Europe/Berlin' });
    expect(t.service.view().state).toBe('on');
    expect(t.device.ask).not.toHaveBeenCalled();
  });
  it('asks the system only after the switch, then stores the choices', async () => {
    const t = setup();
    await t.service.sync();
    expect(t.service.view().state).toBe('off');
    t.service.setOn(true);
    expect(t.device.ask).toHaveBeenCalledTimes(1);   // synchronously in the tap
    await settle();
    expect(t.service.view().state).toBe('on');
    expect((t.sent.at(-1)!.body as { settings: PushSettings }).settings.enabled).toBe(true);
  });
  it('the main switch off keeps the choices', async () => {
    const stored = { ...defaultPushSettings(), types: { ...defaultPushSettings().types, friend: false } };
    const t = setup({ permission: 'granted', subscribed: true, stored });
    await t.service.sync();
    t.service.setOn(false);
    await settle();
    expect((t.sent.at(-1)!.body as { settings: PushSettings }).settings).toEqual({ ...stored, enabled: false });
    expect(t.service.view().state).toBe('off');
  });
  it('states: guest, blocked, server off', async () => {
    expect(setup({ signedIn: false }).service.view().state).toBe('guest');
    expect(setup({ permission: 'denied' }).service.view().state).toBe('blocked');
    const off = setup({ on: false });
    await off.service.sync();
    expect(off.service.view().state).toBe('unavailable');
  });
  it('a refused system question leaves it off and blocked', async () => {
    const t = setup({ answer: 'denied' });
    await t.service.sync();
    t.service.setOn(true);
    await settle();
    expect(t.service.view().state).toBe('blocked');
    expect(t.device.subscribe).not.toHaveBeenCalled();
  });
  it('sends a test to this device and tells the room seat', async () => {
    const t = setup({ permission: 'granted', subscribed: true, stored: defaultPushSettings() });
    await t.service.sync();
    t.service.test();
    await settle();
    void t.service.hosting('seat-1');
    await settle();
    expect(t.paths().slice(-2)).toEqual(['POST /account/push/test', 'POST /account/push/hosting']);
    expect(t.service.view().note).toBe('tested');
  });
  it('sign-out ends the subscription of the browser; the server removes its rows itself', async () => {
    const t = setup({ permission: 'granted', subscribed: true, stored: defaultPushSettings() });
    await t.service.sync();
    const before = t.paths().length;
    await t.service.signOut();
    expect(t.paths()).toHaveLength(before);
    expect(t.sub.unsubscribe).toHaveBeenCalled();
  });
  it('a subscription the server does not have for this account is ended, not saved', async () => {
    const t = setup({ permission: 'granted', subscribed: true });
    await t.service.sync();
    expect(t.paths()).toEqual(['GET /account/push']);
    expect(t.sub.unsubscribe).toHaveBeenCalled();
    expect(t.service.view().state).toBe('off');
  });
  it('subscribes again with the stored choices when the server key changed', async () => {
    const stored = { ...defaultPushSettings(), quiet: false };
    const t = setup({ permission: 'granted', subscribed: true, stored });
    Object.assign(t.sub, { options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer } });
    await t.service.sync();
    expect(t.sub.unsubscribe).toHaveBeenCalled();
    expect(t.device.subscribe).toHaveBeenCalledWith('k');
    expect((t.sent.at(-1)!.body as { settings: PushSettings }).settings).toEqual(stored);
  });
  it('says that the browser ended the messages', async () => {
    const t = setup({ permission: 'granted', stored: defaultPushSettings() });
    await t.service.sync();
    expect(t.service.view()).toMatchObject({ state: 'off', note: 'dropped' });
  });
  it(`offers at most ${PUSH_OFFERS_MAX} times in total, and after a friend request once`, async () => {
    const t = setup();
    await t.service.sync();
    await t.service.offer('request');
    expect(t.service.offered()).toEqual({ reason: 'request', stage: 'ask' });
    t.service.answer(false);
    expect(t.service.offered()?.stage).toBe('later');
    t.service.withdraw('request');
    await t.service.offer('request');
    expect(t.service.offered()).toBeNull();
    await t.service.offer('waiting');
    expect(t.service.offered()?.reason).toBe('waiting');
    t.service.withdraw('waiting');
    await t.service.offer('waiting');
    expect(t.service.offered()).toBeNull();
    expect(t.device.ask).not.toHaveBeenCalled();
  });
  it('makes no offer to a guest or to a player who switched messages off', async () => {
    const guest = setup({ signedIn: false });
    await guest.service.offer('waiting');
    expect(guest.service.offered()).toBeNull();
    const off = setup({ permission: 'granted', subscribed: true, stored: { ...defaultPushSettings(), enabled: false } });
    await off.service.sync();
    await off.service.offer('waiting');
    expect(off.service.offered()).toBeNull();
  });
});

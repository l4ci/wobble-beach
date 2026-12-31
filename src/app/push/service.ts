import { defaultPushSettings, ROUTES, type PushSettings, type PushSubscriptionWrite } from '@wobble/shared/protocol';
import { KEYS } from '../../storage/keys';
import type { KeyValueStore } from '../../storage/kv-repository';
import type { AlertsState, AlertsUi, AlertsView, PushOfferView } from '../../ui/contracts/alerts';
import type { AccountRequests } from '../account-request';
import type { PushDevice } from './device';
import { isIos, platformKind } from './platform';

/** The offer of messages shows this often in total, on this device. */
export const PUSH_OFFERS_MAX = 2;
/** How long the answer of the offer stays on screen. */
export const PUSH_OFFER_ANSWER_MS = 4_000;

export interface PushServiceDeps {
  api: AccountRequests;
  signedIn(): boolean;
  device: PushDevice;
  lang(): string;
  kv: Pick<KeyValueStore, 'get' | 'set'>;
  /** The Account window, for a guest. */
  signIn(): void;
  /** The Alerts tab, where the home screen steps are. */
  openTab(): void;
  later(fn: () => void, ms: number): void;
}

export interface PushService extends AlertsUi {
  /** On each signed-in start, and when the player or the language changes: stores this device again. */
  sync(): Promise<void>;
  /** Ends the subscription of this browser; the server removes its rows itself at sign-out. */
  signOut(): Promise<void>;
  /** This player opened the room with the seat `seat`. True: the server was told and keeps the room for them. */
  hosting(seat: string): Promise<boolean>;
  offer(reason: PushOfferView['reason']): Promise<void>;
  offered(): PushOfferView | null;
  /** The server has keys: a friend whose game is closed may be reached. */
  serverSends(): boolean;
  answer(yes: boolean): void;
  /** The moment of the offer is over. */
  withdraw(reason: PushOfferView['reason']): void;
}

/** Whether the browser made the subscription for this server key; unknown counts as yes. */
function madeFor(sub: PushSubscription, key: string): boolean {
  const used = sub.options?.applicationServerKey;
  if (!used) return true;
  return btoa(String.fromCharCode(...new Uint8Array(used))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === key.replace(/=+$/, '');
}

/** Messages to a closed game (#3210): the client side of `/account/push` and the browser's subscription. */
export function createPushService(d: PushServiceDeps): PushService {
  const views = new Set<() => void>();
  const changed = (): void => { for (const fn of views) fn(); };
  /** Undefined: not read. Null: the server sends nothing, or did not answer. */
  let key: string | null | undefined;
  let settings: PushSettings = defaultPushSettings();
  let subscription: PushSubscription | null = null;
  let busy = false, note: AlertsView['note'] = null, epoch = 0, offer: PushOfferView | null = null;
  let running: Promise<void> | null = null;

  const state = (): AlertsState => {
    const kind = platformKind(d.device.facts());
    if (kind === 'in-app' || kind === 'unsupported' || kind === 'home-screen') return kind;
    if (!d.signedIn()) return 'guest';
    if (kind === 'blocked') return 'blocked';
    if (key === undefined) return 'loading';
    if (key === null) return 'unavailable';
    return subscription && settings.enabled ? 'on' : 'off';
  };

  /** Saves the subscription; without `next` the server keeps its stored choices. */
  async function write(sub: PushSubscription, next?: PushSettings): Promise<boolean> {
    const mine = epoch, keys = sub.toJSON().keys;
    const body: PushSubscriptionWrite = { endpoint: sub.endpoint, p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '', lang: d.lang(), timeZone: d.device.timeZone(), ...(next ? { settings: next } : {}) };
    const res = await d.api.send(ROUTES.pushSave, { body });
    if (mine !== epoch || res.kind !== 'ok' || !ROUTES.pushSave.res(res.body)) return false;
    subscription = sub; settings = res.body;
    return true;
  }

  /**
   * The browser's subscription counts only when the server has this device for this account (`stored`): a player who never
   * chose, or another account on this browser, gets no message.
   */
  async function adopt(mine: number, server: string, stored: PushSettings | undefined): Promise<void> {
    const facts = d.device.facts();
    if (!facts.push) return;
    let sub = await d.device.current().catch(() => undefined);
    if (mine !== epoch || sub === undefined || busy) return;   // `busy`: a switch is making one right now
    if (!stored) { await sub?.unsubscribe().catch(() => {}); return; }
    if (!sub) { if (stored.enabled && facts.permission !== 'denied') note = 'dropped'; return; }
    if (facts.permission !== 'granted') return;
    const renew = !madeFor(sub, server);
    if (renew) {
      await sub.unsubscribe().catch(() => {});
      sub = await d.device.subscribe(server).catch(() => null);
      if (mine !== epoch) return;
      if (!sub) { if (stored.enabled) note = 'dropped'; return; }
    }
    // A new subscription is unknown to the server, so the choices go with it. A failed save keeps what the server answered.
    if (!await write(sub, renew ? stored : undefined) && mine === epoch && !renew) subscription = sub;
  }

  async function read(): Promise<void> {
    const mine = ++epoch;
    if (!d.signedIn()) { key = undefined; subscription = null; settings = defaultPushSettings(); offer = null; changed(); return; }
    const res = await d.api.send(ROUTES.pushState);
    if (mine !== epoch) return;
    const body = res.kind === 'ok' && ROUTES.pushState.res(res.body) ? res.body : null;
    key = body?.on && body.key ? body.key : null;
    settings = body?.subscription ?? defaultPushSettings();
    subscription = null;
    if (key) await adopt(mine, key, body?.subscription);
    if (mine !== epoch) return;
    changed();
  }
  function sync(): Promise<void> {
    const run = read().catch(() => { key = null; changed(); });
    running = run;
    return run;
  }

  /** One change at a time, shown as busy; a failure keeps the earlier choices and says so. */
  async function change(run: () => Promise<boolean>): Promise<void> {
    if (busy) return;
    busy = true; note = null; changed();
    let ok = false;
    try { ok = await run(); } catch { ok = false; }
    busy = false;
    if (!ok) note = 'failed';
    changed();
  }

  /** The main switch. The system question comes first and without an await before it. */
  function setOn(on: boolean): Promise<void> {
    if (busy) return Promise.resolve();
    if (!on) return change(async () => !!subscription && write(subscription, { ...settings, enabled: false }));
    const server = key;
    if (!server) return Promise.resolve();
    const asked = d.device.facts().permission === 'granted' ? Promise.resolve<NotificationPermission>('granted') : d.device.ask();
    return change(async () => {
      if (await asked !== 'granted') return true;   // refused: the state shows it
      return write(subscription ?? await d.device.subscribe(server), { ...settings, enabled: true });
    });
  }

  const choose = (next: PushSettings): void => { void change(async () => !!subscription && write(subscription, next)); };

  const asked = (): { n: number; request: boolean } => {
    try {
      const v = JSON.parse(d.kv.get(KEYS.pushAsked) ?? 'null') as { n?: unknown; request?: unknown } | null;
      return { n: typeof v?.n === 'number' ? v.n : 0, request: v?.request === true };
    } catch { return { n: 0, request: false }; }
  };
  const show = (next: PushOfferView | null): void => { offer = next; changed(); };

  return {
    view: () => {
      const facts = d.device.facts(), now = state();
      return {
        state: now, guest: !d.signedIn(), settings, busy, note,
        tip: now === 'off' && !facts.standalone && facts.maxTouchPoints > 0,
        codeHint: facts.standalone && isIos(facts.ua, facts.maxTouchPoints),
      };
    },
    subscribe: fn => { views.add(fn); return () => { views.delete(fn); }; },
    load: () => { note = null; void sync(); },
    sync,
    setOn: on => { void setOn(on); },
    setType: (type, on) => choose({ ...settings, types: { ...settings.types, [type]: on } }),
    setQuiet: quiet => choose({ ...settings, quiet }),
    test: () => {
      void change(async () => {
        if (!subscription) return false;
        const res = await d.api.send(ROUTES.pushTest, { body: { endpoint: subscription.endpoint } });
        if (res.kind === 'ok') note = 'tested';
        return res.kind === 'ok';
      });
    },
    signIn: () => d.signIn(),
    async signOut() {
      const held = subscription;
      epoch++; subscription = null; key = undefined; offer = null; note = null;
      const sub = held ?? await d.device.current().catch(() => null);
      await sub?.unsubscribe().catch(() => {});
    },
    async hosting(seat) {
      try {
        await running;
        if (!subscription || !settings.enabled || !settings.types.ready) return false;
        return (await d.api.send(ROUTES.pushHosting, { body: { seat } })).kind === 'ok';
      } catch { return false; }
    },
    async offer(reason) {
      if (offer || !d.signedIn()) return;
      if (key === undefined) await (running ?? sync());
      const before = asked(), now = state();
      // A stored subscription with the main switch off is a "no" of this player.
      if (offer || !key || before.n >= PUSH_OFFERS_MAX || (reason === 'request' && before.request) || !(now === 'home-screen' || (now === 'off' && !subscription))) return;
      try { d.kv.set(KEYS.pushAsked, JSON.stringify({ n: before.n + 1, request: before.request || reason === 'request' })); } catch { return; }   // uncounted, it would come again and again
      show({ reason, stage: 'ask' });
    },
    offered: () => offer,
    serverSends: () => !!key,
    answer(yes) {
      const current = offer;
      if (current?.stage !== 'ask' || (yes && busy)) return;
      const end = (stage: PushOfferView['stage']): void => {
        const answered: PushOfferView = { reason: current.reason, stage };
        show(answered);
        d.later(() => { if (offer === answered) show(null); }, PUSH_OFFER_ANSWER_MS);
      };
      if (!yes) { end('later'); return; }
      if (state() === 'home-screen') { show(null); d.openTab(); return; }
      void setOn(true).then(() => {
        const now = state();
        if (now === 'on') end('done');
        else if (now === 'blocked' || d.device.facts().permission !== 'granted') end('refused');
        else show(null);
      });
    },
    withdraw(reason) { if (offer?.reason === reason) show(null); },
  };
}

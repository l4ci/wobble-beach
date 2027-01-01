import { decl } from './alerts.decl';
export { order } from './alerts.decl';
import type { LibraryCase } from '../types';
import { defaultPushSettings } from '@wobble/shared/protocol';
import { t } from '../../../src/i18n';
import type { AlertsUi, AlertsView, PushOfferView } from '../../../src/ui/contracts/alerts';
import { specimen } from '../scaffold';

const VIEW: AlertsView = { state: 'off', guest: false, settings: defaultPushSettings(), tip: false, codeHint: false, busy: false, note: null };
/** Each state of the tab as the service would report it. */
const VIEWS: Record<string, Partial<AlertsView>> = {
  folded: { state: 'on' },
  off: { tip: true }, on: { state: 'on' },
  reminders: { state: 'on', settings: { ...defaultPushSettings(), types: { ...defaultPushSettings().types, quests: true, season: true, news: true, playtest: true } } }, blocked: { state: 'blocked' },
  'home-screen': { state: 'home-screen' }, 'home-screen-guest': { state: 'home-screen', guest: true },
  'in-app': { state: 'in-app' }, unsupported: { state: 'unsupported' }, guest: { state: 'guest', guest: true, codeHint: true },
  unavailable: { state: 'unavailable' }, loading: { state: 'loading' }, tested: { state: 'on', note: 'tested' }, failed: { state: 'on', note: 'failed' }, dropped: { note: 'dropped' },
};
/** A part that shows only in that state. */
const PROBES: Record<string, string> = {
  folded: '#al-friends-head[aria-expanded=false]',
  off: '#al-tip:not([hidden])', on: '#c-al-invite button[aria-checked=true]:not(:disabled)',
  reminders: '#c-al-playtest button[aria-checked=true]:not(:disabled)', blocked: '#al-blocked:not([hidden])',
  'home-screen': '#al-steps:not([hidden]) .al-steps li', 'home-screen-guest': '#al-steps-signin:not([hidden])',
  'in-app': '#al-line:not([hidden])', unsupported: '#al-line:not([hidden])', guest: '#al-signin:not([hidden])', unavailable: '#al-line:not([hidden])',
  loading: '#c-al-main button:disabled', tested: '#al-note:not([hidden])', failed: '#al-note:not([hidden])', dropped: '#al-note:not([hidden])',
};

let change: (state: string) => void;
/** The states that show the switches open the three groups; every other state has them folded. */
const OPENED: ReadonlySet<string> = new Set(['on', 'reminders']);
const unfold = (open: boolean): void => {
  for (const head of document.querySelectorAll<HTMLButtonElement>('#settings-alerts .fold-head')) if (head.getAttribute('aria-expanded') !== String(open)) head.click();
};
const tabCase: LibraryCase = {
  ...decl('settings-alerts'), title: 'Settings · Alerts', group: 'Screens',
  description: 'The production Settings card with five tabs and the Alerts panel (#3210), one state per situation of the device; the switches change the fixture view.',
  sources: [
    { file: 'src/ui/screens/settings-alerts.ts', symbol: 'mountSettingsAlerts', selector: '#settings-alerts' },
    { file: 'src/ui/screens/settings.ts', symbol: 'mountSettings', selector: '#settings-tabs' },
  ],
  owners: ['m-settings'],
  capabilities: 'Fixture view; no permission, subscription or server.',
  expectations: Object.keys(VIEWS).map(state => ({ state, selector: `#m-settings #s-alerts:not([hidden]) ${PROBES[state]}`, act: () => { change(state); unfold(OPENED.has(state)); } })),
  async mount(fixture) {
    const [{ mountSettings }, { settingsFixture, settingsBindings }, alerts] = await Promise.all([
      import('../../../src/ui/screens/settings'), import('../fixtures'), import('../../../src/ui/screens/settings-alerts'),
    ]);
    const model = settingsFixture(fixture, 'default');
    let view: AlertsView = { ...VIEW, ...VIEWS.on };
    const listeners: (() => void)[] = [];
    const set = (next: Partial<AlertsView>): void => { view = { ...view, ...next }; for (const fn of listeners) fn(); };
    const ui: AlertsUi = {
      view: () => view, load: () => {}, subscribe: fn => { listeners.push(fn); return () => {}; },
      setOn: on => set({ state: on ? 'on' : 'off' }), setType: (type, on) => set({ settings: { ...view.settings, types: { ...view.settings.types, [type]: on } } }),
      setQuiet: quiet => set({ settings: { ...view.settings, quiet } }), test: () => set({ note: 'tested' }),
      signIn: () => fixture.emit({ name: 'alerts.signIn', value: true }),
    };
    const cloud = { ...(model.ctx.cloud ?? { admin: { view: { allowed: false } } }), alerts: ui };
    const settings = mountSettings(fixture.card, { ...model.ctx, cloud: cloud as typeof model.ctx.cloud }, undefined, settingsBindings, { ready: () => alerts, use: then => { then(alerts); } });
    model.ctx.router.register(settings.def, settings.el);
    model.rerender(settings.render);
    settings.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
    settings.openTab('alerts');
    change = state => set({ ...VIEW, ...VIEWS[state] });
  },
};

const OFFERS: Record<string, PushOfferView | null> = {
  waiting: { reason: 'waiting', stage: 'ask' }, request: { reason: 'request', stage: 'ask' },
  done: { reason: 'waiting', stage: 'done' }, later: { reason: 'waiting', stage: 'later' }, refused: { reason: 'waiting', stage: 'refused' }, 'invite-over': null, 'room-gone': null,
};
let offer: (state: string) => void;
const offerCase: LibraryCase = {
  ...decl('push-offer'), title: 'Offer of messages', group: 'Screens',
  description: 'The production offer card (#3210): in the waiting room, floating after a friend request, its answers, and the notices for an invite that is over and a room that is gone.',
  sources: [{ file: 'src/ui/components/push-offer.ts', symbol: 'mountPushOffer / sayInviteOver', selector: '#push-offer / #toast' }],
  owners: ['push-offer'],
  capabilities: 'Fixture answers; no permission or server.',
  expectations: [
    { state: 'waiting', selector: '#push-offer.po-card:not(.po-float) #po-yes', role: 'button', act: () => offer('waiting') },
    { state: 'request', selector: '#push-offer.po-float #po-yes', role: 'button', act: () => offer('request') },
    ...(['done', 'later', 'refused'] as const).map(state => ({ state, selector: `#push-offer #po-title[data-i18n="alerts.offer.${state}"]`, act: () => offer(state) })),
    { state: 'invite-over', selector: '#toast.show .toast-item', text: () => t('alerts.inviteOver'), act: () => offer('invite-over') },
    { state: 'room-gone', selector: '#toast.show .toast-item:last-child', text: () => t('alerts.roomGone'), act: () => offer('room-gone') },
  ],
  async mount(fixture) {
    const { mountPushOffer, sayInviteOver, sayRoomGone } = await import('../../../src/ui/components/push-offer');
    const root = specimen(fixture.card, 'mountPushOffer()');
    const room = document.createElement('div');
    root.append(room);
    const card = mountPushOffer({ waiting: room, floating: document.getElementById('menu')! }, yes => fixture.emit({ name: 'push.offer', value: yes }));
    offer = state => { card.render(OFFERS[state] ?? null); if (state === 'invite-over') sayInviteOver(); if (state === 'room-gone') sayRoomGone(); };
    offer('waiting');
  },
};

export const catalogCases: LibraryCase[] = [tabCase, offerCase];

import { decl } from './fullscreen.decl';
export { order } from './fullscreen.decl';
import { t } from '../../../src/i18n';
import type { LibraryCase } from '../types';

export const fullscreenCases: LibraryCase[] = [{
  ...decl('settings-fullscreen'), title: 'Settings · fullscreen', group: 'Screens', owners: ['m-settings'],
  description: 'Production Display tab with supported, active, unsupported and standalone fullscreen ports. Browser changes notify the same live subscription as Escape in the app.',
  sources: [{ file: 'src/ui/screens/settings.ts', symbol: 'mountSettings', selector: '#r-fullscreen' }],
   capabilities: 'Safe fixture fullscreen port; no browser request is made.',
  expectations: [
    { state: 'supported', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'supported' })); }, selector: '#r-fullscreen:not([hidden]) #c-fullscreen [aria-checked="false"]' },
    { state: 'active', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'active' })); }, selector: '#r-fullscreen:not([hidden]) #c-fullscreen [aria-checked="true"]' },
    { state: 'unsupported', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'unsupported' })); }, selector: '#fullscreen-home-hint:not([hidden])', text: () => t('screens.fullscreen.homeHint'), absent: '#r-fullscreen:not([hidden])' },
    ...['standalone-supported', 'standalone-unsupported'].flatMap(state => [
      { state, selector: '#fullscreen-home-hint[hidden]', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: state })); } },
      { state, selector: state === 'standalone-supported' ? '#r-fullscreen:not([hidden]) #c-fullscreen [aria-checked="false"]' : '#r-fullscreen[hidden]' },
    ]),
  ],
  async mount(fixture) {
    const [{ mountSettings }, { settingsFixture, settingsBindings }] = await Promise.all([import('../../../src/ui/screens/settings'), import('../fixtures')]);
    const state = new URLSearchParams(location.search).get('state') ?? 'supported';
    let active = state === 'active', supported = !state.includes('unsupported'), standalone = state.startsWith('standalone-'), refused = false;
    const listeners = new Set<() => void>();
    const fullscreen = {
      get supported() { return supported; }, get standalone() { return standalone; }, get active() { return active; }, offerDue: false, shown() {},
      async setActive(value: boolean) { if (refused) return false; active = value; listeners.forEach(fn => fn()); fixture.emit({ name: 'fullscreen.active', value }); return true; },
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
    document.addEventListener('fixture-fullscreen-refuse', () => { refused = true; });
    // This event models a browser fullscreenchange after Escape; the production screen must observe it.
    document.addEventListener('fixture-fullscreen-exit', () => { active = false; listeners.forEach(fn => fn()); });
    document.addEventListener('fixture-fullscreen-state', event => { const value = (event as CustomEvent<string>).detail; active = value === 'active'; supported = !value.includes('unsupported'); standalone = value.startsWith('standalone-'); listeners.forEach(fn => fn()); });
    const model = settingsFixture(fixture, 'default');
    const settings = mountSettings(fixture.card, { ...model.ctx, fullscreen }, undefined, settingsBindings);
    model.ctx.router.register(settings.def, settings.el);
    settings.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
    document.getElementById('settings-tab-display')!.click();
  },
}, {
  ...decl('fullscreen-offer'), presentation: 'atom', cellHeight: 480, title: 'Fullscreen · one-time offer', group: 'Feedback', owners: ['fullscreen-offer'],
  description: 'Beach-board modal offer with a large fullscreen icon (#1721) in both variants, safe No focus, direct user-gesture request, remembered dismissal, and an unconsumed offer deferred during a room-link flow.',
  sources: [{ file: 'src/ui/components/fullscreen-offer.ts', symbol: 'mountFullscreenOffer', selector: '#fullscreen-offer' }],
   capabilities: 'Safe fullscreen fixture records requests and offers. No real browser fullscreen.',
  expectations: [
    { state: 'welcome-held', selector: '#fullscreen-offer[open]', also: '#toast[hidden]', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-reset', { detail: 'welcome-held' })); } },
    { state: 'welcome-held', selector: '#toast[hidden]' },
    { state: 'shown', selector: '#fullscreen-offer[open] #fullscreen-decline', also: '#fullscreen-offer, #fullscreen-offer *', focused: true, text: () => t('screens.fullscreen.no') },
    { state: 'accepted', selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-fullscreen-reset')); document.getElementById('fullscreen-accept')!.click(); } },
    { state: 'accepted', selector: 'html[data-fullscreen-requests="1"]' },
    { state: 'declined', selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-fullscreen-reset')); document.getElementById('fullscreen-decline')!.click(); } },
    { state: 'declined', selector: 'html[data-fullscreen-requests="0"][data-fullscreen-shown="1"]' },
    { state: 'unsupported', selector: '#fullscreen-offer[open] #fullscreen-offer-body', text: () => t('screens.fullscreen.homeHint'), act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-reset', { detail: 'unsupported' })); } },
    { state: 'unsupported', selector: '#fullscreen-accept[hidden]' },
    { state: 'unsupported', selector: '#fullscreen-decline', text: () => t('screens.common.close'), focused: true },
    { state: 'unsupported', selector: 'html[data-fullscreen-shown="1"][data-fullscreen-requests="0"]' },
    ...['active', 'standalone-supported', 'standalone-unsupported', 'deferred-supported', 'deferred-unsupported'].flatMap(state => [
      { state, selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-reset', { detail: state })); } },
      { state, selector: 'html[data-fullscreen-shown="0"][data-fullscreen-requests="0"]' },
    ]),
  ],
  async mount(fixture) {
    const [{ mountFullscreenOffer }, { toast }] = await Promise.all([import('../../../src/ui/components/fullscreen-offer'), import('../../../src/ui/components/toast')]);
    const state = new URLSearchParams(location.search).get('state') ?? 'shown';
    let due = !state.startsWith('deferred-'), active = state === 'active', supported = !state.includes('unsupported'), standalone = state.startsWith('standalone-'), shown = 0, requests = 0, refused = false, inClick = false;
    let welcomeQueued = false;
    const welcome = (): void => {
      if (welcomeQueued) return;
      welcomeQueued = true; toast(t('screens.onboard.toast', { name: 'Beach guest' }));
    };
    const paint = (): void => { Object.assign(document.documentElement.dataset, { fullscreenShown: String(shown), fullscreenRequests: String(requests) }); };
    document.addEventListener('click', () => { inClick = true; }, true);
    document.addEventListener('click', () => { inClick = false; });
    const offer = mountFullscreenOffer(document.body, {
      get supported() { return supported; }, get standalone() { return standalone; }, get active() { return active; }, get offerDue() { return due; },
      shown() { due = false; shown++; paint(); fixture.emit({ name: 'fullscreen.shown' }); },
      async setActive(value) { requests++; active = !refused && value; paint(); document.documentElement.dataset.fullscreenRequestGesture = String(inClick); fixture.emit({ name: 'fullscreen.request', value }); return !refused; },
      subscribe() { return () => {}; },
    });
    document.addEventListener('fixture-fullscreen-reopen', offer.open);
    document.addEventListener('fixture-fullscreen-home', () => { due = true; offer.open(); });
    document.addEventListener('fixture-fullscreen-refuse', () => { refused = true; });
    // Reset only fixture state so each direct state URL and each verifier act starts independently.
    document.addEventListener('fixture-fullscreen-reset', event => {
      offer.close(); const state = (event as CustomEvent<string>).detail; due = !state?.startsWith('deferred-');
      active = state === 'active'; supported = !state?.includes('unsupported'); standalone = !!state?.startsWith('standalone-'); shown = 0; requests = 0; paint(); offer.open();
      if (state === 'welcome-held') welcome();
    });
    paint(); offer.open();
    if (state === 'welcome-held') welcome();
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = fullscreenCases;

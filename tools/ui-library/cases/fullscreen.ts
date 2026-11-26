import { t } from '../../../src/i18n';
import type { LibraryCase } from '../types';

export const fullscreenCases: LibraryCase[] = [{
  id: 'settings-fullscreen', title: 'Settings · fullscreen', group: 'Screens', owners: ['m-settings'],
  description: 'Production Display tab with supported, active and unavailable fullscreen ports. Browser changes notify the same live subscription as Escape in the app.',
  sources: [{ file: 'src/ui/screens/settings.ts', symbol: 'mountSettings', selector: '#r-fullscreen' }],
  states: ['supported', 'active', 'unsupported'], capabilities: 'Safe fixture fullscreen port; no browser request is made.',
  expectations: [
    { state: 'supported', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'supported' })); }, selector: '#r-fullscreen:not([hidden]) #c-fullscreen [aria-checked="false"]' },
    { state: 'active', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'active' })); }, selector: '#r-fullscreen:not([hidden]) #c-fullscreen [aria-checked="true"]' },
    { state: 'unsupported', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-state', { detail: 'unsupported' })); }, selector: '#r-fullscreen[hidden]', absent: '#r-fullscreen:not([hidden])' },
  ],
  async mount(fixture) {
    const [{ mountSettings }, { settingsFixture }] = await Promise.all([import('../../../src/ui/screens/settings'), import('../fixtures')]);
    const state = new URLSearchParams(location.search).get('state') ?? 'supported';
    let active = state === 'active', supported = state !== 'unsupported', refused = false;
    const listeners = new Set<() => void>();
    const fullscreen = {
      get supported() { return supported; }, get active() { return active; }, offerDue: false, shown() {},
      async setActive(value: boolean) { if (refused) return false; active = value; listeners.forEach(fn => fn()); fixture.emit({ name: 'fullscreen.active', value }); return true; },
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
    document.addEventListener('fixture-fullscreen-refuse', () => { refused = true; });
    // This event models a browser fullscreenchange after Escape; the production screen must observe it.
    document.addEventListener('fixture-fullscreen-exit', () => { active = false; listeners.forEach(fn => fn()); });
    document.addEventListener('fixture-fullscreen-state', event => { const value = (event as CustomEvent<string>).detail; active = value === 'active'; supported = value !== 'unsupported'; listeners.forEach(fn => fn()); });
    const model = settingsFixture(fixture, 'default');
    const settings = mountSettings(fixture.card, { ...model.ctx, fullscreen });
    model.ctx.router.register(settings.def, settings.el);
    settings.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
    document.getElementById('settings-tab-display')!.click();
  },
}, {
  id: 'fullscreen-offer', title: 'Fullscreen · one-time offer', group: 'Feedback', owners: ['fullscreen-offer'],
  description: 'Canonical modal offer, safe No focus, direct user-gesture request, and remembered dismissal.',
  sources: [{ file: 'src/ui/components/fullscreen-offer.ts', symbol: 'mountFullscreenOffer', selector: '#fullscreen-offer' }],
  states: ['shown', 'accepted', 'declined', 'unsupported', 'active'], capabilities: 'Safe fullscreen fixture records requests and offers. No real browser fullscreen.',
  expectations: [
    { state: 'shown', selector: '#fullscreen-offer[open] #fullscreen-decline', focused: true, text: () => t('screens.fullscreen.no') },
    { state: 'accepted', selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-fullscreen-reset')); document.getElementById('fullscreen-accept')!.click(); } },
    { state: 'accepted', selector: 'html[data-fullscreen-requests="1"]' },
    { state: 'declined', selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new Event('fixture-fullscreen-reset')); document.getElementById('fullscreen-decline')!.click(); } },
    { state: 'declined', selector: 'html[data-fullscreen-requests="0"][data-fullscreen-shown="1"]' },
    ...['unsupported', 'active'].flatMap(state => [
      { state, selector: '#fullscreen-offer:not([open])', act: () => { document.dispatchEvent(new CustomEvent('fixture-fullscreen-reset', { detail: state })); } },
      { state, selector: 'html[data-fullscreen-shown="0"][data-fullscreen-requests="0"]' },
    ]),
  ],
  async mount(fixture) {
    const { mountFullscreenOffer } = await import('../../../src/ui/components/fullscreen-offer');
    const state = new URLSearchParams(location.search).get('state');
    let due = true, active = state === 'active', supported = state !== 'unsupported', shown = 0, requests = 0, refused = false, inClick = false;
    const paint = (): void => { Object.assign(document.documentElement.dataset, { fullscreenShown: String(shown), fullscreenRequests: String(requests) }); };
    document.addEventListener('click', () => { inClick = true; }, true);
    document.addEventListener('click', () => { inClick = false; });
    const offer = mountFullscreenOffer(document.body, {
      get supported() { return supported; }, get active() { return active; }, get offerDue() { return due; },
      shown() { due = false; shown++; paint(); fixture.emit({ name: 'fullscreen.shown' }); },
      async setActive(value) { requests++; active = !refused && value; paint(); document.documentElement.dataset.fullscreenRequestGesture = String(inClick); fixture.emit({ name: 'fullscreen.request', value }); return !refused; },
      subscribe() { return () => {}; },
    });
    document.addEventListener('fixture-fullscreen-reopen', offer.open);
    document.addEventListener('fixture-fullscreen-refuse', () => { refused = true; });
    // Reset only fixture state so each direct state URL and each verifier act starts independently.
    document.addEventListener('fixture-fullscreen-reset', event => {
      offer.close(); due = true; const state = (event as CustomEvent<string>).detail;
      active = state === 'active'; supported = state !== 'unsupported'; shown = 0; requests = 0; paint(); offer.open();
    });
    paint(); offer.open();
  },
}];

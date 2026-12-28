import { WEEKEND_BONUS_FACTOR } from '@wobble/shared';
import { t } from '../../../src/i18n';
import { eventTimeLeft, timeLeftHtml } from '../../../src/ui/components/weekly-event-entry';
import { decl } from './weekend-bonus.decl';
export { order } from './weekend-bonus.decl';
import type { LibraryCase } from '../types';
import { screenModel, weeklyEventPorts } from '../screen-fixture';
import { serviceModel } from '../net-fixture';
import { mountHomeMenu } from '../case-setup';

const noticeCases: LibraryCase[] = ['home', 'play'].flatMap(screen => ['active', 'open', 'inactive', 'purist'].map(state => ({
  ...decl(`weekend-bonus-${screen}-${state}`), title: `Weekend Bonus · ${screen} · ${state}`, group: 'Screens',
  description: 'Canonical screen with the UTC weekend medal, whole on the home screen and small on the play screen; `open` shows its details popup. Purist hides the medal; the fixture clock can cross Monday midnight.',
  sources: [{ file: 'src/ui/components/weekend-bonus.ts', symbol: 'mountWeekendBonus' }, { file: 'src/ui/components/weekend-medal.ts', symbol: 'mountWeekendMedal' }, { file: `src/ui/screens/${screen === 'home' ? 'main-menu' : 'mode-select'}.ts`, symbol: screen === 'home' ? 'mountMainMenu' : 'mountModeSelect' }],
  owners: [screen === 'home' ? 'm-step1' : 'm-sub'],
  capabilities: 'Production screen, medal and popup, fixture UTC clock and safe actions.',
  expectations: [{ state, selector: state === 'active' || state === 'open' ? '.weekend-bonus .wk-burst' : screen === 'home' ? '#m-step1' : '#m-sub', ...(state === 'active' || state === 'open' ? {} : { absent: '.weekend-bonus' }) },
    ...(state === 'open' ? [{ state, selector: '.weekend-pop:not([hidden])', text: () => t('screens.weekend.title') },
      { state, selector: '.weekend-pop .wk-tiles svg + [data-weekend-xp]', text: () => t('screens.weekend.xp', { factor: WEEKEND_BONUS_FACTOR }) }, { state, selector: '.weekend-pop .time-left svg + [data-weekend-countdown]:not(:empty)' }] : [])],
  async mount(fixture) {
    const model = screen === 'play' ? await serviceModel(fixture, { account: 'signed-in', profile: true, purist: state === 'purist' }) : await screenModel(fixture, { profile: true, purist: state === 'purist' });
    let clock = Date.parse(state === 'inactive' ? '2026-11-30T00:00:00Z' : '2026-11-29T12:00:00Z');
    model.ctx.weeklyEvent = weeklyEventPorts(fixture, () => clock);
    const root = document.getElementById('menu')!;
    const handle = screen === 'home' ? mountHomeMenu(model.ctx, root) : (await import('../../../src/ui/screens/mode-select')).mountModeSelect(root, model.ctx);
    if (screen !== 'home') model.ctx.router.register(handle.def, handle.el);
    model.ctx.router.show(handle.def.id); handle.render();
    window.__weekendBonusFixture = { advance: ms => { clock += ms; } };
    if (state !== 'active' && state !== 'open') return;
    // The medal is a file of its own and arrives after the screen.
    await import('../../../src/ui/components/weekend-medal');
    await new Promise(resolve => { setTimeout(resolve); });
    if (state === 'open') document.querySelector<HTMLButtonElement>('.weekend-bonus')!.click();
  },
})));
/** The medal alone: `.home-quick` and `.mode-heading` are the two hosts that size it. */
const medal: LibraryCase = {
  ...decl('weekend-medal'), presentation: 'atom', cellHeight: 220, title: 'Weekend medal · home, play and reduced motion', group: 'Controls', owners: ['weekend-medal'],
  description: 'The medal of the weekend bonus (#2992): the factor, a star for XP and a gold coin on a violet sunburst. `home` has the ribbon, `play` is the small form under the heading. One calm shine runs over it every six seconds. `reduced-motion` is the same medal without the shine: a media query, so use the browser emulation to compare, as for foundation-motion. A click opens the details popup.',
  sources: [{ file: 'src/ui/components/weekend-medal.ts', symbol: 'mountWeekendMedal', selector: '.weekend-bonus' }, { file: 'src/styles/components/weekend-medal.css', symbol: '.weekend-bonus' }],
  capabilities: 'Production medal and popup over a fixed end time.',
  expectations: [
    ...['home', 'play', 'reduced-motion'].flatMap(state => [
      { state, selector: '.weekend-bonus[aria-haspopup="dialog"] .wk-x2', text: `×${WEEKEND_BONUS_FACTOR}` }, { state, selector: '.weekend-bonus .wk-pair svg + svg' }]),
    { state: 'home', selector: '.home-quick .wk-ribbon', text: () => t('screens.weekend.badge') },
    { state: 'play', selector: '.mode-heading .weekend-bonus' },
    { state: 'reduced-motion', selector: 'html[data-motion]' },
  ],
  async mount() {
    const { mountWeekendMedal } = await import('../../../src/ui/components/weekend-medal');
    document.documentElement.dataset.motion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'animated';
    const root = document.createElement('div'), host = document.createElement('div');
    root.id = 'weekend-medal'; root.style.cssText = 'position:relative;width:260px;height:180px';
    host.className = new URLSearchParams(location.search).get('state') === 'play' ? 'mode-heading' : 'home-quick';
    host.style.cssText = 'position:absolute;inset:auto auto 20px 0;top:auto;width:180px;height:20px';
    if (host.className === 'mode-heading') host.style.bottom = '90px';
    root.append(host); document.body.append(root);
    document.getElementById('menu')!.classList.add('hidden');   // its empty layer would take the taps
    const now = Date.parse('2026-11-29T12:00:00Z');
    mountWeekendMedal(host, root).render(WEEKEND_BONUS_FACTOR, now + 12 * 3600000, now);
  },
};
/** 2 days 5 hours, 7 hours 37 minutes, 37 minutes. */
const LENGTHS = { days: 2 * 86400000 + 5 * 3600000, hours: 7 * 3600000 + 37 * 60000, minutes: 37 * 60000 } as const;
const timeLeft: LibraryCase = {
  ...decl('time-left'), presentation: 'atom', title: 'Time left · days, hours and minutes', group: 'Foundations', owners: ['time-left'],
  description: 'The short time with its clock (#2989), as the weekly event strip on the home screen and the weekend popup show it. Two units from one hour on, one below; each language has its own unit letters.',
  sources: [{ file: 'src/ui/components/weekly-event-entry.ts', symbol: 'eventTimeLeft / timeLeftHtml', selector: '.time-left' }],
  capabilities: 'Production text function, markup and clock icon over three fixed lengths.',
  expectations: (['days', 'hours', 'minutes'] as const).map(state => ({ state, selector: '.time-left svg + [data-time]', text: () => eventTimeLeft(LENGTHS[state], 0) })),
  async mount() {
    const state = new URLSearchParams(location.search).get('state') as keyof typeof LENGTHS | null, root = document.createElement('div');
    root.id = 'time-left'; root.innerHTML = timeLeftHtml('data-time');
    root.querySelector('[data-time]')!.textContent = eventTimeLeft(LENGTHS[state ?? 'days'], 0);
    document.body.append(root);
  },
};
const summaries: LibraryCase[] = ['with', 'without', 'purist'].map(state => ({
  ...decl(`weekend-bonus-summary-${state}`), title: `Weekend Bonus · summary · ${state}`, group: 'Screens',
  description: 'Canonical result board and common award presenter. Totals already include the separately named weekend extra; Purist hides progression.',
  sources: [{ file: 'src/ui/components/award-presenter.ts', symbol: 'createAwardPresenter / cardHtml' }, { file: 'src/ui/screens/game-over.ts', symbol: 'mountGameOver' }],
  owners: ['gameover'], capabilities: 'Real game-over board with an already credited award.',
  expectations: [{ state, selector: '#gameover:not([hidden])', ...(state === 'with' ? {} : { absent: '.awline.weekend' }) }, ...(state === 'with' ? [{ state, selector: '.awline.weekend', text: () => t('screens.weekend.title') }] : [])],
  async mount(fixture) {
    const model = await screenModel(fixture, { profile: true, purist: state === 'purist' });
    Object.assign(model.ctx.session, { lastAwards: [{ name: 'Ada', xp: state === 'without' ? 100 : 200, gold: state === 'without' ? 20 : 40, xpBefore: 0, xpAfter: state === 'without' ? 100 : 200,
      ...(state !== 'without' ? { weekendExtraXp: 100, weekendExtraGold: 20 } : {}) }, null] });
    Object.assign(model.ctx.query, { phase: 'over' });
    document.getElementById('menu')!.hidden = true;
    (await import('../../../src/ui/screens/game-over')).mountGameOver(model.ctx).render();
  },
}));
export const catalogCases = [medal, timeLeft, ...noticeCases, ...summaries];
declare global { interface Window { __weekendBonusFixture?: { advance(ms: number): void } } }

import { t } from '../../../src/i18n';
import { decl } from './weekend-bonus.decl';
export { order } from './weekend-bonus.decl';
import type { LibraryCase } from '../types';
import { screenModel } from '../screen-fixture';
import { serviceModel } from '../net-fixture';
import { weeklyEventAt } from '@wobble/shared/protocol';

const noticeCases: LibraryCase[] = ['home', 'play'].flatMap(screen => ['active', 'open', 'inactive', 'purist'].map(state => ({
  ...decl(`weekend-bonus-${screen}-${state}`), title: `Weekend Bonus · ${screen} · ${state}`, group: 'Screens',
  description: 'Canonical screen with the UTC weekend badge (a tilted sticker button); `open` shows its details popup. Purist hides the badge; the fixture clock can cross Monday midnight.',
  sources: [{ file: 'src/ui/components/weekend-bonus.ts', symbol: 'mountWeekendBonus' }, { file: `src/ui/screens/${screen === 'home' ? 'main-menu' : 'mode-select'}.ts`, symbol: screen === 'home' ? 'mountMainMenu' : 'mountModeSelect' }],
  owners: [screen === 'home' ? 'm-step1' : 'm-sub'],
  capabilities: 'Production screen, badge and popup, fixture UTC clock and safe actions.',
  expectations: [{ state, selector: screen === 'home' ? '#m-step1' : '#m-sub', ...(state === 'active' || state === 'open' ? {} : { absent: '.weekend-bonus' }) },
    ...(state === 'open' ? [{ state, selector: '.weekend-pop:not([hidden])', text: () => t('screens.weekend.title') }] : [])],
  async mount(fixture) {
    const model = screen === 'play' ? await serviceModel(fixture, { account: 'signed-in', profile: true, purist: state === 'purist' }) : await screenModel(fixture, { profile: true, purist: state === 'purist' });
    let clock = Date.parse(state === 'inactive' ? '2026-11-30T00:00:00Z' : '2026-11-29T12:00:00Z');
    model.ctx.weeklyEvent = { now: () => clock, checkOnline: async () => weeklyEventAt(clock), startBot: () => {}, quick: () => {}, host: () => {} };
    const root = document.getElementById('menu')!;
    const handle = screen === 'home'
      ? (await import('../../../src/ui/screens/main-menu')).mountMainMenu(root, model.ctx)
      : (await import('../../../src/ui/screens/mode-select')).mountModeSelect(root, model.ctx);
    model.ctx.router.register(handle.def, handle.el); model.ctx.router.show(handle.def.id); handle.render();
    window.__weekendBonusFixture = { advance: ms => { clock += ms; } };
    if (state === 'open') document.querySelector<HTMLButtonElement>('.weekend-bonus')!.click();
  },
})));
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
export const catalogCases = [...noticeCases, ...summaries];
declare global { interface Window { __weekendBonusFixture?: { advance(ms: number): void } } }

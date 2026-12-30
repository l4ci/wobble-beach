import { t } from '../../../src/i18n';
import { decl } from './open-match.decl';
export { order } from './open-match.decl';
import type { LibraryCase } from '../types';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import type { OnlineReturnState, OpenMatchPorts, OpenMatchView } from '../../../src/ui/contracts/open-match';
import { bonusRunPorts, careerPorts, screenModel } from '../screen-fixture';
import { mountHomeMenu } from '../case-setup';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const view = (state: OpenMatchView['state']): OpenMatchView => ({ state, opponent: 'Mia', sets: [1, 0], score: [7, 5], expiresAt: NOW + (state === 'open' ? 5 * 3_600_000 + 20 * 60_000 : -60_000) });
/** Fixture ports: the notice reads a fixed match in progress; the actions change nothing. */
const ports = (state: OpenMatchView['state']): OpenMatchPorts => ({ view: () => view(state), now: () => NOW, continue() {}, giveUp() {} });

const cases: LibraryCase[] = (['open', 'expired'] as const).map(state => ({
  ...decl(`open-match-home-${state}`), title: `Match in progress · home · ${state}`, group: 'Screens',
  description: 'The notice for a started bot match on the home screen: opponent, score, the time limit to finish, Resume and Give up (after a confirmation). Past the limit it offers the result. The PLAY panel closes its tiles with the reason (mode-select-match-running).',
  sources: [{ file: 'src/ui/components/open-match-notice.ts', symbol: 'mountOpenMatchNotice' }, { file: 'src/ui/screens/main-menu.ts', symbol: 'mountMainMenu' }],
  owners: ['m-step1'],
  capabilities: 'Production screen and notice with fixed fixture ports; no store, ticket or sim.',
  expectations: state === 'open' ? [
    { state, selector: '[data-open-match]:not([hidden]) [data-om-title]', text: () => t('screens.menu.openMatchTitle') },
    { state, selector: '[data-om-time]', text: () => t('screens.menu.openMatchLimit', { time: t('screens.menu.openMatchHours', { hours: 5, minutes: 20 }) }) },
    { state, selector: '[data-om-continue]', text: () => t('menu.pause.resume') },
    { state, selector: '[data-om-giveup]:not([hidden])', text: () => t('menu.pause.giveUp') },
    { state, selector: '[data-om-sure][hidden]' },
    { state: 'confirm', selector: '[data-om-sure]:not([hidden]) [data-om-sure-text]', text: () => t('screens.menu.openMatchSure'), act: () => document.querySelector<HTMLButtonElement>('[data-om-giveup]')!.click() },
    { state: 'confirm', selector: '[data-om-yes]', text: () => t('menu.pause.giveUp') },
    { state: 'confirm', selector: '[data-om-cancel]', text: () => t('screens.common.cancel') },
  ] : [
    { state, selector: '[data-om-time]', text: () => t('screens.menu.openMatchExpired') },
    { state, selector: '[data-om-continue]', text: () => t('screens.menu.openMatchResult') },
    { state, selector: '[data-om-giveup][hidden]' },
  ],
  async mount(fixture) {
    const { ctx } = await screenModel(fixture, { profile: true });
    ctx.openMatch = ports(state);
    const handle = mountHomeMenu(ctx);
    ctx.router.show(handle.def.id); handle.render();
  },
}));
cases.push({
  ...cases[0]!, ...decl('open-match-home-run'), title: 'Bonus Run match in progress · home', description: 'The same notice for a match of a Bonus Run: its heading names the mode and the match.',
  expectations: [{ state: 'run', selector: '[data-open-match]:not([hidden]) [data-om-title]', text: () => t('screens.menu.openRunTitle', { n: 7 }) }],
  async mount(fixture) {
    const { ctx } = await screenModel(fixture, { profile: true });
    ctx.openMatch = { ...ports('open'), view: () => ({ ...view('open'), sets: [0, 0], score: [2, 3], run: 7 }) };
    const { def, render } = mountHomeMenu(ctx, document.getElementById('menu')!);
    ctx.router.show(def.id); render();
  },
});

for (const id of ['bonus-run-home', 'bonus-run-due'] as const) {
  const choose = id === 'bonus-run-home', now = { wins: 5, step: 6, choose };
  cases.push({
    ...decl(id), title: `Bonus Run goes on · ${choose ? 'a bonus to choose' : 'the next match'}`, group: 'Screens', sources: cases[0]!.sources, owners: ['m-step1'],
    description: 'The card of a Bonus Run between two matches (#2976): the wins so far, what comes next, Resume and End run (after a question). While a match of the run is open, the card shows that match instead.',
    capabilities: 'Production screen and notice with fixed fixture ports; no store or match.',
    expectations: [
      { state: choose ? 'choose' : 'due', selector: '[data-open-match]:not([hidden]) [data-om-title]', text: () => t('screens.menu.runTitle', { n: 5 }) },
      { state: choose ? 'choose' : 'due', selector: '[data-om-line]', text: () => t(choose ? 'screens.menu.runChoose' : 'screens.menu.runDue', { n: 6 }) },
      { state: 'confirm', selector: '[data-om-sure]:not([hidden]) [data-om-sure-text]', text: () => t('screens.menu.runSure'), act: () => document.querySelector<HTMLButtonElement>('[data-om-giveup]')!.click() },
      { state: 'confirm', selector: '[data-om-yes]', text: () => t('screens.menu.runStop') },
    ],
    async mount(fixture) {
      const { ctx } = await screenModel(fixture, { profile: true });
      ctx.career = careerPorts(fixture); ctx.bonusRun = bonusRunPorts(fixture, now);
      ctx.openMatch = { ...ports('open'), view: () => null, run: { view: () => now, go: () => fixture.emit({ name: 'run.open' }), stop: () => fixture.emit({ name: 'run.stop' }) } };
      const handle = mountHomeMenu(ctx);
      ctx.router.show(handle.def.id); handle.render();
    },
  });
}

/** An online match of a closed page, with the words of the game. */
const BASE = { opponent: 'Mia', sets: [1, 0], score: [7, 5] } as const;
const ONLINE: Record<'away' | 'joining' | 'over', OnlineReturnState> = {
  away: { ...BASE, state: 'away', seconds: 42, counts: true }, joining: { ...BASE, state: 'joining' },
  over: { ...BASE, state: 'over', end: 'unknown' },
};
let show: (next: OnlineReturnState) => void = () => { throw new Error('No online match card is mounted'); };
const ended = (end: 'lost' | 'won' | 'void') => () => { show({ ...BASE, state: 'over', end }); };
for (const state of ['away', 'joining', 'over'] as const) cases.push({
  ...decl(`open-match-online-${state}`), title: `Online match of a closed page · ${state}`, group: 'Screens',
  description: 'The same card for an online match whose page was closed or crashed: back into the match or give it up while the other player waits, the search for that player, and the notice when there is no way back: a loss after the time ran out, or what the server says about the match.',
  sources: [{ file: 'src/ui/components/open-match-notice.ts', symbol: 'mountOpenMatchNotice' }, { file: 'src/ui/components/online-return-texts.ts', symbol: 'onlineReturnTexts' }],
  owners: ['m-step1'],
  capabilities: 'Production home screen and card with fixed fixture ports; no store, link or match.',
  expectations: state === 'away' ? [
    { state, selector: '[data-open-match]:not([hidden]) [data-om-title]', text: () => t('screens.menu.openMatchTitle') },
    { state, selector: '[data-om-time]', text: () => t('screens.return.seconds', { seconds: 42 }) },
    { state, selector: '[data-om-continue].primary:enabled', text: () => t('screens.return.back') },
    { state, selector: '[data-om-giveup]:not([hidden])', text: () => t('menu.pause.giveUp') },
    { state: 'confirm', selector: '[data-om-sure]:not([hidden]) [data-om-sure-text]', text: () => t('screens.menu.openMatchSure'), act: () => document.querySelector<HTMLButtonElement>('[data-om-giveup]')!.click() },
  ] : state === 'joining' ? [
    { state, selector: '[data-om-time]', text: () => t('online.status.connecting') },
    { state, selector: '[data-om-continue]:disabled', text: () => t('screens.return.back') },
    { state, selector: '[data-om-giveup][hidden]' },
  ] : [
    { state, selector: '[data-om-title]', text: () => t('screens.return.over') },
    { state, selector: '[data-om-time]', text: () => t('screens.return.gone') },
    { state, selector: '[data-om-continue]', text: () => t('screens.common.close') },
    { state: 'lost', selector: '[data-om-time]', text: () => t('screens.return.lost'), act: ended('lost') },
    { state: 'won', selector: '[data-om-time]', text: () => t('screens.return.won'), act: ended('won') },
    { state: 'void', selector: '[data-om-time]', text: () => t('screens.return.noCount'), act: ended('void') },
  ],
  async mount(fixture) {
    let shown = ONLINE[state];
    const model = await screenModel(fixture, { profile: true });
    model.ctx.openMatch = { view: () => null, now: () => NOW, continue() {}, giveUp() {}, online: () => ({ view: () => ({ ...shown, texts: onlineReturnTexts(shown) }), go() {}, dismiss() {} }) };
    const handle = mountHomeMenu(model.ctx, document.getElementById('menu')!);
    show = next => { shown = next; handle.render(); };
    model.ctx.router.show(handle.def.id); handle.render();
  },
});
/** Canonical group export consumed by manifest discovery. */
export const catalogCases = cases;

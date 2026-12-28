import { t } from '../../../src/i18n';
import { decl } from './open-match.decl';
export { order } from './open-match.decl';
import type { LibraryCase } from '../types';
import { onlineReturnTexts } from '../../../src/ui/components/online-return-texts';
import type { OnlineReturnState, OpenMatchPorts, OpenMatchView } from '../../../src/ui/contracts/open-match';
import { careerPorts, screenModel, weeklyEventPorts } from '../screen-fixture';
import { serviceModel } from '../net-fixture';
import { mountHomeMenu } from '../case-setup';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const view = (state: OpenMatchView['state']): OpenMatchView => ({ state, opponent: 'Mia', sets: [1, 0], score: [7, 5], expiresAt: NOW + (state === 'open' ? 5 * 3_600_000 + 20 * 60_000 : -60_000) });
/** Fixture ports: the notice reads a fixed match in progress; the actions change nothing. */
const ports = (state: OpenMatchView['state']): OpenMatchPorts => ({ view: () => view(state), now: () => NOW, continue() {}, giveUp() {} });

const cases: LibraryCase[] = (['home', 'play'] as const).flatMap(screen => (['open', 'expired'] as const).map(state => ({
  ...decl(`open-match-${screen}-${state}`), title: `Match in progress · ${screen} · ${state}`, group: 'Screens',
  description: 'The notice for a started bot match on the home and the play screen: opponent, score, the time limit to finish, Resume and Give up (after a confirmation). Past the limit it offers the result. The play screen also shows the bot and career tiles closed with the reason.',
  sources: [{ file: 'src/ui/components/open-match-notice.ts', symbol: 'mountOpenMatchNotice' }, { file: `src/ui/screens/${screen === 'home' ? 'main-menu' : 'mode-select'}.ts`, symbol: screen === 'home' ? 'mountMainMenu' : 'mountModeSelect' }],
  owners: [screen === 'home' ? 'm-step1' : 'm-sub'],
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
    // The start tiles that a match in progress closes (the free bot match, the career and the weekly event bot start), each with the reason.
    ...(screen === 'play' ? [
      { state: 'locked', selector: '.modebtn[data-mode="bot"].locked[aria-disabled="true"]', attribute: ['title', () => t('screens.menu.openMatchBlocked')] as const },
      { state: 'locked', selector: '#mode-career.locked[aria-disabled="true"]', attribute: ['title', () => t('screens.menu.openMatchBlocked')] as const },
      { state: 'locked', selector: '#weekly-event-bot:disabled', attribute: ['title', () => t('screens.menu.openMatchBlocked')] as const },
      { state: 'locked', selector: '[data-open-match]:not([hidden]) [data-om-continue]', text: () => t('menu.pause.resume') },
    ] : []),
  ] : [
    { state, selector: '[data-om-time]', text: () => t('screens.menu.openMatchExpired') },
    { state, selector: '[data-om-continue]', text: () => t('screens.menu.openMatchResult') },
    { state, selector: '[data-om-giveup][hidden]' },
  ],
  async mount(fixture) {
    const model = screen === 'play' ? await serviceModel(fixture, { account: 'signed-in', profile: true }) : await screenModel(fixture, { profile: true });
    model.ctx.openMatch = ports(state);
    if (screen === 'play') {
      // The play screen as the app wires it: the career card and the weekly event, whose bot start the notice's reason closes.
      model.ctx.career = careerPorts(fixture);
      model.ctx.weeklyEvent = { ...weeklyEventPorts(fixture, () => NOW), botBlocked: () => t('screens.menu.openMatchBlocked') };
    }
    const root = document.getElementById('menu')!;
    const handle = screen === 'home' ? mountHomeMenu(model.ctx, root) : (await import('../../../src/ui/screens/mode-select')).mountModeSelect(root, model.ctx);
    if (screen !== 'home') model.ctx.router.register(handle.def, handle.el);
    model.ctx.router.show(handle.def.id); handle.render();
  },
})));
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

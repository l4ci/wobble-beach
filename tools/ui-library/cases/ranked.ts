import type { LeaderboardMe, LeaderboardReply, RankedMode } from '@wobble/shared/protocol';
import { t, type TextKey } from '../../../src/i18n';
import type { LeaderboardView } from '../../../src/ui/contracts/leaderboard';
import { rankedRuleLines } from '../../../src/ui/screens/ranked-choice';
import { cardRoot, screenSrc as src } from '../case-setup';
import { serviceModel } from '../net-fixture';
import type { FixtureContext, LibraryCase, StateExpectation } from '../types';
import { decl } from './ranked.decl';
export { order } from './ranked.decl';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const NOTE = 'View fixture: the leaderboard reply comes from a controlled port, and no search starts.';
const place = (rank: number, rating: number): LeaderboardMe => ({ state: 'listed', row: { rank, name: 'Robin', country: 'DE', rating, games: 14, provisional: false, you: true } });
const NONE: LeaderboardMe = { state: 'unrated' };
/** `turbo: null` is a server without Turbo: its reply names no modes. */
const reply = (classic: LeaderboardMe, turbo: LeaderboardMe | null): LeaderboardReply => ({
  top: [], me: classic, asOf: Date.parse('2026-11-22T10:00:00Z'), activeDays: 30, regional: [], ...(turbo && { mode: 'classic', modes: { classic, turbo } }),
});

let fixtureState: { last: RankedMode | null; view: { status: 'ready'; reply: LeaderboardReply }; render(): void } | null = null;
const set = (last: RankedMode | null, next: LeaderboardReply) => (): void => {
  if (!fixtureState) throw new Error('No ranked fixture is mounted');
  fixtureState.last = last; fixtureState.view.reply = next; fixtureState.render();
};
async function model(fixture: FixtureContext, first: LeaderboardReply) {
  const view = { status: 'ready' as const, reply: first } satisfies LeaderboardView;
  const svc = await serviceModel(fixture, { account: 'signed-in', profile: true, board: {}, leaderboard: view });
  const state = { last: null as RankedMode | null, view, render: (): void => {} };
  svc.ctx.cloud!.leaderboard.lastMode = () => state.last;
  svc.ctx.actions.openRankedChoice = () => fixture.emit({ name: 'ranked.choice' });
  (svc.ctx as { screens: unknown }).screens = { onlineStatus: { open: (from: string) => fixture.emit({ name: 'onlineStatus.open', value: from }) } };
  document.getElementById('menubtn')!.classList.add('hidden');   // as in the game: no match to return to
  fixtureState = state;
  return { svc, state };
}

const tileCase: LibraryCase = {
  ...decl('mode-select-ranked'), title: 'Mode select · Ranked tile', group: 'Screens', owners: ['m-sub'],
  description: `The Ranked tile looks the same with and without Ranked Turbo (#2926). While the server has one ranked mode, a tap starts the search (emits online.ranked); with two it opens the choice (emits ranked.choice). ${NOTE}`,
  sources: [src('mode-select.ts', 'mountModeSelect', '#oc-ranked')], obligations: ['What each tap emits is checked by tests/unit/ui/ranked-choice.test.ts.'], capabilities: 'Real mode-select factory; controlled leaderboard port.',
  expectations: [
    { state: 'switch-off', selector: '#oc-ranked:not(:disabled) .mode-name', text: key('menu.online.ranked'), act: set(null, reply(place(3, 1540), null)) },
    { state: 'two-modes', selector: '#oc-ranked:not(:disabled) .mode-name', text: key('menu.online.ranked'), act: set('turbo', reply(place(3, 1540), place(5, 1031))) },
  ],
  mount: async fixture => {
    const [{ mountModeSelect }, { svc, state }] = await Promise.all([import('../../../src/ui/screens/mode-select'), model(fixture, reply(place(3, 1540), null))]);
    const modes = mountModeSelect(document.getElementById('menu')!, svc.ctx);
    state.render = () => modes.render();
    svc.ctx.router.register(modes.def, modes.el); svc.ctx.router.show('m-sub'); modes.render();
  },
};

const tile = (mode: RankedMode, inside: string): string => `#m-ranked.cv #rk-${mode} ${inside}`;
const marked = (state: string, mode: RankedMode, act: () => void): StateExpectation[] => [
  { state, selector: tile(mode, '.rk-last:not([hidden])'), text: key('screens.ranked.last'), absent: tile(mode === 'turbo' ? 'classic' : 'turbo', '.rk-last:not([hidden])'), act },
];
const choiceCase: LibraryCase = {
  ...decl('ranked-choice'), title: 'Ranked · Classic or Turbo', group: 'Screens', owners: ['m-ranked'],
  description: `The board behind the Ranked tile while the server has two ranked modes (#2926): each tile names its rules and the player's place, and one tap starts the search (emits online.ranked, onlineStatus.open). The mode played last carries a mark and starts nothing. ${NOTE}`,
  sources: [src('ranked-choice.ts', 'mountRankedChoice', '#m-ranked')], obligations: ['Back, Escape and the pad are covered by tests/visual/ranked-choice.spec.ts.'], capabilities: 'Real choice factory; controlled leaderboard port.',
  expectations: [
    { state: 'no-last', selector: tile('classic', '.mode-name'), text: key('menu.online.rankedClassic'), absent: '#m-ranked .rk-last:not([hidden])', act: set(null, reply(place(3, 1540), place(5, 1031))) },
    { state: 'no-last', selector: tile('turbo', '.mode-name'), text: key('menu.online.rankedTurbo') },
    { state: 'no-last', selector: tile('turbo', '.rk-rule'), text: () => rankedRuleLines('turbo').join('') },
    { state: 'no-last', selector: tile('classic', '.rk-rank:not([hidden])'), text: key('screens.profile.rank', { rank: 3 }) },
    { state: 'no-last', selector: tile('turbo', '.rk-rank:not([hidden])'), text: key('screens.profile.rank', { rank: 5 }) },
    ...marked('last-classic', 'classic', set('classic', reply(place(3, 1540), place(5, 1031)))),
    ...marked('last-turbo', 'turbo', set('turbo', reply(place(3, 1540), place(5, 1031)))),
    { state: 'no-place', selector: tile('classic', '.rk-rule'), text: () => rankedRuleLines('classic').join(''), absent: '#m-ranked .rk-rank:not([hidden])', act: set(null, reply(NONE, NONE)) },
  ],
  mount: async fixture => {
    const [{ mountRankedChoice }, { svc, state }] = await Promise.all([import('../../../src/ui/screens/ranked-choice'), model(fixture, reply(place(3, 1540), place(5, 1031)))]);
    const handle = mountRankedChoice(cardRoot(), svc.ctx);
    state.render = () => handle.render();
    svc.ctx.router.register(handle.def, handle.el); handle.open();
  },
};
export const catalogCases: LibraryCase[] = [tileCase, choiceCase];

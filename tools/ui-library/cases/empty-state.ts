import { decl } from './empty-state.decl';
export { order } from './empty-state.decl';
import '../../../src/styles/components/empty-state.css';
import { t, type TextKey } from '../../../src/i18n';
import type { EmptyScene } from '../../../src/ui/components/empty-state';
import type { LibraryCase } from '../types';

/** Every prop with the texts and the next step of one of its screens. */
const CASES: Readonly<Record<EmptyScene, readonly [TextKey, TextKey, TextKey?]>> = {
  chest: ['empty.friendsSignin.title', 'screens.friends.signin', 'screens.friends.signinAction'],
  mailbox: ['empty.requests.title', 'screens.friends.requestsEmpty', 'empty.friends.find'],
  bottle: ['empty.invited.title', 'referral.empty'],
  podium: ['empty.board.title', 'screens.leaderboard.empty'],
  search: ['empty.filter.title', 'screens.ach.filterEmpty', 'empty.filter.showAll'],
  camera: ['screens.replays.emptyTitle', 'screens.replays.emptyText', 'screens.stats.play'],
  cup: ['cup.none', 'cup.noneText'],
  castle: ['screens.stats.emptyTitle', 'screens.stats.emptyText', 'screens.stats.play'],
};
const title = (scene: EmptyScene) => () => t(CASES[scene][0]);

const emptyStateCases: LibraryCase[] = [{
  ...decl('empty-state'), presentation: 'atom', cellHeight: 360, title: 'Empty state · scene, title, next step', group: 'Feedback', owners: ['empty-state'],
  description: 'The one look of an empty list and of "sign in to see this" (#3253): the beach with the own wobble and a prop for the case, a comic title, one sentence and the next step as the main button. Where the step stands beside the list already (a footer, the invite row), there is no button.',
  sources: [{ file: 'src/ui/components/empty-state.ts', symbol: 'emptyState / paintEmptyStates', selector: '.empty-state' }],
  capabilities: 'Production emptyState() and paintEmptyStates() with the default look; the buttons do nothing.',
  expectations: [
    ...(Object.keys(CASES) as EmptyScene[]).flatMap(scene => [
      { state: scene, selector: '.empty-state .empty-title', text: title(scene) },
      { state: scene, selector: `.empty-scene .beach-back[data-motif="${scene}"][data-ready]` },
      { state: scene, selector: '.empty-scene .beach-figure > canvas[data-ready]' },
    ]),
    { state: 'no-action', selector: '.empty-state', absent: '.empty-action' },
  ],
  async mount() {
    const { emptyState, paintEmptyStates } = await import('../../../src/ui/components/empty-state');
    const state = new URLSearchParams(location.search).get('state') ?? 'chest';
    const scene = (state in CASES ? state : 'cup') as EmptyScene, [head, text, action] = CASES[scene];
    const host = document.createElement('div');
    host.style.width = '340px';
    host.innerHTML = emptyState({ scene, title: t(head), text: t(text, { n: 5 }), textClass: 'empty-text',
      action: action && state !== 'no-action' ? `<button type="button" class="btn primary">${t(action)}</button>` : undefined });
    document.body.append(host);
    paintEmptyStates(host, null, true);
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = emptyStateCases;

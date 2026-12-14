import { decl } from './friends.decl';
export { order } from './friends.decl';
import type { FixtureContext, LibraryCase } from '../types';
import { FRIEND_REQUESTS_IN_LIST_MAX, type FriendPlayer, type FriendsReply } from '@wobble/shared/protocol';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import { screenModel } from '../screen-fixture';
import { specimen } from '../scaffold';
import { click } from '../acts';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Public ids in the form of `isPublicId`; the looks are real catalogue parts, drawn by the game's wobble renderer. */
const player = (name: string, publicId: string, country: string, level: number, look: FriendPlayer['look']): FriendPlayer => ({ publicId, name, country, level, look });
const ADA = player('Ada', 'AdaPublicId00000000002', 'DE', 12, { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
const MALIK = player('Malik', 'MalikPublicId000000001', 'TR', 31, { skin: 'round', parts: [], color: 'Orange', ball: 'ball:swirl' });
const JUNO = player('Juno', 'JunoPublicId0000000003', 'XX', 4, null);
const BO = player('Bo', 'BoPublicId000000000004', 'AT', 7, { skin: 'round', parts: [], color: 'Blau', ball: 'ball:swirl' });
const KENJI = player('Kenji Watanabe-Lindqvist', 'KenjiPublicId000000005', 'JP', 19, { skin: 'spiky', parts: [], color: 'Grün', ball: 'ball:swirl' });
const LEA = player('Lea', 'LeaPublicId00000000006', 'FR', 9, { skin: 'round', parts: ['antlers'], color: 'Rot', ball: 'ball:swirl' });
const FULL: FriendsReply = {
  friends: [ADA, MALIK, JUNO],
  incoming: [{ player: BO, at: Date.parse('2026-12-12T10:00:00Z') }, { player: KENJI, at: Date.parse('2026-12-11T10:00:00Z') }],
  // A sent request with a drawn look and one without (#2493: the wobble stays inside the round frame in both lists).
  outgoing: [{ player: JUNO, at: Date.parse('2026-12-10T10:00:00Z') }, { player: LEA, at: Date.parse('2026-12-09T10:00:00Z') }],
  allowRequests: true,
};
const EMPTY: FriendsReply = { friends: [], incoming: [], outgoing: [], allowRequests: true };
/** The received list at its most: older requests wait on the server (no outgoing, so the line ends the list). */
const MANY: FriendsReply = { ...EMPTY, incoming: Array.from({ length: FRIEND_REQUESTS_IN_LIST_MAX }, (_, i) => ({
  player: player(`Player ${i + 1}`, `Many${String(i).padStart(18, '0')}`, 'DE', 1 + (i % 40), null), at: Date.parse('2026-12-01T10:00:00Z') - i * 60_000,
})) };

/** The mounted friends screen: the view its fixture port returns and the screen's render. */
let live: { view: Mutable<FriendsView>; render(): void } | null = null;
const set = (status: FriendsView['status'], reply: FriendsReply | null, tab: 'friends' | 'requests' = 'friends') => async (): Promise<void> => {
  if (!live) throw new Error('No friends case is mounted');
  Object.assign(live.view, { status, reply }); live.render();
  click(`#fr-tab-${tab}`);
};

async function mountFriendsCase(fixture: FixtureContext): Promise<void> {
  const view: Mutable<FriendsView> = { status: 'ready', reply: FULL, pending: [] };
  const [{ mountFriends }, model] = await Promise.all([
    import('../../../src/ui/screens/friends'),
    screenModel(fixture, { profile: true, account: 'signed-in', friends: view }),
  ]);
  const handle = mountFriends(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'friends.back' }) } });
  model.ctx.router.register(handle.def, handle.el);
  handle.open();
  live = { view, render: () => handle.render() };
}

const friendsCase: LibraryCase = {
  ...decl('friends'), title: 'Friends · list and requests', group: 'Screens', owners: ['m-friends'],
  description: 'The friends list (#2326), opened by the home Friends tile of a signed-in player. Tabs Friends and Requests (the Requests tab names the number of received requests). A friend row is one line, layout A: the small wobble of the player, flag, name and level, and one action; a tap on the row opens the profile. Friends have Remove (asks first: Really remove / Cancel); received requests Accept and Decline, sent ones Withdraw. Each tab has its empty line; loading and the offline line with Retry. Production screen + fixture friends port: actions are emitted as `friends.*` events; nothing leaves the frame.',
  sources: [
    { file: 'src/ui/screens/friends.ts', symbol: 'mountFriends / friendsBody / friendRow / friendsTabs', selector: '#m-friends' },
    { file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row.fr-row' },
    { file: 'src/ui/contracts/friends.ts', symbol: 'FriendsView' }, { file: 'packages/shared/src/protocol/friends.ts', symbol: 'FriendsReply' },
  ],
  obligations: ['The reads, the actions, the refusal mapping and the stale-reply guard are covered by tests/unit/app/friends.test.ts; the HTML per state by tests/unit/ui/friends-screen.test.ts; the /friends route and the guest redirect by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real friends screen factory, tab row, shared player rows, the game\'s wobble renderer, flags and close X; the friends port is the fixture one.',
  expectations: [
    { state: 'friends-list', selector: '#cardwrap > .ptitle #m-title', text: key('screens.title.friends') },
    { state: 'friends-list', selector: '#fr-tabs[role=tablist] #fr-tab-friends[aria-selected="true"]', text: key('screens.friends.tabFriends') },
    { state: 'friends-list', selector: '#fr-tab-requests', text: key('screens.friends.requestsCount', { n: 2 }) },
    { state: 'friends-list', selector: `#fr-body .lb-row.fr-row a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-avatar canvas.fr-look[data-ready]' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-level', text: key('screens.profile.level', { level: 12 }) },
    { state: 'friends-list', selector: `#fr-body button[data-act="remove"][data-id="${ADA.publicId}"]`, role: 'button', text: key('screens.friends.remove') },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:nth-child(3) .fr-avatar:empty', absent: '#fr-retry' },
    { state: 'remove-confirm', selector: `#fr-body button.danger[data-act="remove-go"][data-id="${ADA.publicId}"]`, text: key('screens.friends.removeGo'), act: async () => { await set('ready', FULL)(); click(`#fr-body button[data-act="remove"][data-id="${ADA.publicId}"]`); } },
    { state: 'remove-confirm', selector: `#fr-body button[data-act="remove-cancel"][data-id="${ADA.publicId}"]`, text: key('screens.common.cancel') },
    { state: 'requests', selector: '#fr-tab-requests[aria-selected="true"]', act: set('ready', FULL, 'requests') },
    { state: 'requests', selector: '#fr-body .fr-head:first-of-type', text: key('screens.friends.incoming') },
    { state: 'requests', selector: `#fr-body button.primary[data-act="accept"][data-id="${BO.publicId}"]`, text: key('screens.friends.accept') },
    { state: 'requests', selector: `#fr-body button[data-act="decline"][data-id="${BO.publicId}"]`, text: key('screens.friends.decline') },
    { state: 'requests', selector: `#fr-body button[data-act="withdraw"][data-id="${JUNO.publicId}"]`, text: key('screens.friends.withdraw') },
    { state: 'requests-empty', selector: '#fr-body .fr-status', text: key('screens.friends.requestsEmpty'), absent: '#fr-body .lb-row', act: set('ready', EMPTY, 'requests') },
    { state: 'requests-full', selector: '#fr-body .fr-list + .fr-more', text: key('screens.friends.moreRequests'), act: set('ready', MANY, 'requests') },
    { state: 'friends-empty', selector: '#fr-body .fr-status', text: key('screens.friends.empty'), absent: '#fr-body .lb-row', act: set('ready', EMPTY) },
    { state: 'loading', selector: '#fr-body[aria-busy="true"] .fr-status[role="status"]', text: key('screens.friends.loading'), act: set('loading', null) },
    { state: 'offline', selector: '#fr-body .fr-status', text: key('screens.friends.error'), act: set('error', null) },
    { state: 'offline', selector: '#fr-body button#fr-retry', role: 'button', text: key('screens.friends.retry') },
    // Not reachable from the game (the route and the tile need a session); the body still has a line for it.
    { state: 'signed-out', selector: '#fr-body .fr-status', text: key('screens.friends.signin'), absent: '#fr-body .lb-row', act: set('off', null) },
  ],
  mount: mountFriendsCase,
};

const rowCase: LibraryCase = {
  ...decl('player-row'), title: 'Player row · leaderboard and friend', group: 'Controls', presentation: 'atom', owners: ['m-leaderboard', 'm-friends'], cellHeight: 90,
  description: 'Real playerRow() (#2326), the one row of the leaderboard and the friends list: lead, flag, name linked to the public profile, tail. The leaderboard puts rank and rating around it (the own row highlighted); the friends list the small wobble, the level and one action. A friend without a published look keeps the empty avatar slot.',
  sources: [{ file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row' }, { file: 'src/ui/screens/leaderboard.ts', symbol: 'leaderboardRow' }, { file: 'src/ui/screens/friends.ts', symbol: 'friendRow' }],
  capabilities: 'Production markup and CSS of both lists; the wobble is drawn by the game renderer.',
  expectations: [
    { state: 'leaderboard', selector: '[data-state="leaderboard"] .lb-row:not(.you) .lb-rank', text: '2', also: '[data-state="leaderboard"] .lb-row .lb-rating' },
    { state: 'leaderboard-you', selector: '[data-state="leaderboard-you"] .lb-row.you[aria-current="true"] .lb-name', text: 'Ada' },
    { state: 'friend', selector: `[data-state="friend"] .lb-row.fr-row a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada', also: '[data-state="friend"] .lb-row' },
    { state: 'friend', selector: '[data-state="friend"] .fr-avatar canvas.fr-look[data-ready]' },
    { state: 'friend-no-look', selector: '[data-state="friend-no-look"] .lb-row.fr-row .fr-avatar:empty', also: '[data-state="friend-no-look"] .lb-row' },
  ],
  async mount({ card, emit }) {
    const [{ leaderboardRow }, { friendRow }, { drawProfileWobble }] = await Promise.all([
      import('../../../src/ui/screens/leaderboard'), import('../../../src/ui/screens/friends'), import('../../../src/render/skins/item-image'),
    ]);
    const root = specimen(card, 'playerRow()');
    const add = (state: string, html: string): void => {
      const list = document.createElement('ol'); list.className = 'lb-list'; list.dataset.state = state; list.style.width = '340px';
      list.innerHTML = html; root.append(list);
    };
    const action = `<button class="btn fr-btn" type="button">${t('screens.friends.remove')}</button>`;
    add('leaderboard', leaderboardRow({ rank: 2, name: 'Malik', country: 'TR', rating: 1712, games: 40, provisional: false, you: false, publicId: MALIK.publicId }));
    add('leaderboard-you', leaderboardRow({ rank: 3, name: 'Ada', country: 'DE', rating: 1688, games: 4, provisional: true, you: true, publicId: ADA.publicId }));
    add('friend', friendRow(ADA, action));
    add('friend-no-look', friendRow(JUNO, action));
    root.querySelectorAll('button').forEach(b => b.addEventListener('click', () => emit({ name: 'player-row.action' })));
    const canvas = root.querySelector<HTMLCanvasElement>('[data-state="friend"] canvas.fr-look');
    if (canvas && ADA.look) await drawProfileWobble(canvas, ADA.look).then(() => { canvas.dataset.ready = ''; });
  },
};

export const catalogCases = [friendsCase, rowCase];

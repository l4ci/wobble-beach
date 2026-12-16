import { decl } from './friends.decl';
export { order } from './friends.decl';
import type { FixtureContext, LibraryCase, Mutable } from '../types';
import { cardRoot } from '../case-setup';
import { FRIEND_REQUESTS_IN_LIST_MAX, type FriendPlayer, type FriendRow, type FriendsReply } from '@wobble/shared/protocol';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import type { FriendsPorts } from '../../../src/ui/screens/friends';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { screenModel } from '../screen-fixture';
import { specimen } from '../scaffold';
import { click } from '../acts';
import { t, type TextKey } from '../../../src/i18n';

const key = (path: TextKey, params?: Record<string, string | number>) => () => t(path, params);

/** Public ids in the form of `isPublicId`; the looks are real catalogue parts, drawn by the game's wobble renderer. */
const player = (name: string, publicId: string, country: string, level: number, look: FriendPlayer['look']): FriendPlayer => ({ publicId, name, country, level, look });
const ADA = player('Ada', 'AdaPublicId00000000002', 'DE', 12, { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
const MALIK = player('Malik', 'MalikPublicId000000001', 'TR', 31, { skin: 'round', parts: [], color: 'Orange', ball: 'ball:swirl' });
const JUNO = player('Juno', 'JunoPublicId0000000003', 'XX', 4, null);
const BO = player('Bo', 'BoPublicId000000000004', 'AT', 7, { skin: 'round', parts: [], color: 'Blau', ball: 'ball:swirl' });
const KENJI = player('Kenji Watanabe-Lindqvist', 'KenjiPublicId000000005', 'JP', 19, { skin: 'spiky', parts: [], color: 'Grün', ball: 'ball:swirl' });
const LEA = player('Lea', 'LeaPublicId00000000006', 'FR', 9, { skin: 'round', parts: ['antlers'], color: 'Rot', ball: 'ball:swirl' });
/** A friend with the head-to-head score from the reader's side (#2329): Ada leads, Malik and the reader never played. */
const friend = (p: FriendPlayer, won: number, lost: number): FriendRow => ({ ...p, score: { won, lost } });
const ADA_F = friend(ADA, 12, 9), MALIK_F = friend(MALIK, 0, 0), JUNO_F = friend(JUNO, 3, 5);
const FULL: FriendsReply = {
  friends: [ADA_F, MALIK_F, JUNO_F],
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

/** Invite friends (#2524) on the empty Friends tab: the profile's invite port, a fixed link and nobody invited yet. */
const INVITE_LINK = 'https://wobble-beach.gg/?ref=K7MQ2XRA';
const INVITE: ReferralView = { status: 'ready', reply: { code: 'K7MQ2XRA', link: INVITE_LINK, unseen: 0, rows: [] } };

/** The mounted friends screen: the view its fixture port returns, its context (the invite port comes and goes), its render and a pad press. */
let live: { view: Mutable<FriendsView>; ctx: Mutable<FriendsPorts>; referrals: FriendsPorts['referrals']; render(): void; pad(dir: 'down'): void } | null = null;
/** `invite`: the profile offers "Invite friends" (the referral port is there); without it the empty tab has its line only. */
const set = (status: FriendsView['status'], reply: FriendsReply | null, tab: 'friends' | 'requests' = 'friends', invite = false) => async (): Promise<void> => {
  if (!live) throw new Error('No friends case is mounted');
  live.ctx.referrals = invite ? live.referrals : undefined;
  Object.assign(live.view, { status, reply, presence: undefined }); live.render();
  click(`#fr-tab-${tab}`);
};
const inviteShown = set('ready', EMPTY, 'friends', true);

async function mountFriendsCase(fixture: FixtureContext): Promise<void> {
  const view: Mutable<FriendsView> = { status: 'ready', reply: FULL, pending: [] };
  const [{ mountFriends }, model] = await Promise.all([
    import('../../../src/ui/screens/friends'),
    screenModel(fixture, { profile: true, account: 'signed-in', friends: view, referral: INVITE }),
  ]);
  const ctx: Mutable<FriendsPorts> = { ...model.ctx, home: { to: () => fixture.emit({ name: 'friends.back' }) } };
  const referrals = ctx.referrals;
  ctx.referrals = undefined;
  const handle = mountFriends(cardRoot(), ctx);
  model.ctx.router.register(handle.def, handle.el);
  handle.open();
  // The game's keyboard and pad navigation over the open card (#2524: the pad reaches Copy link).
  const keyboard = createMenuKeyboard(document.getElementById('menu')!, model.ctx.router);
  live = { view, ctx, referrals, render: () => handle.render(), pad: dir => keyboard.menuAction(dir) };
}

const friendsCase: LibraryCase = {
  ...decl('friends'), title: 'Friends · list and requests', group: 'Screens', owners: ['m-friends'],
  // The pad state needs a real card height: a short catalog frame squeezes the tab row to no height, and the pad skips it.
  viewports: { 'invite-phone': { width: 390, height: 844 }, 'invite-desktop': { width: 1280, height: 800 }, 'invite-pad-focus': { width: 390, height: 844 } },
  description: 'The friends list (#2326), opened by the home Friends tile of a signed-in player. Tabs Friends and Requests (the Requests tab names the number of received requests). A friend row is one line, layout A: the small wobble of the player, flag, name and level, and one action; a tap on the row opens the profile. Friends have Remove (asks first: Really remove / Cancel); received requests Accept and Decline, sent ones Withdraw. Each tab has its empty line; with no friends, where the profile offers "Invite friends", the Friends tab shows that component under its line (#2524: link, Copy link, Share, the reward text, the invited players), else the line alone. Loading and the offline line with Retry. Friends are grouped Online, In a match and Offline (#2327), each with a status dot; without a presence connection all read Offline. Production screen + fixture friends port: actions are emitted as `friends.*` events; nothing leaves the frame.',
  sources: [
    { file: 'src/ui/screens/friends.ts', symbol: 'mountFriends / friendsBody / friendRow / friendsTabs', selector: '#m-friends' },
    { file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row.fr-row' },
    { file: 'src/ui/screens/referral.ts', symbol: 'mountReferralTab / inviteOffered', selector: '#fr-invite' },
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
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-score[role="img"]', text: '12 : 9' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:nth-child(2) .fr-score', text: '0 : 0' },
    { state: 'friends-list', selector: `#fr-body button[data-act="remove"][data-id="${ADA.publicId}"]`, role: 'button', text: key('screens.friends.remove') },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:nth-child(3) .fr-avatar:empty', absent: '#fr-retry' },
    { state: 'remove-confirm', selector: `#fr-body button.danger[data-act="remove-go"][data-id="${ADA.publicId}"]`, text: key('screens.friends.removeGo'), act: async () => { await set('ready', FULL)(); click(`#fr-body button[data-act="remove"][data-id="${ADA.publicId}"]`); } },
    { state: 'remove-confirm', selector: `#fr-body button[data-act="remove-cancel"][data-id="${ADA.publicId}"]`, text: key('screens.common.cancel') },
    { state: 'requests', selector: '#fr-tab-requests[aria-selected="true"]', act: set('ready', FULL, 'requests') },
    { state: 'requests', selector: '#fr-body .fr-head:first-of-type', text: key('screens.friends.incoming') },
    { state: 'requests', selector: `#fr-body button.primary[data-act="accept"][data-id="${BO.publicId}"]`, text: key('screens.friends.accept') },
    { state: 'requests', selector: `#fr-body button[data-act="decline"][data-id="${BO.publicId}"]`, text: key('screens.friends.decline') },
    { state: 'requests', selector: `#fr-body button[data-act="withdraw"][data-id="${JUNO.publicId}"]`, text: key('screens.friends.withdraw'), absent: '#fr-body .fr-score' },
    { state: 'requests-empty', selector: '#fr-body .fr-status', text: key('screens.friends.requestsEmpty'), absent: '#fr-body .lb-row', act: set('ready', EMPTY, 'requests') },
    { state: 'requests-full', selector: '#fr-body .fr-list + .fr-more', text: key('screens.friends.moreRequests'), act: set('ready', MANY, 'requests') },
    { state: 'friends-empty', selector: '#fr-body .fr-status', text: key('screens.friends.empty'), absent: '#fr-body .lb-row, #fr-invite:not([hidden])', act: set('ready', EMPTY) },
    // #2524: where the profile offers "Invite friends", the empty tab shows it under its line; the tabs stay.
    { state: 'friends-empty-invite', selector: '#fr-body .fr-status', text: key('screens.friends.empty'), absent: '#fr-body .lb-row', act: inviteShown },
    { state: 'friends-empty-invite', selector: '#fr-invite:not([hidden]) #fr-ref-intro', text: key('referral.intro') },
    { state: 'friends-empty-invite', selector: '#fr-ref-link:not([hidden]) #fr-ref-link-value', text: INVITE_LINK },
    { state: 'friends-empty-invite', selector: '#fr-ref-copy', role: 'button', text: key('referral.copy') },
    { state: 'friends-empty-invite', selector: '#fr-ref-share', role: 'button', text: key('referral.share') },
    { state: 'friends-empty-invite', selector: '#fr-tab-requests[role="tab"]', text: key('screens.friends.requests') },
    { state: 'invite-phone', selector: '#fr-invite:not([hidden]) #fr-ref-copy', text: key('referral.copy'), act: inviteShown },
    { state: 'invite-desktop', selector: '#fr-invite:not([hidden]) #fr-ref-copy', text: key('referral.copy'), act: inviteShown },
    { state: 'invite-pad-focus', selector: '#fr-ref-copy', focused: true, act: async () => {
      await inviteShown();
      document.getElementById('fr-tab-friends')!.focus();
      live!.pad('down');
    } },
    { state: 'loading', selector: '#fr-body[aria-busy="true"] .fr-status[role="status"]', text: key('screens.friends.loading'), act: set('loading', null) },
    { state: 'offline', selector: '#fr-body .fr-status', text: key('screens.friends.error'), act: set('error', null) },
    { state: 'offline', selector: '#fr-body button#fr-retry', role: 'button', text: key('screens.friends.retry') },
    // Presence (#2327): Juno online, Ada in a match, Malik offline; each group by name, each friend with its dot.
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(1)', text: key('screens.friends.groupOnline'), act: async () => {
      if (!live) throw new Error('No friends case is mounted');
      Object.assign(live.view, { status: 'ready', reply: FULL, presence: { [JUNO.publicId]: 'online', [ADA.publicId]: 'match' } }); live.render();
      click('#fr-tab-friends');
    } },
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(2)', text: key('screens.friends.groupMatch') },
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(3)', text: key('screens.friends.groupOffline') },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(1) .fr-dot-online[role="img"][aria-label]` },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(2) a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada', also: '#fr-body .fr-dot-match' },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(3) a.lb-name[href="#/p/${MALIK.publicId}"]`, text: 'Malik', also: '#fr-body .fr-dot-offline' },
    // Not reachable from the game (the route and the tile need a session); the body still has a line for it.
    { state: 'signed-out', selector: '#fr-body .fr-status', text: key('screens.friends.signin'), absent: '#fr-body .lb-row', act: set('off', null) },
  ],
  mount: mountFriendsCase,
};

const rowCase: LibraryCase = {
  ...decl('player-row'), title: 'Player row · leaderboard and friend', group: 'Controls', presentation: 'atom', owners: ['m-leaderboard', 'm-friends'], cellHeight: 90,
  description: 'Real playerRow() (#2326), the one row of the leaderboard and the friends list: lead, flag, name linked to the public profile, tail. The leaderboard puts rank and rating around it (the own row highlighted); the friends list the small wobble, the level and one action. A friend without a published look keeps the empty avatar slot. A friend has the head-to-head score `won : lost` before the level (#2329), 0 : 0 before the first match; request rows have none. In the friends list a friend\'s status dot (#2327) sits on the wobble: green online, blue in a match, grey offline.',
  sources: [{ file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row' }, { file: 'src/ui/screens/leaderboard.ts', symbol: 'leaderboardRow' }, { file: 'src/ui/screens/friends.ts', symbol: 'friendRow' }],
  capabilities: 'Production markup and CSS of both lists; the wobble is drawn by the game renderer.',
  expectations: [
    { state: 'leaderboard', selector: '[data-state="leaderboard"] .lb-row:not(.you) .lb-rank', text: '2', also: '[data-state="leaderboard"] .lb-row .lb-rating' },
    { state: 'leaderboard-you', selector: '[data-state="leaderboard-you"] .lb-row.you[aria-current="true"] .lb-name', text: 'Ada' },
    { state: 'friend', selector: `[data-state="friend"] .lb-row.fr-row a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada', also: '[data-state="friend"] .lb-row' },
    { state: 'friend', selector: '[data-state="friend"] .fr-avatar canvas.fr-look[data-ready]' },
    { state: 'friend', selector: '[data-state="friend"] .fr-score[role="img"]', text: '12 : 9' },
    { state: 'friend-no-look', selector: '[data-state="friend-no-look"] .lb-row.fr-row .fr-avatar:empty', also: '[data-state="friend-no-look"] .lb-row' },
    { state: 'friend-unplayed', selector: '[data-state="friend-unplayed"] .lb-row.fr-row .fr-score', text: '0 : 0', also: '[data-state="friend-unplayed"] .lb-row' },
    { state: 'friend-online', selector: `[data-state="friend-online"] .fr-lead .fr-dot-online[role="img"][aria-label]`, also: '[data-state="friend-online"] .lb-row' },
    { state: 'friend-match', selector: `[data-state="friend-match"] .fr-lead .fr-dot-match[aria-label]`, also: '[data-state="friend-match"] .lb-row' },
    { state: 'friend-offline', selector: `[data-state="friend-offline"] .fr-lead .fr-dot-offline[aria-label]`, also: '[data-state="friend-offline"] .lb-row' },
    { state: 'request', selector: '[data-state="request"] .lb-row.fr-row .fr-level', also: '[data-state="request"] .lb-row', absent: '[data-state="request"] .fr-score' },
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
    add('friend', friendRow(ADA_F, action));
    add('friend-no-look', friendRow(JUNO_F, action));
    add('friend-unplayed', friendRow(MALIK_F, action));
    add('friend-online', friendRow(MALIK_F, action, 'online'));
    add('friend-match', friendRow(ADA_F, action, 'match'));
    add('friend-offline', friendRow(JUNO_F, action, 'offline'));
    add('request', friendRow(BO, `<button class="btn primary fr-btn" type="button">${t('screens.friends.accept')}</button>`));
    root.querySelectorAll('button').forEach(b => b.addEventListener('click', () => emit({ name: 'player-row.action' })));
    await Promise.all(([['friend', ADA], ['friend-unplayed', MALIK], ['friend-online', MALIK], ['friend-match', ADA], ['request', BO]] as const).map(async ([state, p]) => {
      const canvas = root.querySelector<HTMLCanvasElement>(`[data-state="${state}"] canvas.fr-look`);
      if (canvas && p.look) await drawProfileWobble(canvas, p.look).then(() => { canvas.dataset.ready = ''; });
    }));
  },
};

export const catalogCases = [friendsCase, rowCase];

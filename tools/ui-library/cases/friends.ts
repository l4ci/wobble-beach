import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { decl } from './friends.decl';
export { order } from './friends.decl';
import type { FixtureContext, LibraryCase, StateExpectation, Mutable } from '../types';
import { onlineTeam } from '../../../src/config/team';
import { TEAM_VERSION } from '../../../src/sim/tower-port';
import { cardRoot } from '../case-setup';
import { FRIEND_REQUESTS_IN_LIST_MAX, type FriendPlayer, type FriendSearchRow, type FriendRow, type FriendsReply } from '@wobble/shared/protocol';
import type { FriendSearchResult, FriendsView } from '../../../src/ui/contracts/friends';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import type { FriendsPorts } from '../../../src/ui/screens/friends';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import type { ChallengeBlock, ChallengesUi, ChallengeView } from '../../../src/ui/contracts/challenges';
import { CHALLENGE_MESSAGE } from '../../../src/ui/components/friend-challenge';
import { screenModel } from '../screen-fixture';
import { specimen } from '../scaffold';
import { click, until } from '../acts';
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
/** A list that scrolls on every screen: each action, a name of the longest kind and a last row under the fold (#2987). */
const LONG: FriendsReply = { friends: [JUNO_F, ADA_F, friend(KENJI, 120, 118), MALIK_F, friend(BO, 1, 0), friend(LEA, 7, 7),
  ...['Marta', 'Nils', 'Oskar', 'Pia', 'Rune', 'Zoe'].map((name, i) => friend(player(name, `Long${String(i).padStart(18, '0')}`, ['PL', 'DE', 'SE', 'IT', 'DK', 'ES'][i], 3 + i * 9, i % 2 ? BO.look : LEA.look), i, 5 - i))],
  incoming: [], outgoing: [], allowRequests: true };
const EMPTY: FriendsReply = { friends: [], incoming: [], outgoing: [], allowRequests: true };
/** The received list at its most: older requests wait on the server (no outgoing, so the line ends the list). */
const MANY: FriendsReply = { ...EMPTY, incoming: Array.from({ length: FRIEND_REQUESTS_IN_LIST_MAX }, (_, i) => ({
  player: player(`Player ${i + 1}`, `Many${String(i).padStart(18, '0')}`, 'DE', 1 + (i % 40), null), at: Date.parse('2026-12-01T10:00:00Z') - i * 60_000,
})) };

/** Invite friends (#2524, #3180) on the Invite tab: the profile's invite port, a fixed link and nobody invited yet. */
const INVITE_LINK = 'https://wobble-beach.gg/?ref=K7MQ2XRA';
const INVITE: ReferralView = { status: 'ready', reply: { code: 'K7MQ2XRA', link: INVITE_LINK, unseen: 0, rows: [] } };

/** The same cloud ports for a signed-out player (#2542): no session, so the card shows the pitch; `ready` false is the first session read still out. */
/** The same cloud ports with the invite gate closed (the profile does not offer "Invite friends"); the account stays signed in. */
const noInvite = (cloud: FriendsPorts['cloud']): FriendsPorts['cloud'] => cloud && { ...cloud, referrals: { ...cloud.referrals, offered: false } };
const signedOut = (cloud: FriendsPorts['cloud'], ready = true, status: 'idle' | 'unavailable' = 'idle'): FriendsPorts['cloud'] => cloud && { ...cloud, account: { ...cloud.account, ready, view: { ...cloud.account.view, status, session: null } } };

/** The mounted friends screen: the view its fixture port returns, its context (the invite port comes and goes), its render and a pad press. */
let live: { view: Mutable<FriendsView>; ctx: Mutable<FriendsPorts>; cloud: FriendsPorts['cloud']; eligibility: { value: boolean }; blocked: { value: ChallengeBlock | null }; render(): void; pad(dir: 'down'): void } | null = null;
/** `invite`: the profile offers the invite (a signed-in account), so the Invite tab is there; without it the empty list has its line only. */
const set = (status: FriendsView['status'], reply: FriendsReply | null, tab: 'friends' | 'requests' | 'invite' = 'friends', invite = false) => async (): Promise<void> => {
  if (!live) throw new Error('No friends case is mounted');
  live.ctx.cloud = invite ? live.cloud : status === 'off' ? signedOut(live.cloud) : noInvite(live.cloud);
  live.eligibility.value = false; live.blocked.value = null;
  Object.assign(live.view, { status, reply, presence: undefined, watch: undefined }); live.render();
  click(`#fr-tab-${tab}`);
};
const emptyShown = set('ready', EMPTY, 'friends', true);
const inviteShown = set('ready', EMPTY, 'invite', true);

/** Every relation a found player can have (#3067), two players with one name among them. */
const FOUND: FriendSearchRow[] = [
  { player: player('Mala', 'MalaPublicId0000000007', 'DE', 12, ADA.look), relation: 'friend' },
  { player: MALIK, relation: 'none' },
  { player: player('Malik', 'MalikPublicId000000008', 'XX', 4, null), relation: 'none' },
  { player: player('Malou', 'MalouPublicId000000009', 'FR', 8, LEA.look), relation: 'outgoing' },
  { player: player('Malte', 'MaltePublicId000000010', 'AT', 19, BO.look), relation: 'incoming' },
];
/** Types `text` in the search field; Enter skips the pause, and the port answers `answer` (null: never). */
const find = (text: string, answer: FriendSearchResult | null, shown: string) => async (): Promise<void> => {
  await set('ready', FULL, 'friends', true)();
  live!.cloud!.friends.search = () => (answer ? Promise.resolve(answer) : new Promise(() => {}));
  const field = document.querySelector<HTMLInputElement>('#fr-search-text')!;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await until(shown);
};

async function mountFriendsCase(fixture: FixtureContext): Promise<void> {
  const view: Mutable<FriendsView> = { status: 'ready', reply: FULL, pending: [] };
  const eligibility = { value: false }, blocked = { value: null as ChallengeBlock | null };
  const [{ mountFriends }, model] = await Promise.all([
    import('../../../src/ui/screens/friends'),
    screenModel(fixture, { profile: true, account: 'signed-in', friends: view, referral: INVITE }),
  ]);
  const challenges: ChallengesUi = {
    view: () => ({ state: 'idle', name: '', seconds: 0 }),
    canChallenge: id => eligibility.value && !!view.reply?.friends.some(p => p.publicId === id && (view.presence?.[id] === 'online' || p.offlineInvite)),
    blocked: () => blocked.value,
    send: id => { eligibility.value = false; fixture.emit({ name: 'challenge.send', value: id }); handle.render(); },
    confirm: rules => fixture.emit({ name: 'challenge.confirm', value: rules }), confirmTeam: () => fixture.emit({ name: 'challenge.confirmTeam' }),
    canTeam: () => false, canInvite: () => false, invite: id => fixture.emit({ name: 'challenge.invite', value: id }),
    accept: () => fixture.emit({ name: 'challenge.accept' }), decline: () => fixture.emit({ name: 'challenge.decline' }),
    cancel: () => fixture.emit({ name: 'challenge.cancel' }), dismiss: () => fixture.emit({ name: 'challenge.dismiss' }),
  };
  const ctx: Mutable<FriendsPorts> = { ...model.ctx, challenges, live: { open: id => fixture.emit({ name: 'watch.open', value: id }) }, home: { to: () => fixture.emit({ name: 'friends.back' }) } };
  const cloud = ctx.cloud;
  const handle = mountFriends(cardRoot(), ctx);
  model.ctx.router.register(handle.def, handle.el);
  handle.open();
  // The invite stays closed until a case asks for it.
  ctx.cloud = noInvite(cloud);
  handle.render();
  // The game's keyboard and pad navigation over the open card (#2524: the pad reaches Copy link).
  const keyboard = createMenuKeyboard(document.getElementById('menu')!, model.ctx.router);
  live = { view, ctx, cloud, eligibility, blocked, render: () => handle.render(), pad: dir => keyboard.menuAction(dir) };
}

const FRIEND_CHALLENGE_STATES = ['challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden', 'challenge-own-match', 'challenge-own-hidden'] as const;
const BLOCKED: Partial<Record<typeof FRIEND_CHALLENGE_STATES[number], ChallengeBlock>> = { 'challenge-self-busy': 'busy', 'challenge-own-match': 'match', 'challenge-own-hidden': 'hidden' };
const friendChallengeState = (state: typeof FRIEND_CHALLENGE_STATES[number]) => (): void => {
  if (!live) throw new Error('No friends case is mounted');
  live.eligibility.value = state === 'challenge-online'; live.blocked.value = BLOCKED[state] ?? null;
  live.ctx.cloud = noInvite(live.cloud);
  Object.assign(live.view, { ownPresence: { state: state === 'challenge-own-match' ? 'match' : 'online', showStatus: state !== 'challenge-own-hidden' }, watch: undefined, status: 'ready', reply: FULL, presence: { [ADA.publicId]: state === 'challenge-match' ? 'match' : state === 'challenge-offline' || state === 'challenge-hidden' ? 'offline' : 'online' } });
  live.render(); click('#fr-tab-friends');
};

/** The long list: Juno online (Challenge), Ada and Kenji in a match (Ada with Watch, Kenji with the dots only), the rest offline (#2987). */
const longList = (): void => {
  if (!live) throw new Error('No friends case is mounted');
  live.eligibility.value = true; live.ctx.cloud = noInvite(live.cloud);
  Object.assign(live.view, { ownPresence: { state: 'online', showStatus: true }, status: 'ready', reply: LONG, presence: { [JUNO.publicId]: 'online', [ADA.publicId]: 'match', [KENJI.publicId]: 'match' }, watch: { [ADA.publicId]: 'm1' } }); live.render();
  click('#fr-tab-friends');
};

const friendsCase: LibraryCase = {
  ...decl('friends'), title: 'Friends · list and requests', group: 'Screens', owners: ['m-friends'],
  // The pad state needs a real card height: a short catalog frame squeezes the tab row to no height, and the pad skips it.
  // So do the states that open the menu of a row: it closes at once when its button is outside the visible card.
  viewports: { 'invite-phone': { width: 390, height: 844 }, 'invite-desktop': { width: 1280, height: 800 }, 'invite-pad-focus': { width: 390, height: 844 }, 'search-phone': { width: 390, height: 844 }, 'remove-confirm': { width: 390, height: 844 }, 'menu-open': { width: 390, height: 844 } },
  description: 'The friends list (#2326), opened by the home Friends tile of a signed-in player. Tabs Friends, Requests and, where the invite is offered, Invite (the Requests tab names the number of received requests); there a footer leads to the Invite tab, with the QR code of the link beside it (#3254). A friend row is one line, layout A: the small wobble of the player, flag, name, level and actions; a tap on the row opens the profile. Friends have Challenge (enabled only while both players are eligible), or Watch in its place while they play a match the player can watch (#2895), as round icons, then three dots with a small menu: Visit profile and Remove friend, which asks in the row (Really remove / Cancel, #2987); received requests Accept and Decline, sent ones Withdraw. Each tab has its empty line; with no friends, where the profile offers "Invite friends", the Friends tab shows that component under its line (#2524: link, Copy link, Share, the reward text, the invited players), else the line alone. Loading and the offline line with Retry. Friends are grouped Online, In a match and Offline (#2327), each with a status dot; without a presence connection all read Offline. Above the friends stands the player search (#3067): while the field has text, the players found (or one line that says why there are none) stand in the place of the list, each with Add friend, Request sent, Accept or the Friends mark. Production screen + fixture friends port: actions are emitted as `friends.*` events; nothing leaves the frame.',
  sources: [
    { file: 'src/ui/screens/friends.ts', symbol: 'mountFriends / friendsBody / friendRow / friendsTabs', selector: '#m-friends' },
    { file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row.fr-row' },
    { file: 'src/ui/components/player-search.ts', symbol: 'createPlayerSearch', selector: '#fr-search' },
    { file: 'src/ui/components/popup-menu.ts', symbol: 'createPopupMenu', selector: '.popup-menu' },
    { file: 'src/ui/screens/referral.ts', symbol: 'mountReferralTab / inviteOffered', selector: '#fr-invite' },
    { file: 'src/ui/contracts/friends.ts', symbol: 'FriendsView' }, { file: 'packages/shared/src/protocol/friends.ts', symbol: 'FriendsReply' },
  ],
  obligations: ['The reads, the actions, the refusal mapping and the stale-reply guard are covered by tests/unit/app/friends.test.ts; the HTML per state by tests/unit/ui/friends-screen.test.ts; the /friends route and the guest redirect by tests/unit/app/screen-routes.test.ts.'],
  capabilities: 'Real friends screen factory, tab row, shared player rows, the game\'s wobble renderer, flags and close X; the friends port is the fixture one.',
  expectations: [
    // #2987: an offline friend and one in a match have only the dots; an online friend keeps the button, grey while an invitation is not possible.
    ...FRIEND_CHALLENGE_STATES.map(state => (state === 'challenge-offline' || state === 'challenge-hidden' || state === 'challenge-match'
      ? { state, selector: `#fr-menu-${ADA.publicId}`, absent: `#fr-challenge-${ADA.publicId}`, act: friendChallengeState(state) }
      : { state, selector: `#fr-challenge-${ADA.publicId}${state === 'challenge-online' ? ':not(:disabled)' : ':disabled'}`, text: key('screens.roomFriends.invite'), act: friendChallengeState(state) })),
    { state: 'challenge-own-hidden', selector: '#fr-body .fr-status', text: key('screens.friends.inviteHidden') },
    // #3254: an offline friend who gets a message keeps the button, without the yellow.
    { state: 'challenge-message', selector: `#fr-challenge-${ADA.publicId}:not(.primary)`, text: key('screens.roomFriends.invite'), act: async () => {
      await set('ready', { ...FULL, friends: [{ ...ADA_F, offlineInvite: true }, MALIK_F] })();
      live!.eligibility.value = true; live!.render();
    } },
    { state: 'challenge-own-match', selector: '#fr-body .fr-status', text: key('screens.friends.inviteInMatch') },
    { state: 'challenge-self-busy', selector: '#fr-body .fr-status', text: key('screens.friends.inviteBusy') },
    // While the connection comes up there is no button and no line (#3254).
    { state: 'challenge-connecting', selector: `#fr-menu-${ADA.publicId}`, absent: `#fr-challenge-${ADA.publicId}, #fr-body .fr-status`, act: () => {
      friendChallengeState('challenge-self-busy')(); live!.blocked.value = 'connecting'; live!.render();
    } },
    { state: 'friends-footer', selector: '#fr-foot:not([hidden]) #fr-foot-invite.primary', text: key('screens.friends.inviteAction'), act: set('ready', FULL, 'friends', true) },
    { state: 'friends-footer', selector: '#fr-foot-qr-open[data-foot-icon="qr"]', attribute: ['title', key('online.qr.title')] },
    { state: 'footer-qr', selector: '#fr-foot-pop:not([hidden]) #fr-foot-qr', absent: '#fr-foot-qr-open svg', attribute: ['data-qr-link', INVITE_LINK], act: async () => { await set('ready', FULL, 'friends', true)(); click('#fr-foot-qr-open'); await until('#fr-foot-pop #fr-foot-qr svg'); } },
    { state: 'friends-list', selector: '#cardwrap > .ptitle #m-title', text: key('screens.title.friends') },
    { state: 'friends-list', selector: '#fr-tabs[role=tablist] #fr-tab-friends[aria-selected="true"]', text: key('screens.friends.tabFriends') },
    { state: 'friends-list', selector: '#fr-tab-requests', text: key('screens.friends.requests') },
    { state: 'friends-list', selector: '#fr-tab-requests .tab-count', text: '2' },
    { state: 'friends-list', selector: `#fr-body .lb-row.fr-row a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-avatar canvas.fr-look[data-ready]' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-level', text: key('screens.profile.level', { level: 12 }) },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:first-child .fr-score[role="img"]', text: '12 : 9' },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:nth-child(2) .fr-score', text: '0 : 0' },
    { state: 'friends-list', selector: `#fr-body button.fr-dots[data-act="menu"][data-id="${ADA.publicId}"]`, role: 'button', attribute: ['aria-label', key('screens.friends.more')] },
    { state: 'friends-list', selector: '#fr-body .lb-row.fr-row:nth-child(3) .fr-avatar:empty', absent: '#fr-retry' },
    { state: 'remove-confirm', selector: `#fr-body button.danger-fill[data-act="remove-go"][data-id="${ADA.publicId}"]`, text: key('screens.friends.removeGo'), act: async () => { await set('ready', FULL)(); click(`#fr-menu-${ADA.publicId}`); click('.popup-menu [data-entry="remove"]'); }, absent: '.popup-menu' },
    { state: 'remove-confirm', selector: `#fr-body button[data-act="remove-cancel"][data-id="${ADA.publicId}"]`, text: key('screens.common.cancel') },
    { state: 'requests', selector: '#fr-tab-requests[aria-selected="true"]', act: set('ready', FULL, 'requests') },
    { state: 'requests', selector: '#fr-body .fr-head:first-of-type', text: key('screens.friends.incoming') },
    { state: 'requests', selector: `#fr-body button.primary[data-act="accept"][data-id="${BO.publicId}"]`, text: key('screens.friends.accept') },
    { state: 'requests', selector: `#fr-body button[data-act="decline"][data-id="${BO.publicId}"]`, text: key('screens.friends.decline') },
    { state: 'requests', selector: `#fr-body button[data-act="withdraw"][data-id="${JUNO.publicId}"]`, text: key('screens.friends.withdraw'), absent: '#fr-body .fr-score' },
    { state: 'requests-empty', selector: '#fr-body .fr-status', text: key('screens.friends.requestsEmpty'), absent: '#fr-body .lb-row', act: set('ready', EMPTY, 'requests') },
    { state: 'requests-empty', selector: '#fr-body .empty-scene .beach-back[data-motif="mailbox"]' },
    { state: 'requests-empty', selector: '#fr-find-open', role: 'button', text: key('empty.friends.find') },
    { state: 'requests-full', selector: '#fr-body .fr-list + .fr-more', text: key('screens.friends.moreRequests'), act: set('ready', MANY, 'requests') },
    { state: 'friends-empty', selector: '#fr-body .fr-status', text: key('screens.friends.empty'), absent: '#fr-body .lb-row, #fr-invite:not([hidden])', act: set('ready', EMPTY) },
    { state: 'friends-empty', selector: '#fr-body .empty-scene .beach-back[data-motif="chest"]' },
    { state: 'friends-empty', selector: '#fr-find-open', role: 'button', text: key('empty.friends.find') },
    // #2524: where the profile offers "Invite friends", the empty tab shows it under its line; the tabs stay.
    { state: 'friends-empty-invite', selector: '#fr-body .fr-status', text: key('screens.friends.empty'), absent: '#fr-body .lb-row, #fr-invite:not([hidden])', act: emptyShown },
    { state: 'friends-empty-invite', selector: '#fr-invite-open', role: 'button', text: key('screens.friends.inviteAction') },
    { state: 'friends-empty-invite', selector: '#fr-tab-invite[role="tab"]', text: key('screens.friends.tabInvite') },
    { state: 'invite-qr', selector: '#fr-ref-pop:not([hidden]) #fr-ref-qr:not([hidden]) svg[role="img"]', role: 'img', attribute: ['aria-label', key('online.qr.label')], act: async () => { await inviteShown(); click('#fr-ref-qr-open'); await until('#fr-ref-qr:not([hidden]) svg'); } },
    { state: 'invite-qr', selector: '#fr-ref-qr', attribute: ['data-qr-link', INVITE_LINK] },
    { state: 'invite-qr', selector: '#fr-ref-pop-title', text: key('online.qr.title') },
    { state: 'invite-phone', selector: '#fr-invite:not([hidden]) #fr-ref-copy', attribute: ['aria-label', key('online.status.copy')], act: inviteShown },
    { state: 'invite-desktop', selector: '#fr-invite:not([hidden]) #fr-ref-copy', attribute: ['aria-label', key('online.status.copy')], act: inviteShown },
    { state: 'invite-pad-focus', selector: '#fr-ref-copy', focused: true, act: async () => {
      await inviteShown();
      document.getElementById('fr-tab-invite')!.focus();
      live!.pad('down');
    } },
    { state: 'friends-list', selector: '#fr-search:not([hidden]) #fr-search-text', attribute: ['placeholder', key('screens.friends.search.label')], absent: '#fr-search-clear:not([hidden])' },
    // The invitation is on its own tab (#3180), never under what the search shows.
    ...(['search-short', 'search-loading', 'search-results', 'search-none', 'search-limited', 'search-offline'] as const).map(state => ({ state, selector: '#fr-list', absent: '#fr-invite:not([hidden])' })),
    { state: 'search-short', selector: '#fr-body .fr-note', text: key('screens.friends.search.hint'), absent: '#fr-body .lb-row', act: find('#12', null, '#fr-body .fr-note') },
    { state: 'search-loading', selector: '#fr-body[aria-busy="true"] .fr-note[role="status"]', text: key('screens.friends.search.loading'), act: find('Mal', null, '#fr-body .fr-note') },
    { state: 'search-results', selector: '#fr-body .fr-head', text: key('screens.friends.search.results'), act: find('Mal', { state: 'found', players: FOUND }, '#fr-body .fr-mark') },
    { state: 'search-results', selector: '#fr-body .fr-row:nth-child(1) .fr-mark', text: key('screens.friends.mark') },
    { state: 'search-results', selector: '#fr-body .fr-row:nth-child(2) button[data-act="add"]', role: 'button', text: key('screens.friends.add') },
    { state: 'search-results', selector: '#fr-body .fr-row:nth-child(4) button[aria-disabled="true"]', text: key('screens.friends.sent') },
    { state: 'search-results', selector: '#fr-body .fr-row:nth-child(5) button.primary[data-act="accept"]', text: key('screens.friends.accept') },
    { state: 'search-results', selector: '#fr-search-clear:not([hidden])', role: 'button', attribute: ['aria-label', key('screens.friends.search.clear')] },
    { state: 'search-phone', selector: '#fr-body .fr-row:nth-child(4) button[aria-disabled="true"]', text: key('screens.friends.sent'), act: find('Mal', { state: 'found', players: FOUND }, '#fr-body .fr-mark') },
    { state: 'search-none', selector: '#fr-body .fr-note', text: key('screens.friends.search.none'), absent: '#fr-body .lb-row', act: find('#9999', { state: 'found', players: [] }, '#fr-body[aria-busy="false"] .fr-note') },
    { state: 'search-limited', selector: '#fr-body .fr-note', text: key('screens.friends.search.limited'), act: find('Mal', { state: 'limited' }, '#fr-body[aria-busy="false"] .fr-note') },
    { state: 'search-offline', selector: '#fr-body .fr-note', text: key('screens.friends.search.offline'), act: find('Mal', { state: 'offline' }, '#fr-search-retry') },
    { state: 'search-offline', selector: '#fr-search-retry', role: 'button', text: key('screens.friends.retry') },
    { state: 'loading', selector: '#fr-body[aria-busy="true"] .fr-status[role="status"]', text: key('screens.friends.loading'), act: set('loading', null) },
    { state: 'offline', selector: '#fr-body .fr-status', text: key('screens.friends.error'), act: set('error', null) },
    { state: 'offline', selector: '#fr-body button#fr-retry', role: 'button', text: key('screens.friends.retry') },
    // Presence (#2327): Juno online, Ada in a match, Malik offline; each group by name, each friend with its dot.
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(1)', text: key('screens.friends.groupOnline'), act: async () => {
      if (!live) throw new Error('No friends case is mounted');
      live.ctx.cloud = noInvite(live.cloud);
      Object.assign(live.view, { ownPresence: { state: 'online', showStatus: true }, status: 'ready', reply: FULL, presence: { [JUNO.publicId]: 'online', [ADA.publicId]: 'match' }, watch: undefined }); live.render();
      click('#fr-tab-friends');
    } },
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(2)', text: key('screens.friends.groupMatch') },
    { state: 'presence-groups', selector: '#fr-body .fr-head:nth-of-type(3)', text: key('screens.friends.groupOffline') },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(1) .fr-dot-online[role="img"][aria-label]` },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(2) a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada', also: '#fr-body .fr-dot-match' },
    { state: 'presence-groups', selector: `#fr-body .fr-list:nth-of-type(3) a.lb-name[href="#/p/${MALIK.publicId}"]`, text: 'Malik', also: '#fr-body .fr-dot-offline' },
    // #2895: Ada plays a match this player can watch, Malik one that nobody can watch.
    { state: 'watch-match', selector: `#fr-body button.primary[data-act="watch"][data-id="${ADA.publicId}"]:enabled`, role: 'button', text: key('screens.friends.watch'), absent: `#fr-body button[data-act="challenge"][data-id="${ADA.publicId}"]`, act: () => {
      if (!live) throw new Error('No friends case is mounted');
      live.eligibility.value = true; live.ctx.cloud = noInvite(live.cloud);
      Object.assign(live.view, { ownPresence: { state: 'online', showStatus: true }, status: 'ready', reply: FULL, presence: { [JUNO.publicId]: 'online', [ADA.publicId]: 'match', [MALIK.publicId]: 'match' }, watch: { [ADA.publicId]: 'm1' } }); live.render();
      click('#fr-tab-friends');
    } },
    { state: 'watch-match', selector: `#fr-menu-${MALIK.publicId}`, absent: `#fr-body button[data-act="challenge"][data-id="${MALIK.publicId}"]` },
    { state: 'friends-long', selector: '#fr-body .fr-list:last-of-type .fr-row:last-child .lb-name', text: 'Zoe', act: longList },
    // #2987: the dots of the first friend open the small menu; the profile entry is the link of the name.
    { state: 'menu-open', selector: `#m-friends .popup-menu a[href="#/p/${JUNO.publicId}"]`, focused: true, text: key('screens.friends.visit'), also: `#fr-menu-${JUNO.publicId}[aria-expanded="true"]`, act: () => { longList(); click(`#fr-menu-${JUNO.publicId}`); } },
    { state: 'menu-open', selector: '#m-friends .popup-menu a + button.danger', role: 'button', text: key('screens.friends.remove') },
    // Not reachable from the game (the route and the tile need a session); the body still has a line for it.
    // #2542: signed out, the card holds the pitch and the sign-in action instead of the tabs; Back is the card's Close.
    { state: 'signed-out', selector: '#fr-body .fr-pitch .fr-status', text: key('screens.friends.signin'), absent: '#fr-body .lb-row, #fr-tabs:not([hidden])', act: set('off', null) },
    { state: 'signed-out', selector: '#fr-body .fr-pitch.empty-state .empty-title + .fr-status' },
    { state: 'signed-out', selector: '#fr-body .fr-pitch button.btn.primary#fr-signin', role: 'button', text: key('screens.friends.signinAction') },
    { state: 'signed-out', selector: '#fr-back', role: 'button' },
    // The first session read has not answered: nothing shows (a signed-in player must not see the pitch), the body is busy.
    // The boot session read failed (the account view says unavailable): who plays is unknown, so neither pitch nor list, only the status line.
    { state: 'session-failed', selector: '#fr-body[aria-busy="false"] .fr-status[role="status"]', text: key('screens.friends.error'), absent: '.fr-pitch, #fr-signin, #fr-body .lb-row, #fr-tabs:not([hidden])', act: async () => {
      if (!live) throw new Error('No friends case is mounted');
      live.ctx.cloud = signedOut(live.cloud, true, 'unavailable'); Object.assign(live.view, { status: 'off', reply: null }); live.render();
    } },
    { state: 'session-loading', selector: '#fr-body[aria-busy="true"] > #fr-list:empty', absent: '.fr-pitch, #fr-tabs:not([hidden]), #fr-invite:not([hidden])', act: async () => {
      if (!live) throw new Error('No friends case is mounted');
      live.ctx.cloud = signedOut(live.cloud, false); Object.assign(live.view, { status: 'off', reply: null }); live.render();
    } },
  ],
  mount: mountFriendsCase,
};

const rowCase: LibraryCase = {
  ...decl('player-row'), title: 'Player row · leaderboard and friend', group: 'Controls', presentation: 'atom', owners: ['m-leaderboard', 'm-friends'], cellHeight: 90,
  description: 'Real playerRow() (#2326), the one row of the leaderboard and the friends list: lead, flag, name linked to the public profile, tail. The leaderboard puts rank and rating around it (the own row highlighted, a provisional rating named under the name); the friends list the small wobble, the level and one action. A friend without a published look keeps the empty avatar slot. A friend has the head-to-head score `won : lost` before the level (#2329), 0 : 0 before the first match; request rows have none. In the friends list a friend\'s status dot (#2327) sits on the wobble: green online, blue in a match, grey offline.',
  sources: [{ file: 'src/ui/components/player-row.ts', symbol: 'playerRow', selector: '.lb-row' }, { file: 'src/ui/screens/leaderboard.ts', symbol: 'leaderboardRow' }, { file: 'src/ui/screens/friends.ts', symbol: 'friendRow' }],
  capabilities: 'Production markup and CSS of both lists; the wobble is drawn by the game renderer.',
  expectations: [
    { state: 'leaderboard', selector: '[data-state="leaderboard"] .lb-row:not(.you) .lb-rank', text: '2', also: '[data-state="leaderboard"] .lb-row .lb-rating' },
    { state: 'leaderboard-you', selector: '[data-state="leaderboard-you"] .lb-row.you[aria-current="true"] .lb-name', text: 'Ada' },
    { state: 'leaderboard-you', selector: '[data-state="leaderboard-you"] .lb-who small', text: () => t('screens.leaderboard.provisional') },
    { state: 'friend', selector: `[data-state="friend"] .lb-row.fr-row a.lb-name[href="#/p/${ADA.publicId}"]`, text: 'Ada', also: '[data-state="friend"] .lb-row' },
    { state: 'friend', selector: '[data-state="friend"] .fr-avatar canvas.fr-look[data-ready]' },
    { state: 'friend', selector: '[data-state="friend"] .fr-score[role="img"]', text: '12 : 9' },
    { state: 'friend-no-look', selector: '[data-state="friend-no-look"] .lb-row.fr-row .fr-avatar:empty', also: '[data-state="friend-no-look"] .lb-row' },
    { state: 'friend-unplayed', selector: '[data-state="friend-unplayed"] .lb-row.fr-row .fr-score', text: '0 : 0', also: '[data-state="friend-unplayed"] .lb-row' },
    { state: 'friend-online', selector: `[data-state="friend-online"] .fr-lead .fr-dot-online[role="img"][aria-label]`, also: '[data-state="friend-online"] .lb-row' },
    { state: 'friend-match', selector: `[data-state="friend-match"] .fr-lead .fr-dot-match[aria-label]`, also: '[data-state="friend-match"] .lb-row' },
    { state: 'friend-offline', selector: `[data-state="friend-offline"] .fr-lead .fr-dot-offline[aria-label]`, also: '[data-state="friend-offline"] .lb-row' },
    { state: 'request', selector: '[data-state="request"] .lb-row.fr-row .fr-level', also: '[data-state="request"] .lb-row', absent: '[data-state="request"] .fr-score' },
    { state: 'invited', selector: '[data-state="invited"] .lb-row.ref-row .ref-state', also: '[data-state="invited"] .fr-avatar:empty', absent: '[data-state="invited"] .lb-flag' },
  ],
  async mount({ card, emit }) {
    const [{ leaderboardRow }, { friendRow }, { drawProfileWobble }, { referralRow }] = await Promise.all([
      import('../../../src/ui/screens/leaderboard'), import('../../../src/ui/screens/friends'), import('../../../src/render/skins/item-image'), import('../../../src/ui/screens/referral'),
    ]);
    const root = specimen(card, 'playerRow()');
    const add = (state: string, html: string): void => {
      const list = document.createElement('ol'); list.className = state.startsWith('leaderboard') ? 'lb-list lb-board' : 'lb-list'; list.dataset.state = state; list.style.width = '340px';
      list.innerHTML = html; root.append(list);
    };
    const action = `<button class="btn fr-btn" type="button">${t('screens.friends.withdraw')}</button>`;
    add('leaderboard', leaderboardRow({ rank: 2, name: 'Malik', country: 'TR', rating: 1712, games: 40, provisional: false, you: false, publicId: MALIK.publicId }));
    add('leaderboard-you', leaderboardRow({ rank: 3, name: 'Ada', country: 'DE', rating: 1688, games: 4, provisional: true, you: true, publicId: ADA.publicId }));
    add('friend', friendRow(ADA_F, action));
    add('friend-no-look', friendRow(JUNO_F, action));
    add('invited', referralRow({ name: 'Pia', invitedAt: 1_790_000_000_000, games: 1, needed: 3, paid: false }));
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


/** One canonical menu dialog, with controlled service state; no copied prompt markup. */
let liveChallenge: { view: ChallengeView; clock: { now: number }; render(): void } | null = null;
const CUSTOM_CHALLENGE: RuleInputs = { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, speed: 1.25, sets: 3, points: 21, gravity: 0.7, golden: true, time: 90, catchup: true, speedup: true, jump: 1.25 } };
const challengeState = (state: ChallengeView['state'], seconds = 20, custom = false, guarded?: 'choosing' | 'sending') => (): void => {
  if (!liveChallenge) throw new Error('No challenge case is mounted');
  // Catalog states are independent snapshots; the explicit incoming trigger exercises a live replacement.
  liveChallenge.clock.now = 0;
  liveChallenge.view.state = 'idle'; liveChallenge.render();
  if (guarded) { liveChallenge.view.state = guarded; liveChallenge.render(); }
  Object.assign(liveChallenge.view, { state, name: 'Ada', seconds, rules: custom ? { ...CUSTOM_CHALLENGE, custom: { ...CUSTOM_CHALLENGE.custom } } : undefined }); liveChallenge.render();
  if (state === 'choosing' && custom) document.querySelectorAll<HTMLButtonElement>('#fc-rule-rules button')[1].click();
};
/** Two against two (#3248): the chooser with it picked, the friend's prompt, and the message when it cannot be sent. */
const teamState = (state: 'choosing' | 'incoming' | 'unavailable') => (): void => {
  challengeState(state)();
  if (!liveChallenge) return;
  if (state === 'choosing') { document.querySelector<HTMLButtonElement>('#fc-format .strip-opt:nth-child(2)')!.click(); return; }
  liveChallenge.view.rules = { ...CUSTOM_CHALLENGE, custom: { ...CUSTOM_DEFAULT }, team: onlineTeam(TEAM_VERSION, { seats: [2, 0], level: 1 }) };
  liveChallenge.render();
};
const CHALLENGE_CASE_STATES: readonly [string, ChallengeView['state'], number, boolean?, ('choosing' | 'sending')?][] = [
  ['incoming-guarded', 'incoming', 20, true, 'choosing'], ['incoming-crossed-guarded', 'incoming', 20, true, 'sending'],
  ['rules-standard', 'choosing', 0], ['rules-custom', 'choosing', 0, true], ['incoming-custom', 'incoming', 20, true], ['waiting-custom', 'waiting', 20, true],
  ['idle', 'idle', 0], ['sending', 'sending', 20], ['waiting', 'waiting', 20],
  ['incoming-standard', 'incoming', 20], ['incoming-expiring', 'incoming', 2],
  ['accepted', 'accepted', 0], ['declined', 'declined', 0], ['no-answer', 'no-answer', 0],
  ['friend-offline', 'offline', 0], ['friend-busy', 'busy', 0], ['cancelled', 'cancelled', 0], ['cancelled-custom', 'cancelled', 0, true],
  ['rate-limited', 'rate-limited', 0], ['unavailable', 'unavailable', 0],
];
const challengeCase: LibraryCase = {
  ...decl('friend-challenge'), title: 'Friend challenge · chosen rules', group: 'Screens',
  owners: ['m-friends'], presentation: 'composition',
  description: 'The production menu-only friend challenge dialog. Standard/Custom chooser, chosen rules, unranked match, challenger name and server-clock countdown. Accept and Decline answer an incoming challenge; Cancel withdraws an outgoing one. The fixture supplies state and emits actions; it never opens a connection.',
  sources: [
    { file: 'src/ui/components/friend-challenge.ts', symbol: 'mountFriendChallenge', selector: '#friend-challenge' },
    { file: 'src/ui/contracts/challenges.ts', symbol: 'ChallengesUi / ChallengeView' },
    { file: 'src/ui/components/rule-controls.ts', symbol: 'ruleControlsHtml / mountRuleControls', selector: '#fc-editor' },
    { file: 'src/ui/components/rule-pills.ts', symbol: 'rulePills', selector: '#fc-rules .pill' },
  ],
  capabilities: 'Canonical production component, rule pills, modal focus and dismissal stack; controlled challenge service.',
  expectations: [
    { state: 'rules-team', selector: '#fc-format .strip-opt:nth-child(2)[aria-pressed="true"]', absent: '#fc-editor:not([hidden])', act: teamState('choosing') },
    { state: 'incoming-team', selector: '#fc-message', text: () => t('screens.challenge.incomingTeam', { name: 'Ada' }), act: teamState('incoming') },
    { state: 'team-unavailable', selector: '#fc-message', text: () => t('screens.challenge.teamUnavailable', { name: 'Ada' }), act: teamState('unavailable') },
    ...CHALLENGE_CASE_STATES.flatMap<StateExpectation>(([state, phase, seconds, custom, guarded]) => [
    { state, selector: phase === 'idle' ? '#friend-challenge[hidden]' : `#friend-challenge[data-state="${phase}"]:not([hidden])`, act: challengeState(phase, seconds, custom, guarded) },
    ...(phase === 'idle' ? [] : [
      ...(phase === 'choosing' ? [{ state, selector: '#fc-editor:not([hidden])' }] : [{ state, selector: '#fc-rules .pill', ...(custom ? {} : { text: key('menu.setup.standard') }) }]),
      { state, selector: '#fc-unranked', text: key('screens.challenge.unranked') },
      { state, selector: '#fc-message', text: () => t(CHALLENGE_MESSAGE[phase], { name: 'Ada' }) },
    ]),
    ...(phase === 'choosing' ? [
      { state, selector: '#fc-send:not([hidden])', text: key('screens.challenge.send') },
      { state, selector: custom ? '#fc-rule-custom:not([hidden])' : '#r-fc-rule-speed:not([hidden]) #fc-rule-speed' },
      { state, selector: '#fc-cancel:not([hidden])', text: key('screens.common.cancel') },
    ] : phase === 'incoming' ? [
      { state, selector: guarded ? '#fc-accept:not([hidden]):disabled' : '#fc-accept:not([hidden]):not(:disabled)', text: key('screens.friends.accept'), ...(!guarded ? { focused: true } : {}) },
      ...(guarded ? [{ state, selector: '#fc-message[tabindex="0"]', focused: true }] : []),
      { state, selector: '#fc-decline:not([hidden]):not(:disabled)', text: key('screens.friends.decline') },
      { state, selector: '#fc-countdown:not([hidden])', text: () => t('screens.challenge.remaining', { n: seconds }) },
    ] : phase === 'waiting' ? [
      { state, selector: '#fc-cancel:not([hidden])', text: key('screens.common.cancel') },
    ] : phase === 'sending' ? [
      { state, selector: '#friend-challenge', absent: '#friend-challenge .board-foot button:not([hidden])' },
    ] : phase === 'idle' ? [] : [
      { state, selector: '#fc-dismiss:not([hidden])', text: key('screens.common.close') },
    ]),
    ]),
  ],
  async mount(fixture) {
    const { mountFriendChallenge } = await import('../../../src/ui/components/friend-challenge');
    const { card } = fixture;
    specimen(card, 'Friend challenge');
    const trigger = document.createElement('button'); trigger.className = 'btn'; trigger.id = 'fc-fixture-opener';
    trigger.textContent = t('screens.roomFriends.invite'); trigger.setAttribute('aria-haspopup', 'dialog');
    card.querySelector('#library-specimen')!.append(trigger);
    const view: ChallengeView = { state: 'idle', name: 'Ada', seconds: 20 };
    let render = (): void => {};
    const change = (state: ChallengeView['state'], event: string): void => { view.state = state; fixture.emit({ name: event }); render(); };
    const ports: ChallengesUi = {
      view: () => view, canChallenge: () => view.state === 'idle', blocked: () => null,
      canTeam: () => false, canInvite: () => false, invite: () => change('sending', 'challenge.invite'),
      send: () => change('choosing', 'challenge.send'),
      confirm: rules => { view.rules = { ...rules, custom: { ...rules.custom } }; change('waiting', 'challenge.confirm'); },
      confirmTeam: () => change('waiting', 'challenge.confirmTeam'),
      accept: () => change('accepted', 'challenge.accept'),
      decline: () => change('idle', 'challenge.decline'),
      cancel: () => change('idle', 'challenge.cancel'),
      dismiss: () => change('idle', 'challenge.dismiss'),
    };
    const clock = { now: 0 };
    const handle = mountFriendChallenge(document.getElementById('menu')!, ports, () => clock.now);
    render = handle.render; liveChallenge = { view, render, clock };
    const tick = document.createElement('button'); tick.id = 'fc-fixture-tick'; tick.hidden = true; card.append(tick);
    tick.addEventListener('click', () => { clock.now = Number(tick.dataset.now ?? 0); render(); });
    const incoming = document.createElement('button'); incoming.id = 'fc-fixture-incoming'; incoming.hidden = true;
    card.append(incoming); incoming.addEventListener('click', () => { view.state = 'incoming'; view.seconds = 20; view.rules = CUSTOM_CHALLENGE; render(); });
    trigger.addEventListener('click', () => { view.state = 'incoming'; view.seconds = 20; render(); });
    const requested = new URLSearchParams(location.search).get('state');
    const team = { 'rules-team': 'choosing', 'incoming-team': 'incoming', 'team-unavailable': 'unavailable' } as const;
    if (requested && requested in team) teamState(team[requested as keyof typeof team])();
    const selected = CHALLENGE_CASE_STATES.find(([state]) => state === requested);
    if (selected) challengeState(selected[1], selected[2], selected[3], selected[4])();
  },
};

export const catalogCases = [friendsCase, challengeCase, rowCase];

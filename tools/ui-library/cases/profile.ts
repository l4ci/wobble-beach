import { decl, INVITE_ROW_STATES } from './profile.decl';
import type { ReferralRow } from '@wobble/shared/protocol';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import { referralDate, referralRewardToast } from '../../../src/ui/screens/referral';
export { order } from './profile.decl';
import type { FixtureContext, LibraryCase, Mutable, StateExpectation } from '../types';
import { click, fastConfirm } from '../acts';
import { t } from '../../../src/i18n';
import { screenModel, type ScreenOptions } from '../screen-fixture';
import { cardRoot, PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';


// ---------------------------------------------------------------- Profile
async function mountProfileHandle(fixture: FixtureContext, tab: 'settings' | 'account' | 'invite', options: ScreenOptions = {}) {
  const [{ mountProfile }, model] = await Promise.all([import('../../../src/ui/screens/profile'), screenModel(fixture, { profile: true, ...options })]);
  const profile = mountProfile(cardRoot(), model.ctx);
  model.ctx.router.register(profile.def, profile.el);
  profile.show('step1', tab);
  return profile;
}
async function mountProfileScreen(fixture: FixtureContext, tab: 'settings' | 'account' | 'invite', options: ScreenOptions = {}): Promise<void> {
  await mountProfileHandle(fixture, tab, options);
}
const profileMeta = { group: 'Screens', owners: ['m-profile'], capabilities: 'Real profile factory, chips, tabs and confirm helper; the profile lives in the fixture session.' } as const;
const profileSources = [src('profile.ts', 'mountProfile / setProfileTab', '#m-profile [data-sec]'), { file: 'src/ui/components/confirm.ts', symbol: 'dangerLink / setupConfirm' }];
const profileObligations = ['The setup, tournament and paused origins of the profile screen and the floating profile widget are not shown here.'];

/** Runs the five-second delete countdown fast, so `ready` is reached without a five second load. */
const fastCountdown = (): Promise<void> => fastConfirm('#pf-del');

/** The mounted friend-requests case (#2326): its friends view (the fixture port returns it) and the board group's render. */
let friendRequests: { view: Mutable<FriendsView>; render(): void } | null = null;
/** The mounted show-status case (#2327), as `friendRequests`. */
let showStatus: { view: Mutable<FriendsView>; render(): void } | null = null;

// The leaderboard group (#1342): one case per variant of the fixture port, so every state has its own mount.
const boardSources = [...profileSources, { file: 'src/ui/contracts/board.ts', symbol: 'BoardView' }];
const boardObligations = [...profileObligations, 'The server round trips, the revert toast after a failed write and the publish rules are covered by tests/unit/app/board-entry.test.ts.'];
const VIS = '#pf-board-visrow #pf-board-vis[role=group][aria-labelledby="l-board-vis"]';
const pressed = (n: 1 | 2 | 3) => `${VIS} .chip:nth-child(${n})[aria-pressed="true"]`;
const boardCase = (id: string, title: string, description: string, expectations: StateExpectation[], mount: LibraryCase['mount']): LibraryCase =>
  ({ ...profileMeta, ...decl(id), title: `Profile · leaderboard · ${title}`, description: `${description} The fixture port mutates its own view and emits \`board.*\` events. ${NOTE}`, sources: boardSources, obligations: boardObligations, expectations, mount });
const boardMount = (board: NonNullable<ScreenOptions['board']> | undefined, account: ScreenOptions['account'] = 'signed-in') => (fixture: FixtureContext): Promise<void> =>
  mountProfileScreen(fixture, 'settings', { account, ...(board ? { board } : {}) });
const COUNTRY_LOCK = Date.UTC(2099, 0, 15, 12);
const chooseBoardProfile = (id: string): void => {
  const sel = document.querySelector<HTMLSelectElement>('#pf-board-profile')!;
  sel.value = id; sel.dispatchEvent(new Event('change'));
};
const boardCases: LibraryCase[] = [
  boardCase('profile-board', 'visible and picker', 'Signed-in account whose collection is in place: the board-profile picker lists both profiles with the board profile selected, and the visibility choice (#2325 T3) is on Public with its help popup.', [
    { state: 'board-visible', selector: `${pressed(1)}.on`, text: () => t('screens.profile.visibilityPublic'), absent: `${VIS}.locked` },
    { state: 'board-visible', selector: `${VIS} .chip:nth-child(3)[aria-pressed="false"]`, text: () => t('screens.profile.visibilityPrivate') },
    { state: 'board-visible', selector: '#l-board-vis', text: () => t('screens.profile.visibility') },
    { state: 'board-visible', selector: '#pf-board-help .helpbtn', attribute: ['aria-expanded', 'false'], absent: '#pf-board-hintrow' },
    { state: 'board-picker', selector: '#pf-board-profilerow #pf-board-profile option[value="p-ada"]:checked', absent: '#pf-board-profile option:nth-child(3)' },
    { state: 'board-picker', selector: '#pf-board-profile option[value="p-bo"]', text: 'Bo' },
    { state: 'board-help', selector: '#pf-board-help .helppanel:not([hidden])', text: () => t('screens.profile.visibilityHint'), act: () => click('#pf-board-help .helpbtn') },
  ], boardMount({ status: 'ready' })),
  // 'Allow friend requests' (#2326): the switch under the visibility, on by default, locked until the friends read names the value.
  boardCase('profile-friend-requests', 'allow friend requests', 'The switch "Allow friend requests" (#2326) under the visibility: on, off (nobody can send a request) and locked while the first friends read is pending. The fixture friends port emits `friends.setAllowRequests`.', [
    { state: 'requests-on', selector: '#pf-friendsrow:not([hidden]) #pf-friend-requests button.swt[role="switch"][aria-checked="true"][aria-labelledby="l-friend-requests"]:not(:disabled)', also: '#l-friend-requests' },
    { state: 'requests-on', selector: '#l-friend-requests', text: () => t('screens.profile.allowRequests') },
    { state: 'requests-off', selector: '#pf-friend-requests button.swt[aria-checked="false"]', act: () => click('#pf-friend-requests button.swt'), also: '#l-friend-requests' },
    { state: 'requests-locked', selector: '#pf-friend-requests button.swt[aria-checked="true"]:disabled', also: '#l-friend-requests', act: () => {
      if (!friendRequests) throw new Error('No friend-requests case is mounted');
      Object.assign(friendRequests.view, { status: 'loading', reply: null }); friendRequests.render();
    } },
  ], async fixture => {
    const view: Mutable<FriendsView> = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true }, pending: [] };
    const profile = await mountProfileHandle(fixture, 'settings', { account: 'signed-in', board: { status: 'ready' }, friends: view });
    friendRequests = { view, render: () => profile.renderBoard() };
  }),
  // 'Show my status to friends' (#2327): the switch under 'Allow friend requests', on by default; off, friends see the player offline.
  boardCase('profile-show-status', 'show my status', 'The switch "Show my status to friends" (#2327) under "Allow friend requests": on, off (every friend sees the player as offline) and locked while the first friends read is pending. The fixture friends port emits `friends.setShowStatus`.', [
    { state: 'status-on', selector: '#pf-friendsrow + #pf-statusrow:not([hidden]) #pf-show-status button.swt[role="switch"][aria-checked="true"][aria-labelledby="l-show-status"]:not(:disabled)', also: '#l-show-status' },
    { state: 'status-on', selector: '#l-show-status', text: () => t('screens.profile.showStatus') },
    { state: 'status-off', selector: '#pf-show-status button.swt[aria-checked="false"]', act: () => click('#pf-show-status button.swt'), also: '#l-show-status' },
    { state: 'status-locked', selector: '#pf-show-status button.swt[aria-checked="true"]:disabled', also: '#l-show-status', act: () => {
      if (!showStatus) throw new Error('No show-status case is mounted');
      Object.assign(showStatus.view, { status: 'loading', reply: null }); showStatus.render();
    } },
  ], async fixture => {
    const view: Mutable<FriendsView> = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [] };
    const profile = await mountProfileHandle(fixture, 'settings', { account: 'signed-in', board: { status: 'ready' }, friends: view });
    showStatus = { view, render: () => profile.renderBoard() };
  }),
  boardCase('profile-board-hidden', 'private', 'The server says the profile is Private (#2325 T3, the former "Hide me"): the Private chip is selected.', [
    { state: 'board-hidden', selector: `${pressed(3)}.on`, text: () => t('screens.profile.visibilityPrivate'), absent: `${VIS}.locked` },
  ], boardMount({ status: 'ready', visibility: 'private' })),
  boardCase('profile-board-loading', 'loading', 'The first read is pending: the visibility chips are locked and the picker is disabled.', [
    { state: 'board-loading', selector: `${VIS}.locked` }, { state: 'board-loading', selector: '#pf-board-profile:disabled' },
  ], boardMount({ status: 'loading' })),
  boardCase('profile-board-error', 'error', 'The last request failed: the controls stay disabled until the next sync succeeds.', [
    { state: 'board-error', selector: `${VIS}.locked` },
  ], boardMount({ status: 'error' })),
  boardCase('profile-board-signed-out', 'signed out', 'A guest, or an account whose collection is not in place yet: no leaderboard group at all.', [
    { state: 'board-signed-out', selector: '#pf-pane-settings #pf-name', absent: '#pf-board-visrow:not([hidden])' },
    { state: 'board-signed-out', selector: '#pf-board-headrow[hidden]' },
  ], boardMount({ status: 'off' })),
  // #1699: after the first ranked duel the board country changes at most once in 30 days; the fixture's lock ends on a fixed date.
  boardCase('profile-board-country-locked', 'country locked', 'The server locks a change of the board country: the country select of the board profile is disabled with a note naming the date, and choosing a board profile of another country (Bo, AT) is refused with a toast naming it.', [
    { state: 'country-locked', selector: '#pf-country-lock:not([hidden])', text: () => t('screens.profile.countryLocked', { date: referralDate(COUNTRY_LOCK) }) },
    { state: 'country-locked', selector: '#pf-country:disabled[aria-describedby="pf-country-lock"]' },
    { state: 'country-locked-toast', selector: '#toast.show .toast-item', text: () => t('screens.profile.countryLocked', { date: referralDate(COUNTRY_LOCK) }), act: () => chooseBoardProfile('p-bo') },
  ], boardMount({ status: 'ready', countryChangeAt: COUNTRY_LOCK })),
  // #1334: the header names the leaderboard rank while the board profile is listed.
  { ...profileMeta, ...decl('profile-rank'), title: 'Profile · header with leaderboard rank', sources: [...profileSources, { file: 'src/ui/contracts/leaderboard.ts', symbol: 'LeaderboardView' }],
    description: `The account is listed at rank 12 and the open profile is its board profile: the header shows the rank under the name as a button into the leaderboard (a click emits \`leaderboard.open\` with the opener \`profile\`); \`focus\` shows its keyboard focus ring. ${NOTE}`,
    obligations: [...profileObligations, 'Which profile carries the rank (only the board profile, only while listed) is covered by tests/unit/ui/profile-header.test.ts; the click and Back to the profile by tests/unit/ui/profile-navigation.test.ts and tests/unit/app/screen-routes.test.ts.'],
     expectations: [
      { state: 'default', selector: '#pf-head .meta button#pf-rank.pf-rank[type="button"]', text: () => t('screens.profile.rank', { rank: 12 }) },
      { state: 'focus', selector: '#pf-head #pf-rank', focused: true, act: () => { document.getElementById('menu')?.classList.add('kb'); document.getElementById('pf-rank')!.focus(); } },
    ],
    mount: fixture => mountProfileScreen(fixture, 'settings', { account: 'signed-in', board: { status: 'ready' }, leaderboard: { status: 'ready', reply: {
      top: [], asOf: 0, activeDays: 30, regional: [], me: { state: 'listed', row: { rank: 12, name: 'Ada', country: 'DE', rating: 1500, games: 30, provisional: false, you: true } },
    } } }) },
  // #1699: an inactive player has no rank; the same button says why and how to return.
  { ...profileMeta, ...decl('profile-rank-inactive'), title: 'Profile · header of an inactive player', sources: [...profileSources, { file: 'src/ui/contracts/leaderboard.ts', symbol: 'LeaderboardView' }],
    description: `No ranked duel in the last 30 days: the header shows no rank but the reason and how to return, wrapping under the name, on the same button into the leaderboard. ${NOTE}`,
    obligations: [...profileObligations, 'Which profile carries the line (only the board profile) is covered by tests/unit/ui/profile-header.test.ts.'],
    expectations: [
      { state: 'inactive', selector: '#pf-head .meta button#pf-rank.pf-rank[type="button"]', text: () => t('screens.profile.rankInactive') },
      { state: 'inactive', selector: '#pf-head .meta button#pf-rank', attribute: ['title', () => t('screens.leaderboard.meInactive', { days: 30 })] },
    ],
    mount: fixture => mountProfileScreen(fixture, 'settings', { account: 'signed-in', board: { status: 'ready' }, leaderboard: { status: 'ready', reply: {
      top: [], asOf: 0, activeDays: 30, regional: [], me: { state: 'inactive', rating: 1500, games: 30, provisional: false, hidden: false },
    } } }) },
];

// Invite friends (#1703): the invite tab next to Konto. The port is a fixed view; Retry emits `referrals.refresh`.
const INVITE_CODE = 'K7MQ2XRA', INVITE_LINK = `https://wobble-beach.gg/?ref=${INVITE_CODE}`;
/** Fixed invitation days (noon UTC), so the shown date does not depend on the run. */
const inviteDay = (day: number): number => Date.UTC(2026, 10, day, 12);
const INVITE_ROWS: Record<typeof INVITE_ROW_STATES[number], ReferralRow> = {
  'progress-0': { name: 'Mika', invitedAt: inviteDay(28), games: 0, needed: 3, paid: false },
  'progress-1': { name: 'Jo', invitedAt: inviteDay(27), games: 1, needed: 3, paid: false },
  'progress-2': { name: 'Sandkönigin Lotte', invitedAt: inviteDay(26), games: 2, needed: 3, paid: false },
  'progress-3': { name: 'Ben', invitedAt: inviteDay(25), games: 3, needed: 3, paid: false },
  paid: { name: 'Pia', invitedAt: inviteDay(20), games: 3, needed: 3, paid: true },
  'deleted-name': { name: null, invitedAt: inviteDay(18), games: 3, needed: 3, paid: true },
};
const inviteView = (rows: readonly ReferralRow[], status: ReferralView['status'] = 'ready'): ReferralView =>
  ({ status, reply: status === 'ready' ? { code: INVITE_CODE, link: INVITE_LINK, unseen: 0, rows: [...rows] } : null });
const inviteSources = [...profileSources, src('referral.ts', 'mountReferralTab / referralBody', '#pf-invite'), { file: 'src/ui/contracts/referral.ts', symbol: 'ReferralView' }];
const inviteObligations = [...profileObligations, 'The reads, the reset on an account change and the reward announcement are covered by tests/unit/app/referral-ui.test.ts; the route `/profile/invite` by tests/unit/app/screen-routes.test.ts. Copy and Share hit the denied clipboard of the frame.'];
const inviteCase = (id: string, title: string, description: string, expectations: StateExpectation[], mount: LibraryCase['mount']): LibraryCase =>
  ({ ...profileMeta, ...decl(id), title: `Profile · Invite friends · ${title}`, description: `${description} ${NOTE}`, sources: inviteSources, obligations: inviteObligations, expectations, mount });
const inviteMount = (view: ReferralView, options: ScreenOptions = {}) => async (fixture: FixtureContext): Promise<void> => {
  await mountProfileScreen(fixture, 'invite', { account: 'signed-in', referral: view, ...options });
};
const inviteRow = (state: typeof INVITE_ROW_STATES[number]): string => `#pf-invite .ref-list .ref-row:nth-child(${INVITE_ROW_STATES.indexOf(state) + 1})`;
const inviteCases: LibraryCase[] = [
  inviteCase('profile-invite', 'empty', 'A signed-in account outside Purist gets the third tab "Invite friends". It shows the own link with Copy and Share; the bare code is only a label, there is no field to enter one. Nobody has joined yet.', [
    { state: 'tab-visible', selector: '#pf-tabs:not([hidden]) #pf-tab-invite[aria-selected=true]', text: () => t('referral.tab') },
    { state: 'tab-visible', selector: '.sect[data-sec="invite"]:not([hidden]) #ref-intro', absent: '#pf-delgrp:not([style*="display: none"])' },
    { state: 'link', selector: '#ref-link:not([hidden]) #ref-link-value', text: INVITE_LINK, absent: '#pf-invite input' },
    { state: 'link', selector: '#ref-code', text: () => t('referral.code', { code: INVITE_CODE }) },
    { state: 'link', selector: '#ref-copy', text: () => t('referral.copy') },
    { state: 'link', selector: '#ref-share', text: () => t('referral.share') },
    { state: 'empty', selector: '#pf-invite .ref-empty', text: () => t('referral.empty'), absent: '#pf-invite .ref-row' },
    { state: 'empty', selector: '#pf-invite .empty-state > .empty-icon[aria-hidden="true"] svg' },
  ], inviteMount(inviteView([]))),
  inviteCase('profile-invite-rows', 'invited players', 'One row per invited player: the name (no number tag), the invitation day, the matches as "n of 3" and the paid state. A player without a name (deleted account or no board name) gets a neutral label.', [
    ...INVITE_ROW_STATES.filter(s => s.startsWith('progress-')).flatMap((state, games): StateExpectation[] => [
      { state, selector: `${inviteRow(state)} .ref-games`, text: () => t('referral.games', { games, needed: 3 }) },
      { state, selector: `${inviteRow(state)}:not(.paid) .ref-state`, text: () => t('referral.open') },
    ]),
    { state: 'progress-2', selector: `${inviteRow('progress-2')} .ref-date`, text: () => t('referral.invited', { date: referralDate(inviteDay(26)) }) },
    { state: 'paid', selector: `${inviteRow('paid')}.paid .ref-state`, text: () => t('referral.paid') },
    { state: 'paid', selector: `${inviteRow('paid')} .ref-name`, text: 'Pia' },
    { state: 'deleted-name', selector: `${inviteRow('deleted-name')} .ref-name.ref-unnamed`, text: () => t('referral.unnamed') },
  ], inviteMount(inviteView(INVITE_ROW_STATES.map(s => INVITE_ROWS[s])))),
  inviteCase('profile-invite-loading', 'loading', 'The first read is in flight: a status line and no link yet.', [
    { state: 'loading', selector: '#pf-invite .ref-status', text: () => t('referral.loading'), absent: '#ref-link:not([hidden])' },
  ], inviteMount(inviteView([], 'loading'))),
  inviteCase('profile-invite-error', 'error', 'The read failed: the error line with a Retry button (it emits `referrals.refresh`).', [
    { state: 'error', selector: '#pf-invite .ref-status', text: () => t('referral.error') },
    { state: 'error', selector: '#pf-invite #ref-retry', text: () => t('referral.retry') },
  ], inviteMount(inviteView([], 'error'))),
  inviteCase('profile-invite-signed-out', 'signed out', 'A guest has no invite tab; asking for it lands on the profile settings.', [
    { state: 'signed-out', selector: '#pf-tab-settings[aria-selected=true]', absent: '#pf-tab-invite' },
  ], inviteMount(inviteView([]), { account: 'signed-out' })),
  inviteCase('profile-invite-purist', 'Purist', 'Purist hides the invite tab, like the rest of the economy; asking for it lands on the profile settings.', [
    { state: 'purist', selector: '#pf-tab-settings[aria-selected=true]', absent: '#pf-tab-invite' },
  ], inviteMount(inviteView([]), { purist: true })),
  inviteCase('profile-invite-toast', 'reward toast', 'At the next signed-in visit after a payout, a toast says how many invitations paid gold; its View button opens the invite tab (the app opens it only in an idle menu), its × only closes it (#2646). Purist suppresses the toast.', [
    { state: 'reward', selector: '#toast.show .achtoast .tt', text: () => t('referral.toast') },
    { state: 'reward', selector: '#toast.show .achtoast .ts', text: () => t('referral.toastSub', { n: 5 }) },
    { state: 'opens-tab', selector: '#pf-tab-invite[aria-selected=true]', absent: '#toast .toast-item', act: () => click('#toast .toast-action') },
    { state: 'closed-in-place', selector: '#pf-tab-settings[aria-selected=true]', absent: '#toast .toast-item', act: () => click('#toast button.toast-close') },
  ], async fixture => {
    const { toast } = await import('../../../src/ui/components/toast');
    const profile = await mountProfileHandle(fixture, 'settings', { account: 'signed-in', referral: inviteView([INVITE_ROWS.paid]) });
    toast(referralRewardToast(5, () => { fixture.emit({ name: 'referrals.open' }); profile.reopen('invite'); }, () => true));
  }),
];

export const profile: LibraryCase[] = [
  {
    ...profileMeta, ...decl('profile-settings'), title: 'Profile · settings', description: `Name, colour and country editing with the delete link on the left; stats open from the main menu, not here. Without the account service there is no tab row. ${NOTE}`, sources: profileSources, obligations: profileObligations,
     expectations: [
      { state: 'next-milestone', selector: '#pf-head .xpline.milestone .milestone-reward' },
      { state: 'settings', selector: '.sect[data-sec="settings"]:not([hidden]) #pf-name' }, { state: 'settings', selector: '#pf-flag .flag-icon img[aria-hidden="true"]' }, { state: 'tabs-hidden', selector: '#pf-tabs[hidden]' },
      { state: 'delete-group', selector: '#pf-delgrp:not([style*="display: none"]) #pf-del' },
      { state: 'delete-left', selector: '#m-profile .actions > #pf-delgrp.left:first-child #pf-del', absent: '#pf-stats-open' },
    ], mount: fixture => mountProfileScreen(fixture, 'settings', { xp: 1600 }),
  },
  ...boardCases,
  ...inviteCases,
  {
    ...profileMeta, ...decl('profile-tabs'), title: 'Profile · Profil / Konto tabs', description: `With the account service the tab row switches between the profile settings and the Konto tab; the Konto tab hides the delete link. ${NOTE}`, sources: profileSources, obligations: profileObligations,
     expectations: [
      { state: 'tabs-visible', selector: '#pf-tabs:not([hidden]) #pf-tab-settings[aria-selected=true]' },
      { state: 'tabs-visible', selector: '#pf-tabs #pf-tab-account', text: () => t('account.title') },
      { state: 'settings', selector: '.sect[data-sec="settings"]:not([hidden]) #pf-name', absent: '.sect[data-sec="account"]:not([hidden])' },
      { state: 'account', selector: '.sect[data-sec="account"]:not([hidden]) #account-identity', act: () => click('#pf-tab-account') },
      { state: 'account', selector: '#pf-tab-account[aria-selected=true]', absent: '#pf-delgrp:not([style*="display: none"])' },
    ], mount: fixture => mountProfileScreen(fixture, 'settings', { account: 'signed-out' }),
  },
  {
    ...profileMeta, ...decl('profile-purist'), title: 'Profile · Purist', description: `Purist drops the level header; like every profile it has no stats button. ${NOTE}`, sources: profileSources, obligations: profileObligations,
     expectations: [
      { state: 'no-level-head', selector: '#pf-head[style*="display: none"]', absent: '#pf-head .xpline.milestone' },
      { state: 'no-stats-button', selector: '#pf-delgrp #pf-del', absent: '#pf-stats-open' },
    ], mount: fixture => mountProfileScreen(fixture, 'settings', { purist: true }),
  },
  {
    ...profileMeta, ...decl('profile-delete-confirm'), title: 'Profile · delete confirmation', sources: profileSources, obligations: [...profileObligations, 'The real five second countdown is exercised by t3.spec.ts; state verification fast-forwards the interval 50x.'],
    description: `Destructive confirmation (dangerLink): idle link, armed box (final button disabled), ready (countdown over) and cancelled. ${NOTE}`,
     expectations: [
      { state: 'idle', selector: '#pf-del.dz:not([hidden])', absent: '#pf-del-box:not([hidden])' },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-go:disabled', act: () => click('#pf-del') },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-cancel' },
      { state: 'ready', selector: '#pf-del-box:not([hidden]) #pf-del-go:not(:disabled)', act: async () => { click('#pf-del-cancel'); await fastCountdown(); } },
      { state: 'cancelled', selector: '#pf-del:not([hidden])', absent: '#pf-del-box:not([hidden])', act: () => click('#pf-del-cancel') },
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
  },
];

export const profileCases: LibraryCase[] = profile;

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = profileCases;

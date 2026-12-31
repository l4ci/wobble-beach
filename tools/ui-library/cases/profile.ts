import { decl, INVITE_ROW_STATES } from './profile.decl';
import type { ReferralRow } from '@wobble/shared/protocol';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import { referralRewardToast } from '../../../src/ui/components/referral-offer';
import { referralDate } from '../../../src/ui/labels';
export { order } from './profile.decl';
import type { FixtureContext, LibraryCase, Mutable, StateExpectation } from '../types';
import { click, fastConfirm } from '../acts';
import { t } from '../../../src/i18n';
import { screenModel, type ScreenOptions } from '../screen-fixture';
import { cardRoot, mountHomeMenu, PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';


// ---------------------------------------------------------------- Editor
async function mountEditor(fixture: FixtureContext, options: ScreenOptions = {}): Promise<void> {
  const [{ mountProfile }, model] = await Promise.all([import('../../../src/ui/screens/profile'), screenModel(fixture, { profile: true, ...options })]);
  const profile = mountProfile(cardRoot(), model.ctx);
  model.ctx.router.register(profile.def, profile.el);
  profile.show('card');
}
const editorMeta = { group: 'Screens', owners: ['m-profile'], capabilities: 'Real profile editor, wobble renderer and confirm helper; the profile lives in the fixture session.' } as const;
const editorSources = [src('profile.ts', 'mountProfile', '#m-profile'), { file: 'src/ui/components/profile-form.ts', symbol: 'profileFormHtml / mountProfileFace', selector: '.pform' }, { file: 'src/ui/components/confirm.ts', symbol: 'dangerAsk / setupConfirm' }];
const editorObligations = ['Where Done and the X lead for each opener is covered by tests/unit/ui/profile-navigation.test.ts.'];

/** Runs the five-second delete countdown fast, so `ready` is reached without a five second load. */
const fastCountdown = (): Promise<void> => fastConfirm('#pf-del');

// ---------------------------------------------------------------- Who sees the player (Account window)
type AccountWindow = { show(section?: 'visibility'): void; render(): void };
async function mountAccountWindow(fixture: FixtureContext, options: ScreenOptions): Promise<AccountWindow> {
  const [{ mountAccount }, model] = await Promise.all([import('../../../src/ui/screens/account'), screenModel(fixture, { profile: true, account: 'signed-in', ...options })]);
  const account = mountAccount(cardRoot(), model.ctx);
  model.ctx.router.register(account.def, account.el);
  account.show('visibility');
  return account;
}
/** The mounted friend-requests case (#2326): its friends view (the fixture port returns it) and the window's render. */
let friendRequests: { view: Mutable<FriendsView>; render(): void } | null = null;
/** The mounted show-status case (#2327), as `friendRequests`. */
let showStatus: { view: Mutable<FriendsView>; render(): void } | null = null;

// The visibility group (#1342, #2888): one case per variant of the fixture port, so every state has its own mount.
const VIS = '#account-shown:not([hidden]) #account-vis[role=group][aria-labelledby="l-account-vis"]';
const pressed = (n: 1 | 2 | 3) => `${VIS} .strip-opt:nth-child(${n})[aria-pressed="true"]`;
const boardCase = (id: string, title: string, description: string, expectations: StateExpectation[], mount: LibraryCase['mount']): LibraryCase =>
  ({ ...decl(id), group: 'Screens', owners: ['m-account'], capabilities: 'Real Account window, visibility chips and switches over fixture ports.', title: `Account · who sees me · ${title}`, description: `${description} The fixture port mutates its own view and emits \`board.*\` events. ${NOTE}`,
    sources: [{ file: 'src/ui/components/profile-visibility.ts', symbol: 'mountProfileVisibility', selector: '#account-shown' }, { file: 'src/ui/contracts/board.ts', symbol: 'BoardView' }],
    obligations: ['The server round trips, the revert toast after a failed write and the publish rules are covered by tests/unit/app/board-entry.test.ts.'], expectations, mount });
const boardMount = (board: NonNullable<ScreenOptions['board']>) => async (fixture: FixtureContext): Promise<void> => { await mountAccountWindow(fixture, { board }); };
const COUNTRY_LOCK = Date.UTC(2099, 0, 15, 12);
const chooseBoardProfile = (id: string): void => {
  const sel = document.querySelector<HTMLSelectElement>('#account-profile')!;
  sel.value = id; sel.dispatchEvent(new Event('change'));
};
const boardCases: LibraryCase[] = [
  boardCase('profile-board', 'visible and picker', 'Signed-in account whose collection is in place: the visibility (#2325 T3) is on Everyone with the line that says what it means, and the picker lists both profiles with the shown one selected.', [
    { state: 'board-visible', selector: pressed(1), text: () => t('screens.profile.visibilityPublic'), absent: `${VIS}.locked` },
    { state: 'board-visible', selector: `${VIS} .strip-opt:nth-child(3)[aria-pressed="false"]`, text: () => t('screens.profile.visibilityPrivate') },
    { state: 'board-visible', selector: '#l-account-vis', text: () => t('account.visibility.title') },
    { state: 'board-visible', selector: '#account-vis-note', text: () => t('account.visibility.listed') },
    { state: 'board-picker', selector: '#account-profilerow:not([hidden]) #account-profile option[value="p-ada"]:checked', absent: '#account-profile option:nth-child(3)' },
    { state: 'board-picker', selector: '#account-profile option[value="p-bo"]', text: 'Bo' },
  ], boardMount({ status: 'ready' })),
  boardCase('profile-friend-requests', 'allow friend requests', 'The switch "Allow friend requests" (#2326): on, off (nobody can send a request) and locked while the first friends read is pending. The fixture friends port emits `friends.setAllowRequests`.', [
    { state: 'requests-on', selector: '#account-requestsrow:not([hidden]) #account-requests button.swt[role="switch"][aria-checked="true"][aria-labelledby="l-friend-requests"]:not(:disabled)', also: '#l-friend-requests' },
    { state: 'requests-on', selector: '#l-friend-requests', text: () => t('screens.profile.allowRequests') },
    { state: 'requests-off', selector: '#account-requests button.swt[aria-checked="false"]', act: () => click('#account-requests button.swt'), also: '#l-friend-requests' },
    { state: 'requests-locked', selector: '#account-requests button.swt[aria-checked="true"]:disabled', also: '#l-friend-requests', act: () => {
      if (!friendRequests) throw new Error('No friend-requests case is mounted');
      Object.assign(friendRequests.view, { status: 'loading', reply: null }); friendRequests.render();
    } },
  ], async fixture => {
    const view: Mutable<FriendsView> = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true }, pending: [] };
    const account = await mountAccountWindow(fixture, { board: { status: 'ready' }, friends: view });
    friendRequests = { view, render: () => account.render() };
  }),
  boardCase('profile-show-status', 'show my status', 'The switch "Friends see when I am online" (#2327) under "Allow friend requests": on, off (every friend sees the player as offline) and locked while the first friends read is pending. The fixture friends port emits `friends.setShowStatus`.', [
    { state: 'status-on', selector: '#account-requestsrow + #account-onlinerow:not([hidden]) #account-online button.swt[role="switch"][aria-checked="true"][aria-labelledby="l-show-status"]:not(:disabled)', also: '#l-show-status' },
    { state: 'status-on', selector: '#l-show-status', text: () => t('screens.profile.showStatus') },
    { state: 'status-off', selector: '#account-online button.swt[aria-checked="false"]', act: () => click('#account-online button.swt'), also: '#l-show-status' },
    { state: 'status-locked', selector: '#account-online button.swt[aria-checked="true"]:disabled', also: '#l-show-status', act: () => {
      if (!showStatus) throw new Error('No show-status case is mounted');
      Object.assign(showStatus.view, { status: 'loading', reply: null }); showStatus.render();
    } },
  ], async fixture => {
    const view: Mutable<FriendsView> = { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true, showStatus: true }, pending: [] };
    const account = await mountAccountWindow(fixture, { board: { status: 'ready' }, friends: view });
    showStatus = { view, render: () => account.render() };
  }),
  boardCase('profile-board-hidden', 'private', 'The server says the profile is Private (#2325 T3): the Private chip is selected and the line says the player is not on the leaderboard.', [
    { state: 'board-hidden', selector: pressed(3), text: () => t('screens.profile.visibilityPrivate'), absent: `${VIS}.locked` },
    { state: 'board-hidden', selector: '#account-vis-note', text: () => t('account.visibility.unlisted') },
  ], boardMount({ status: 'ready', visibility: 'private' })),
  boardCase('profile-board-loading', 'loading', 'The first read is pending: the visibility chips are locked and the picker is disabled.', [
    { state: 'board-loading', selector: `${VIS}.locked` }, { state: 'board-loading', selector: '#account-profile:disabled' },
  ], boardMount({ status: 'loading' })),
  boardCase('profile-board-error', 'error', 'The last request failed: the controls stay disabled until the next sync succeeds.', [
    { state: 'board-error', selector: `${VIS}.locked` },
  ], boardMount({ status: 'error' })),
  boardCase('profile-board-signed-out', 'signed out', 'A guest, or an account whose collection is not in place yet: no visibility group at all.', [
    { state: 'board-signed-out', selector: '#m-account #account-shown[hidden]' },
  ], boardMount({ status: 'off' })),
  // #1699: after the first ranked duel the board country changes at most once in 30 days; the fixture's lock ends on a fixed date.
  boardCase('profile-board-country-refused', 'other country refused', 'The server locks a change of the board country: choosing a profile of another country (Bo, AT) is refused with a toast that names the date.', [
    { state: 'country-refused', selector: '#toast.show .toast-item', text: () => t('screens.profile.countryLocked', { date: referralDate(COUNTRY_LOCK) }), act: () => chooseBoardProfile('p-bo') },
  ], boardMount({ status: 'ready', countryChangeAt: COUNTRY_LOCK })),
];

// ---------------------------------------------------------------- Menu under the profile button
const OTHERS = [
  { id: 'p-bo', name: 'Bo', country: 'AT', color: 'Blau' }, { id: 'p-kim', name: 'Kim', country: 'KR', color: 'Pink' }, { id: 'p-lea', name: 'Lea', country: 'FR', color: 'Gelb' },
  { id: 'p-max', name: 'Maximiliane WWW', country: 'CH', color: 'Rot' }, { id: 'p-nia', name: 'Nia', country: 'GB', color: 'Lila' }, { id: 'p-ole', name: 'Ole', country: 'DK', color: 'Grün' },
  { id: 'p-pia', name: 'Pia', country: 'PL', color: 'Türkis' }, { id: 'p-rui', name: 'Rui', country: 'PT', color: 'Orange' }, { id: 'p-tom', name: 'Tom', country: 'IT', color: 'Blau' },
] as const;
const menuCase = (id: string, title: string, description: string, options: ScreenOptions, expectations: StateExpectation[]): LibraryCase => ({
  ...decl(id), group: 'Screens', owners: ['m-step1', 'm-profiles'], title: `Profile menu · ${title}`, description: `${description} ${NOTE}`,
  sources: [{ file: 'src/ui/components/profile-menu.ts', symbol: 'mountProfileMenu / profileMenuHtml', selector: '#m-profiles' }, { file: 'src/ui/components/account-line.ts', symbol: 'accountLine', selector: '#pm-account' }],
  capabilities: 'Real home screen, menu, popup rules and wobble renderer; a switch changes the fixture session.',
  obligations: ['The words for every account state are covered by tests/unit/ui/account-line.test.ts, the taps, the focus and the paused match by tests/unit/ui/profile-menu.test.ts.'], expectations,
  mount: async fixture => {
    const [{ updateProfileButton }, model] = await Promise.all([import('../../../src/ui/screens/profile'), screenModel(fixture, { profile: true, ...options })]);
    const { ctx } = model, home = mountHomeMenu(ctx);
    const pill = (): void => updateProfileButton(ctx.session.profile, options.purist ? null : 1450);
    // The app repaints the button on a switch (profile-service.ts `setActiveProfile`).
    const switchTo = ctx.profileActions.switchTo;
    Object.assign(ctx.profileActions, { refreshButton: pill, switchTo: (id: string) => { switchTo(id); pill(); } });
    ctx.router.show('m-step1'); pill(); home.render(); click('#m-profile1');
  },
});
const menuCases: LibraryCase[] = [
  menuCase('profile-menu', 'signed in', 'A tap on the profile button (#2888) opens the menu: the own profile with "View profile", the other profiles with their level, "New profile" and the account in words with one button. A tap on another profile switches to it and closes the menu.',
    { account: 'signed-in', otherProfiles: OTHERS.slice(0, 1) }, [
      { state: 'open', selector: '#m-profiles:not([hidden]) #pm-me', text: () => t('screens.profile.view'), focused: true },
      { state: 'open', selector: '#pm-me .pm-face canvas[data-ready]', also: '[data-pick="p-bo"] .pm-face canvas[data-ready]' },
      { state: 'open', selector: '#pm-new', role: 'button', text: () => t('screens.profile.new') },
      { state: 'open', selector: '#pm-account .pm-mark.ok', also: '#m-profile1.account-synced' },
      { state: 'open', selector: '#pm-account', text: () => t('account.status.synced') },
      { state: 'open', selector: '#pm-account .btn:not(.primary)', text: () => t('account.title') },
      { state: 'switched', selector: '#m-profile1', text: 'Bo', absent: '#m-profiles:not([hidden])', act: () => click('[data-pick="p-bo"]') },
    ]),
  menuCase('profile-menu-guest', 'guest', 'A guest: "Only on this device" and the yellow "Sign in".', { account: 'signed-out' }, [
    { state: 'guest', selector: '#pm-account .pm-mark.local' }, { state: 'guest', selector: '#pm-account .btn.primary', text: () => t('account.line.signin') },
  ]),
  menuCase('profile-menu-many', 'ten profiles', 'Ten profiles: the list scrolls, "New profile" and the account stay reachable, long names wrap.', { account: 'signed-in', otherProfiles: OTHERS }, [
    { state: 'many', selector: '.pm-list [data-pick="p-tom"]', also: '#pm-account' },
  ]),
  menuCase('profile-menu-warn', 'account needs the player', 'The save waits for a decision: the yellow mark in the menu and on the profile button.', { account: 'signed-in', saveStatus: 'conflict' }, [
    { state: 'warn', selector: '#pm-account .pm-mark.warn', also: '#m-profile1.account-warn' }, { state: 'warn', selector: '#pm-account', text: () => t('account.status.conflict') },
  ]),
  menuCase('profile-menu-off', 'save not in sync yet', 'The server wants a pause: a neutral mark, and no mark on the profile button.', { account: 'signed-in', saveStatus: 'rate-limited' }, [
    { state: 'off', selector: '#pm-account .pm-mark.off', absent: '#m-profile1:is(.account-synced, .account-warn)' },
  ]),
  menuCase('profile-menu-plain', 'Purist, no account service', 'Purist shows no level, and a build without accounts has no account line.', { purist: true, otherProfiles: OTHERS.slice(0, 1) }, [
    { state: 'plain', selector: '[data-pick="p-bo"]', absent: '#pm-account, [data-pick="p-bo"] small' },
  ]),
];

// ---------------------------------------------------------------- New profile
const newProfileCase: LibraryCase = {
  ...decl('profile-new'), group: 'Screens', owners: ['m-newprofile'], title: 'New profile', description: `A suggested name and country to change (#2888). Only Create makes the profile; the X leaves nothing behind. ${NOTE}`,
  sources: [src('new-profile.ts', 'mountNewProfile', '#m-newprofile'), { file: 'src/ui/components/profile-form.ts', symbol: 'profileFormHtml', selector: '.pform' }],
  capabilities: 'Real screen and wobble renderer; Create is emitted as an event.', obligations: ['Create during a paused match and the way back are covered by tests/unit/ui/new-profile.test.ts.'],
  expectations: [
    { state: 'draft', selector: '#np-create', role: 'button', text: () => t('screens.profile.create') },
    { state: 'draft', selector: '#np-name', also: '#np-face canvas[data-ready]' },
    { state: 'draft', selector: '#np-flag .flag-icon img[aria-hidden="true"]', also: '#np-country' },
    { state: 'rolled', selector: '#np-rnd', act: () => click('#np-rnd') },
  ],
  mount: async fixture => {
    const [{ mountNewProfile }, model] = await Promise.all([import('../../../src/ui/screens/new-profile'), screenModel(fixture, { profile: true })]);
    const screen = mountNewProfile(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'new.back' }) } });
    model.ctx.router.register(screen.def, screen.el); screen.open();
  },
};

// Invite friends (#1703, #3180): the Invite tab of the Friends screen. The port is a fixed view; Retry emits `referrals.refresh`.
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
const inviteSources = [src('friends.ts', 'mountFriends', '#fr-invite'), src('referral.ts', 'mountReferralTab / referralBody', '#fr-invite'), { file: 'src/ui/contracts/referral.ts', symbol: 'ReferralView' }];
const inviteObligations = ['The reads, the reset on an account change and the reward announcement are covered by tests/unit/app/referral-ui.test.ts; the route `/profile/invite` by tests/unit/app/screen-routes.test.ts. Copy and Share hit the denied clipboard of the frame.'];
const inviteCase = (id: string, title: string, description: string, expectations: StateExpectation[], mount: LibraryCase['mount']): LibraryCase =>
  ({ group: 'Screens', owners: ['m-friends'], capabilities: 'Real Friends screen and invite block over fixture ports.', ...decl(id), title: `Friends · Invite friends · ${title}`, description: `${description} ${NOTE}`, sources: inviteSources, obligations: inviteObligations, expectations, mount });
async function mountInvite(fixture: FixtureContext, view: ReferralView, options: ScreenOptions = {}): Promise<{ open(tab?: 'friends' | 'requests' | 'invite'): void }> {
  const [{ mountFriends }, model] = await Promise.all([import('../../../src/ui/screens/friends'), screenModel(fixture, {
    profile: true, account: 'signed-in', referral: view, friends: { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true }, pending: [] }, ...options })]);
  const friends = mountFriends(cardRoot(), { ...model.ctx, home: { to: () => fixture.emit({ name: 'friends.back' }) } });
  model.ctx.router.register(friends.def, friends.el); friends.open('invite');
  return friends;
}
const inviteMount = (view: ReferralView, options: ScreenOptions = {}) => async (fixture: FixtureContext): Promise<void> => { await mountInvite(fixture, view, options); };
const inviteRow = (state: typeof INVITE_ROW_STATES[number]): string => `#fr-invite .ref-list .ref-row:nth-child(${INVITE_ROW_STATES.indexOf(state) + 1})`;
const inviteCases: LibraryCase[] = [
  inviteCase('profile-invite', 'empty', 'A signed-in account outside Purist has the Invite tab. It shows the own link in a read-only field with Copy, the QR code button and, where the device can share, Share; the bare code is only a label, there is no field to enter one. Nobody has joined yet.', [
    { state: 'shown', selector: '#fr-invite:not([hidden]) #fr-ref-intro', text: () => t('referral.intro') },
    { state: 'link', selector: '#fr-ref-link:not([hidden]) #fr-ref-url-box', value: INVITE_LINK, absent: '#fr-invite input:not([readonly])' },
    { state: 'link', selector: '#fr-ref-code', text: () => t('referral.code', { code: INVITE_CODE }) },
    { state: 'link', selector: '#fr-ref-copy', text: () => t('online.status.copy') },
    { state: 'link', selector: '#fr-ref-qr-open', text: () => t('referral.qr') },
    { state: 'empty', selector: '#fr-invite .ref-empty', text: () => t('referral.empty'), absent: '#fr-invite .ref-row' },
    { state: 'empty', selector: '#fr-invite .empty-state > .empty-icon[aria-hidden="true"] svg' },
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
    { state: 'loading', selector: '#fr-invite .ref-status', text: () => t('referral.loading'), absent: '#fr-ref-link:not([hidden])' },
  ], inviteMount(inviteView([], 'loading'))),
  inviteCase('profile-invite-error', 'error', 'The read failed: the error line with a Retry button (it emits `referrals.refresh`).', [
    { state: 'error', selector: '#fr-invite .ref-status', text: () => t('referral.error') },
    { state: 'error', selector: '#fr-invite #fr-ref-retry', text: () => t('referral.retry') },
  ], inviteMount(inviteView([], 'error'))),
  inviteCase('profile-invite-signed-out', 'signed out', 'A guest sees the friends pitch and no invite.', [
    { state: 'signed-out', selector: '#m-friends .fr-pitch', absent: '#fr-invite:not([hidden])' },
  ], inviteMount(inviteView([]), { account: 'signed-out', friends: { status: 'off', reply: null, pending: [] } })),
  inviteCase('profile-invite-purist', 'Purist', 'Purist hides the invite, like the rest of the economy.', [
    { state: 'purist', selector: '#fr-body .fr-status', absent: '#fr-invite:not([hidden]), #fr-tab-invite' },
  ], inviteMount(inviteView([]), { purist: true })),
  inviteCase('profile-invite-toast', 'reward toast', 'At the next signed-in visit after a payout, a toast says how many invitations paid gold; its View button opens the Friends screen (the app opens it only in an idle menu); its × only closes it (#2646, states action-closed and action-merged-closed of feedback-toast). Purist suppresses the toast.', [
    { state: 'reward', selector: '#toast.show .achtoast .tt', text: () => t('referral.toast') },
    { state: 'reward', selector: '#toast.show .achtoast .ts', text: () => t('referral.toastSub', { n: 5 }) },
    { state: 'opens-friends', selector: '#fr-tab-invite[aria-selected=true]', absent: '#toast .toast-item', act: () => click('#toast .toast-action') },
  ], async fixture => {
    const { toast } = await import('../../../src/ui/components/toast');
    const friends = await mountInvite(fixture, inviteView([INVITE_ROWS.paid]));
    toast(referralRewardToast(5, () => { fixture.emit({ name: 'referrals.open' }); friends.open('invite'); }, () => true));
  }),
];

export const profile: LibraryCase[] = [
  ...menuCases, newProfileCase,
  {
    ...editorMeta, ...decl('profile-settings'), title: 'Profile · edit', description: `The profile itself (#2888): name, country and delete, saved at once. No tabs for profiles, account or invites. ${NOTE}`, sources: editorSources, obligations: editorObligations,
    expectations: [
      { state: 'settings', selector: '#m-profile #pf-name', also: '#pf-face canvas[data-ready]', absent: '#m-profile [role="tab"]' }, { state: 'settings', selector: '#pf-flag .flag-icon img[aria-hidden="true"]' },
      { state: 'settings', selector: '#pf-done', role: 'button', text: () => t('screens.profile.done') },
      { state: 'delete-group', selector: '#m-profile .actions > #pf-delgrp.left:first-child #pf-del' },
    ], mount: fixture => mountEditor(fixture),
  },
  {
    ...editorMeta, ...decl('profile-board-country-locked'), title: 'Profile · edit · country locked', description: `The server locks a change of the board country (#1699): the country select of the shown profile is disabled with a note naming the date. ${NOTE}`, sources: editorSources, obligations: editorObligations,
    expectations: [
      { state: 'country-locked', selector: '#pf-country-lock:not([hidden])', text: () => t('screens.profile.countryLocked', { date: referralDate(COUNTRY_LOCK) }) },
      { state: 'country-locked', selector: '#pf-country:disabled[aria-describedby="pf-country-lock"]' },
    ], mount: fixture => mountEditor(fixture, { account: 'signed-in', board: { status: 'ready', countryChangeAt: COUNTRY_LOCK } }),
  },
  ...boardCases,
  ...inviteCases,
  {
    ...editorMeta, ...decl('profile-delete-confirm'), title: 'Profile · delete confirmation', sources: editorSources, obligations: [...editorObligations, 'The real five second countdown is exercised by t3.spec.ts; state verification fast-forwards the interval 50x.'],
    description: `Destructive confirmation (dangerAsk): idle button, armed box (final button disabled), ready (countdown over) and cancelled. ${NOTE}`,
     expectations: [
      { state: 'idle', selector: '#pf-del.danger:not([hidden])', absent: '#pf-del-box:not([hidden])' },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-go:disabled', act: () => click('#pf-del') },
      { state: 'armed', selector: '#pf-del-box:not([hidden]) #pf-del-cancel' },
      { state: 'ready', selector: '#pf-del-box:not([hidden]) #pf-del-go:not(:disabled)', act: async () => { click('#pf-del-cancel'); await fastCountdown(); } },
      { state: 'cancelled', selector: '#pf-del:not([hidden])', absent: '#pf-del-box:not([hidden])', act: () => click('#pf-del-cancel') },
    ], mount: fixture => mountEditor(fixture),
  },
];

export const profileCases: LibraryCase[] = profile;

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = profileCases;

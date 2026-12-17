import { thresholdFor } from '../../../src/profile/level';
import { inertCloud } from '../cloud-fixture';
import { decl, INVITE_ROW_STATES, ITEM_BAR_CONTENTS, ITEM_BAR_SHOWCASE_STATES, ITEM_BAR_WARDROBE_STATES } from './profile.decl';
import type { ReferralRow } from '@wobble/shared/protocol';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import { referralDate, referralRewardToast } from '../../../src/ui/screens/referral';
import { itemLabel } from '../../../src/ui/item-label';
import type { InventoryTab } from '../../../src/ui/contracts/inventory';
import type { InventoryHandle } from '../../../src/ui/screens/inventory';
export { order } from './profile.decl';
import type { FixtureContext, LibraryCase, Mutable, StateExpectation } from '../types';
import { click, fastConfirm } from '../acts';
import { t } from '../../../src/i18n';
import { COLOR_NAMES } from '../../../src/data/colors';
import { colorTierState } from '../obligations';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { economyPorts, screenModel, type ScreenOptions } from '../screen-fixture';
import { cardRoot, mountHomeMenu, PORTS_NOTE as NOTE, screenSrc as src } from '../case-setup';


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
  inviteCase('profile-invite-toast', 'reward toast', 'At the next signed-in visit after a payout, a toast says how many invitations paid gold; a tap opens the invite tab (the app opens it only in an idle menu). Purist suppresses the toast.', [
    { state: 'reward', selector: '#toast.show .achtoast .tt', text: () => t('referral.toast') },
    { state: 'reward', selector: '#toast.show .achtoast .ts', text: () => t('referral.toastSub', { n: 5 }) },
    { state: 'opens-tab', selector: '#pf-tab-invite[aria-selected=true]', absent: '#toast .toast-item', act: () => click('#toast .toast-item') },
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

// ---------------------------------------------------------------- Wardrobe
const invSources = [src('inventory.ts', 'mountInventory', '#m-inventory'), src('inventory-model.ts', 'inventoryView'), { file: 'src/profile/shop.ts', symbol: 'buyStatus' }, { file: 'src/ui/item-foot.ts', symbol: 'itemFootView' }];
const invMeta = { group: 'Screens', owners: ['m-inventory'], sources: invSources, capabilities: 'Real inventory factory, item/ball thumbnails and buy bar; owned items and gold live in the fixture profile. Compare the phone (390×844), tablet portrait (768×1024) and desktop landscape (1280×800) viewport presets to inspect item and colour sizing.' } as const;
/** New uses the same wardrobe grid and bar; these ports run the canonical local purchase and equipment functions. */
const wardrobeNew: LibraryCase = {
  ...invMeta, ...decl('wardrobe-new'), title: 'Wardrobe · New · owned and unowned',
  description: `The latest release in the wardrobe: an owned shell necklace beside locked items, with the shared try-on, Buy and Wear controls. Inspect at desktop (1280×800) and phone (390×844) widths. ${NOTE}`,
  obligations: ['The menu figure is outside this frame. Gold-chip navigation and saved equipment are checked in the built game.'],
  expectations: [
    { state: 'new-first', selector: '#inv-cats > [data-chip="featured"]:first-child[aria-selected="true"]', text: () => t('screens.shop.new') },
    { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="shellnecklace"])' },
    { state: 'locked', selector: '#inv-grid .inv-tile.locked:has([data-part="sellerhat"])' },
    { state: 'preview', selector: '#inv-buy:not(:disabled)', text: () => t('screens.shop.buy'), act: () => click('#inv-grid [data-part="sellerhat"]') },
    { state: 'bought', selector: '#inv-grid .inv-tile.on:not(.locked):has([data-part="sellerhat"])', act: () => {
      if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="sellerhat"])')) {
        if (!document.querySelector('#inv-grid .inv-tile.locked.on:has([data-part="sellerhat"])')) click('#inv-grid [data-part="sellerhat"]');
        click('#inv-buy');
      }
    } },
    { state: 'worn', selector: '#inv-grid .inv-tile.on:has([data-part="shellnecklace"])', act: () => { click('#inv-grid [data-part="shellnecklace"]'); click('#inv-buy'); } },
  ],
  async mount(fixture) {
    const [{ mountInventory }, { equip }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'shellnecklace'], skinParts: [], gold: 500 }),
    ]);
    const p = model.ctx.session.profile!;
    const screen = mountInventory(cardRoot(), { ...model.ctx,
      profileActions: { ...model.ctx.profileActions, equip(id) { p.skin = equip(p, id); fixture.emit({ name: 'profile.equip', value: id }); } },
    });
    model.ctx.router.register(screen.def, screen.el);
    screen.show({ tab: 'featured' });
  },
};
/** Safe ports over the actual wardrobe, purchase rules and set/equipment model. */
async function mountWardrobeShowcase(fixture: FixtureContext, options: { skinParts?: readonly string[]; newUpTo?: string; select?: string; live?: { mode: 'live' | 'offline'; busy?: boolean }; seasons: readonly import('../../../src/data/seasons').SeasonId[]; tab: InventoryTab; owned?: readonly string[]; gold?: number; xp?: number }): Promise<void> {
  const [{ mountInventory }, { equip, equipBall }, { colorOfItem }, model] = await Promise.all([
    import('../../../src/ui/screens/inventory'), import('../../../src/profile/inventory'), import('../../../src/data/items'),
    screenModel(fixture, { profile: true, inventory: ['bumps', ...options.owned ?? []], skinParts: options.skinParts ?? [], gold: options.gold ?? 1000, xp: options.xp ?? thresholdFor(30) }),
  ]);
  const p = model.ctx.session.profile!, stats = model.ctx.session.stats[p.id];
  // The default buy and set ports read the seasons from the model's query.
  Object.assign(model.ctx.query, { itemSeasons: () => options.seasons, itemSeasonRemaining: () => 3 * 86400000 + 4 * 3600000 + 12 * 60000 + 9000 });
  const { live } = options;
  const screen = mountInventory(cardRoot(), { ...model.ctx,
    ...options.newUpTo ? { newUpTo: options.newUpTo } : {},
    ...live ? { cloud: { ...(model.ctx.cloud ?? inertCloud()), economy: economyPorts(model.ctx.session, { shown: () => ({ gold: stats.gold, xp: stats.xp, pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false }) } } : {},
    profileActions: { ...model.ctx.profileActions, equip(id) {
      const color = colorOfItem(id);
      if (color) { p.color = color; delete p.colorRandom; }
      else if (id.startsWith('ball:')) { p.ball = equipBall(p, id); delete p.ballRandom; }
      else p.skin = equip(p, id);
      fixture.emit({ name: 'profile.equip', value: id });
    } },
  });
  model.ctx.router.register(screen.def, screen.el);
  screen.show({ tab: options.tab });
  if (options.select) click(`#inv-grid [data-part="${options.select}"]`);
}
const wardrobeShowcases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-seasonal'), title: 'Wardrobe · Winter · owned and unowned',
    description: `Winter has its own countdown, then its sets under a Sets heading (#2491: the Sets tab's cards, Buy for incomplete Santa, Wear for complete Elf), then its single items under an Items heading, including the owned Santa hat and unowned present ball. Buy uses the shared item bar. ${NOTE}`,
    expectations: [
      { state: 'winter-tab', selector: '#inv-cats [data-chip="seasonal:winter"].on' },
      { state: 'countdown', selector: '#inv-grid > .inv-countdown[data-season="winter"]', text: '3d 04:12:09' },
      { state: 'season-sets', selector: '#inv-grid > .inv-countdown + h2.inv-setsec#inv-season-sets:has(+ .inv-set[data-set="santa"])', text: () => t('screens.shop.sets') },
      { state: 'season-set-buy', selector: '#inv-grid .inv-set[data-set="santa"]:not(.complete) [data-buy-set="santa"] .inv-set-prices' },
      { state: 'season-set-wear', selector: '#inv-grid .inv-set[data-set="elf"].complete [data-wear-set="elf"]' },
      { state: 'items-heading', selector: '#inv-grid > h2.inv-setsec#inv-season-items:has(~ .inv-tile [data-part="santahat"])', text: () => t('screens.inv.items') },
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="santahat"])' },
      { state: 'unowned', selector: '#inv-grid .inv-tile.locked:has([data-part="ball:present"])' },
      { state: 'preview', selector: '#inv-buy:not(:disabled)', act: () => click('#inv-grid [data-part="ball:present"]') },
      { state: 'bought', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:present"])', act: () => {
        if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="ball:present"])')) {
          if (document.getElementById('inv-foot')?.hidden) click('#inv-grid [data-part="ball:present"]');
          click('#inv-buy');
        }
      } },
      { state: 'season-set-bar', selector: '#inv-foot .set-part', act: () => { if (!document.querySelector('#inv-foot .set-part')) click('#inv-grid [data-buy-set="santa"]'); } },
      { state: 'season-set-worn', selector: '#inv-grid .inv-set[data-set="elf"].on .inv-check', act: () => { if (!document.querySelector('#inv-grid .inv-set[data-set="elf"].on')) click('#inv-grid [data-wear-set="elf"]'); } },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['winter'], tab: 'seasonal:winter', owned: ['santahat', 'elfhat', 'elfoutfit'] }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-overlap'), title: 'Wardrobe · Christmas and Winter',
    description: `Overlapping seasons remain separate tabs before Sets and the item categories. Each tab shows only its season's sets and items and one countdown. ${NOTE}`,
    expectations: [
      { state: 'season-tabs', selector: '#inv-cats [data-chip="featured"] + [data-chip="seasonal:christmas"] + [data-chip="seasonal:winter"] + [data-chip="sets"]' },
      { state: 'winter-isolated', selector: '#inv-grid [data-part="santahat"]', absent: '#inv-grid [data-part="treestar"]', act: () => click('#inv-cats [data-chip="seasonal:winter"]') },
      { state: 'christmas-isolated', selector: '#inv-grid [data-part="treestar"]', absent: '#inv-grid [data-part="santahat"]', act: () => click('#inv-cats [data-chip="seasonal:christmas"]') },
      { state: 'christmas-sets', selector: '#inv-grid .inv-set[data-set="gingerbread"]', absent: '#inv-grid .inv-set[data-set="santa"]', act: () => click('#inv-cats [data-chip="seasonal:christmas"]') },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['christmas', 'winter'], tab: 'seasonal:winter' }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-no-sets'), title: 'Wardrobe · Valentine · season without sets',
    description: `A season without sets (#2491 AC-3) shows its countdown and single items only: no Sets or Items heading and no empty set section. ${NOTE}`,
    expectations: [
      { state: 'valentine-tab', selector: '#inv-cats [data-chip="seasonal:valentine"].on' },
      { state: 'no-set-section', selector: '#inv-grid > .inv-countdown[data-season="valentine"] + .inv-tile', absent: '#inv-season-sets, #inv-season-items, #inv-grid > h2, #inv-grid .inv-set' },
      { state: 'season-items', selector: '#inv-grid .inv-tile [data-part="heartantennae"]' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['valentine'], tab: 'seasonal:valentine' }),
  },
];
async function mountWardrobe(fixture: FixtureContext, options: ScreenOptions, withHome = false, live?: { mode: 'live' | 'offline'; busy?: boolean; xp?: number }): Promise<void> {
  const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, xp: thresholdFor(30), ...options })]);
  if (withHome) {
    mountHomeMenu(model.ctx);
  }
  // #1346: the server owns this profile's economy; the screen only reads the mode and the server's gold.
  const gold = model.ctx.session.stats[model.ctx.session.profile!.id]?.gold ?? 0;
  const inventory = mountInventory(cardRoot(), live ? { ...model.ctx, cloud: { ...(model.ctx.cloud ?? inertCloud()), economy: economyPorts(model.ctx.session, { shown: () => ({ gold, xp: live.xp ?? options.xp ?? thresholdFor(30), pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false }) } } : model.ctx);
  model.ctx.router.register(inventory.def, inventory.el);
  if (withHome) {
    model.ctx.actions.openInventory = () => inventory.show();
    model.ctx.actions.openWardrobe = options => inventory.show(options);
  }
  inventory.show();
}
/** Parts the footer-states case previews; set by its mount. */
let footerParts = { cheap: '', dear: '' };
function openVariantBar(): void {
  if ((document.getElementById('inv-vbar')?.hidden ?? true)) {
    click('#inv-cats [data-chip="head-top"]');
    click('#inv-grid .inv-main[data-part="cap"]');
  }
}
const OWNED = ['bumps', 'plain', 'cap', 'cap:rot', 'headband', 'sunglasses', 'ball:white'] as const;
const firstLocked = '#inv-grid .inv-tile:has(.inv-lock) .inv-main';
/** A locked cap previewed with enough gold, on a profile the server owns (#1346). */
const wardrobeLive = (id: string, state: string, title: string, what: string, label: string, live: { mode: 'live' | 'offline'; busy?: boolean }): LibraryCase => ({
  ...invMeta, ...decl(id), title,
  description: `${what} The buy bar keeps the item and its price; the polite label is the button's. ${NOTE}`,

  expectations: [
    { state, selector: '#inv-foot:not([hidden]) .item-foot-price:not(.short)' },
    { state, selector: '#inv-buy:disabled', text: () => t(label as 'screens.shop.buy') },
  ],
  async mount(fixture) {
    await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }, false, live);
    click('#inv-cats [data-chip="head-top"]');
    click('#inv-grid .inv-main[data-part="cap"]');
  },
});
/** Target sizes of the wardrobe (#1556): the iPhone Duo front display in a browser tab and from the home screen (34 px bottom inset), a narrow and a tall phone, phone landscape, tablet and desktop. */
const WARDROBE_SIZES = {
  'size-386x534': { width: 386, height: 534 }, 'size-382x678-inset': { width: 382, height: 678, insetBottom: 34 },
  'size-320x568': { width: 320, height: 568 }, 'size-390x844': { width: 390, height: 844 }, 'size-844x390': { width: 844, height: 390 },
  'size-768x1024': { width: 768, height: 1024 }, 'size-1280x800': { width: 1280, height: 800 },
} as const;
/** The footer (#1556, shared item bar) in each of its states, on both front-display sizes. */
const FOOT_KINDS = ['worn', 'owned', 'lock-price', 'level-lock', 'purchase'] as const;
const FOOT_SIZES = { '386x534': { width: 386, height: 534 }, '382x678': { width: 382, height: 678, insetBottom: 34 } } as const;
/** Head-top category with the cap's colour strip open; idempotent, so every state frame can run it on its own. */
function openCapStrip(): void { click('#inv-cats [data-chip="head-top"]'); openVariantBar(); }
/** One footer state: the worn cap colour, an owned colour, a colour with a price, a colour behind a level, or a part without colours. */
function footState(kind: typeof FOOT_KINDS[number]): void {
  if (kind === 'purchase') { click('#inv-cats [data-chip="head-top"]'); click('#inv-grid .inv-tile.locked:not(:has(.inv-dots.hint)) .inv-main'); return; }
  openCapStrip();
  if (kind === 'owned') click('#inv-vbar .inv-sw[data-id="cap"]');
  if (kind === 'lock-price') click('#inv-vbar .vsw:has(small:not(:empty)) .inv-sw.dim:not([data-id="cap:gold"])');
  if (kind === 'level-lock') click('#inv-vbar .inv-sw[data-id="cap:gold"]');
}
const footExpectation = (kind: typeof FOOT_KINDS[number], state: string): StateExpectation => ({
  worn: { state, selector: '#inv-vbar .inv-sw.on[aria-pressed="true"]', also: '#inv-buy:disabled' },
  owned: { state, selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), also: '#inv-vbar .inv-sw.on' },
  'lock-price': { state, selector: '#inv-vbar .inv-sw.on.dim', also: '#inv-no' },
  'level-lock': { state, selector: '#inv-buy:disabled', text: () => t('screens.inv.levelLocked', { n: 15 }) },
  purchase: { state, selector: '#inv-foot:not([hidden]) .item-foot-price:not(:empty)', absent: '#inv-vbar:not([hidden])' },
}[kind]);
const wardrobeSizeCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-sizes'), title: 'Wardrobe · target screen sizes',
    description: `One frame per target size (#1556), each with an owned cap colour picked: the name, rarity and "Owned" as a caption above one row of colour strip, Equip and Cancel (#1683), one full row of items above it, gold and "Rarity" above the figure. 382×678 carries the home-screen bottom inset of 34 px. ${NOTE}`,
    obligations: ['Row visibility, footer height and sheet share are measured in tests/ui-library/wardrobe-sheet.spec.ts at every size.', 'The figure and its camera are not in this frame.'],
    viewports: WARDROBE_SIZES,
    expectations: Object.keys(WARDROBE_SIZES).map(state => ({ state, selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), also: '#inv-vbar .inv-sw.on', act: () => footState('owned') })),
    mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-foot-line'), title: 'Wardrobe · footer at the front-display sizes',
    description: `The footer (#1556) on the two front-display sizes of the iPhone Duo: the worn colour (Equipped), an owned colour (Equip, Cancel), a colour with its price (Buy, Cancel), a colour behind a level, and a part without colours. The name, its rarity and the price (or "Owned") stand as a caption above the strip (when the part has colours) and the buttons, 82 px in every state (#1683); a name too long for one line wraps to a second caption line instead of being cut. The strip scrolls sideways and fades where more colours hide. ${NOTE}`,
    obligations: ['The previewed colour on the menu figure is outside this frame.'],
    viewports: Object.fromEntries(FOOT_KINDS.flatMap(kind => Object.entries(FOOT_SIZES).map(([size, box]) => [`${kind}-${size}`, box]))),
    expectations: FOOT_KINDS.flatMap(kind => Object.keys(FOOT_SIZES).map(size => ({ ...footExpectation(kind, `${kind}-${size}`), act: () => footState(kind) }))),
    async mount(fixture) {
      const [{ mountInventory }, model] = await Promise.all([
        import('../../../src/ui/screens/inventory'),
        screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
      ]);
      const inventory = mountInventory(cardRoot(), model.ctx);
      model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    },
  },
];
const wardrobe: LibraryCase[] = [
  wardrobeLive('wardrobe-needs-connection', 'needs-connection', 'Wardrobe · buy offline, server economy', 'A profile whose economy the server owns, with no connection: the preview Buy button is disabled and reads "Needs a connection". Nothing is queued.', 'screens.shop.needsConnection', { mode: 'offline' }),
  wardrobeLive('wardrobe-buy-pending', 'buy-pending', 'Wardrobe · purchase waits for the server', 'A profile whose economy the server owns, with its purchase on the way: the Buy button is disabled and reads "Buying…" until the server answers.', 'screens.shop.buying', { mode: 'live', busy: true }),
  {
    ...invMeta, ...decl('wardrobe-dismiss'), title: 'Wardrobe · outside tap',
    description: `A tap on the beach closes the wardrobe through the Back action; drawer controls keep it open. ${NOTE}`,

    obligations: ['The figure, camera return and native touch gestures are covered in wardrobe-dismiss.spec.ts in the running game.'],
    expectations: [
      { state: 'inside-stays-open', selector: '#m-inventory:not([hidden])', act: () => click('#inv-cats [data-chip="ball"]') },
      { state: 'outside-closes', selector: '#m-inventory[hidden]', act: () => {
        const canvas = document.getElementById('c')!;
        for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: 10, clientY: 160 }));
      } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, gold: 500 }, true),
  },
  {
    ...invMeta, ...decl('wardrobe-owned'), title: 'Wardrobe · owned and equipped', description: `Head-top category with an equipped cap, an owned headband and locked parts; the close X sits on the sheet corner (#1122). Touch scrolling can start on thumbnails, labels and colour hints without picking an item. ${NOTE}`,
     obligations: ['The menu figure and camera the wardrobe drives are not part of this frame.', 'The PR484 layout is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked) .inv-main[data-part]' }, { state: 'equipped', selector: '#inv-grid .inv-tile.on .inv-main[data-part]' },
      { state: 'close-x', selector: '#m-inventory > #inv-back.pclose', absent: '#m-inventory .actions' },
      { state: 'none-tile', selector: '#inv-grid .inv-main[data-none]' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }); click('#inv-cats [data-chip="head-top"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-variant-bar'), title: 'Wardrobe · variant bar', description: `Picking a part with colour variants opens the footer's colour row: worn, owned and locked colours (lock and price or level); a locked pick shows the Cancel button (#671). ${NOTE}`,
     obligations: ['The previewed colour on the menu figure is outside this frame.'],
    expectations: [
      { state: 'bar-open', selector: '#inv-vbar:not([hidden]) .inv-sw', act: openVariantBar },
      { state: 'bar-worn', selector: '#inv-vbar .inv-sw.on[aria-pressed="true"]', act: openVariantBar },
      { state: 'bar-owned', selector: '#inv-vbar .inv-sw:not(.on):not(.dim)[aria-pressed="false"]', act: openVariantBar },
      { state: 'bar-locked', selector: '#inv-vbar .inv-sw.dim', act: openVariantBar },
      { state: 'bar-lock-price', selector: '#inv-vbar .vsw small svg[aria-hidden="true"]', act: openVariantBar },
      // A colour that unlocks at a level shows the level in place of a price (cap:gold at level 15).
      { state: 'bar-level-lock', selector: '#inv-vbar .vsw:has(.inv-sw[data-id="cap:gold"]) small', text: () => t('screens.inv.levelLocked', { n: 15 }), act: openVariantBar },
      { state: 'cancel-label', selector: '#inv-no', text: () => t('screens.common.cancel'), act: () => { openVariantBar(); click('#inv-vbar .inv-sw.dim'); } },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: ['bumps', 'cap', 'cap:rot'], skinParts: [], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-preview-purchase'), title: 'Wardrobe · preview, buy bar, cancel', description: `Locked tile previews on the figure and opens the buy bar; affordable versus unaffordable price; cancel returns focus to the tile (PR484). ${NOTE}`,

    obligations: ['The preview itself appears on the menu figure outside this frame.', 'The PR484/PR486 gold and focus behaviour is not compared with the running game yet (parity run).'],
    expectations: [
      { state: 'locked-preview', selector: '#inv-grid .inv-tile.locked' },
      { state: 'affordable', selector: '#inv-buy:not(:disabled)', act: () => click(firstLocked) },
      { state: 'unaffordable', selector: '#inv-buy:disabled', act: () => { click('#inv-no'); click('#inv-cats [data-chip="hair"]'); click(firstLocked); } },
      { state: 'purchase-confirm', selector: '#inv-foot:not([hidden])' },
      { state: 'cancel', selector: '#inv-foot.item-bar[hidden]', absent: '#inv-foot .item-bar-row', act: () => click('#inv-no') },
      { state: 'focus-returns-to-tile', selector: '#inv-grid .inv-main', focused: true },
    ],
    async mount(fixture) {
      // Between the cheapest locked part and a head shape, so one is affordable and the other is not, whatever the current prices are.
      const { itemById } = await import('../../../src/data/items');
      const gold = (itemById('cap')!.price + itemById('plain')!.price) >> 1;
      await mountWardrobe(fixture, { inventory: ['bumps'], gold });
      click('#inv-cats [data-chip="head-top"]');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-footer-states'), title: 'Wardrobe · footer states',
    description: `The selected-item bar shows the name, rarity, price, variant strip and Buy, Wear or Equipped action. ${NOTE}`,

    obligations: ['Shared bar states are compared between showcase and category tabs in item-bar.'],
    expectations: [
      { state: 'footer-equipped', selector: '#inv-buy:disabled', text: () => t('screens.inv.equipped'), act: () => click('#inv-grid .inv-main[data-part="cap"]') },
      { state: 'footer-owned', selector: '#inv-buy:not(:disabled)', text: () => t('screens.inv.equip'), act: () => click('#inv-grid .inv-main[data-part="headband"]') },
      { state: 'footer-owned', selector: '#inv-foot:not([hidden]) #inv-buy-line .item-foot-name .cosmetic-name .rarity-pill' },
      { state: 'footer-not-owned', selector: '#inv-foot:not([hidden]) .item-foot-price:not(:empty)', act: () => click(`#inv-grid .inv-main[data-part="${footerParts.cheap}"]`) },
      { state: 'footer-affordable', selector: '#inv-buy:not(:disabled)', text: () => t('screens.shop.buy') },
      { state: 'footer-too-expensive', selector: '#inv-buybar .item-foot-price.short', act: () => click(`#inv-grid .inv-main[data-part="${footerParts.dear}"]`) },
      { state: 'footer-too-expensive', selector: '#inv-buy:disabled' },
    ],
    async mount(fixture) {
      // The cheapest locked head-top part is affordable, the dearest is not, whatever the current prices are.
      const [{ tilesFor }, { itemById }] = await Promise.all([import('../../../src/ui/screens/inventory'), import('../../../src/data/items')]);
      const inventory = ['bumps', 'cap', 'cap:rot', 'headband'];
      const locked = tilesFor('head-top', { skin: { id: 'bumps', parts: ['cap:rot'] }, inventory })
        .filter(tile => { const item = itemById(tile.id); return !tile.owned && item && !('level' in item) && !('season' in item); })
        .sort((a, b) => a.price - b.price);
      footerParts = { cheap: locked[0]!.part, dear: locked[locked.length - 1]!.part };
      await mountWardrobe(fixture, { inventory, skinParts: ['cap:rot'], gold: locked[0]!.price });
      click('#inv-cats [data-chip="head-top"]');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-categories'), title: 'Wardrobe · every category', description: `One chip per item slot plus balls, in the shared scrolling chip row. ${NOTE}`,
     obligations: ['Per-category grids with every registry item are not shown here (see registry-items).'],
    expectations: [
      // Head shapes (bumps, plain) have no chip of their own since they share the Hair choice: a head-shape tile sits in the Hair grid.
      { state: 'headShape', selector: '#inv-grid .inv-tile .inv-main[data-part="plain"]', act: () => { click('#inv-cats [data-chip="hair"]'); } },
      ...(['ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((slot): StateExpectation => ({ state: slot, selector: `#inv-cats [data-chip="${slot}"]` })),
      // Single items are bought here since #1684: every category lists locked tiles with their price (the rarity bands of src/data/rarity.ts).
      ...(['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'] as const).map((cat): StateExpectation => ({
        state: `offer-${cat}`, selector: '#inv-grid .inv-tile.locked .inv-main .inv-lock', act: () => { click(`#inv-cats [data-chip="${cat}"]`); },
      })),
      { state: 'offer-eyes', selector: '#inv-grid .inv-tile.locked .inv-main[data-part="roundeyes"] .inv-lock', text: '20', act: () => { click('#inv-cats [data-chip="eyes"]'); } },
      // #2296: New leads the row, before the existing category order.
      { state: 'chip-order', selector: ['featured', 'sets', 'color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(cat => `.chip[data-chip="${cat}"]`).reduce((chain, sel, i) => (i ? `${chain} + ${sel}` : `#inv-cats > ${sel}:first-child`), '') },
    ],
    mount: fixture => mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }),
  },
  {
    ...invMeta, ...decl('wardrobe-colors'), title: 'Wardrobe · colour tiers', description: `Colour category (#565, #1122): tiles like every other category. The five free colours are owned from the start, every other colour is a locked tile with a lock and its gold price (COLOR_PRICES); a leading Zufall tile carries a dice. ${NOTE}`,
     obligations: ['The menu figure repainted in the previewed colour is outside this frame.'],
    expectations: [
      ...COLOR_NAMES.map((name): StateExpectation => {
        const state = colorTierState(name);
        if (state.startsWith('free:')) return { state, selector: `#inv-grid .inv-tile:not(.locked) .inv-main[data-part="${name}"]`, absent: `#inv-grid .inv-main[data-part="${name}"] .inv-lock` };
        // #1236: an unowned seasonal colour has no tile in the wardrobe; its season tab sells it.
        if (state.startsWith('seasonal:')) return { state, selector: '#inv-grid .inv-tile', absent: `#inv-grid .inv-main[data-part="${name}"]` };
        return { state, selector: `#inv-grid .inv-tile.locked .inv-main[data-part="${name}"] .inv-lock svg[role="img"]` };
      }),
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); click('#inv-cats [data-chip="color"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-random-ball'), title: 'Wardrobe · Random ball tile', description: `Ball category (#577): the leading Random tile shows the current ball with a dice on top; it is always owned and free. ${NOTE}`,
     obligations: ['Equipping and rerolling Random is covered by tests/visual/random-pick.spec.ts.'],
    expectations: [{ state: 'random-ball', selector: '#inv-grid .inv-tile .inv-main[data-part="random"][aria-pressed] .inv-dice' }],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, gold: 500 }); click('#inv-cats [data-chip="ball"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-tile-states'), title: 'Wardrobe · tile states', description: `Colour tile states (#565, #577, #1122): worn (blue edge and a check), owned, locked (dashed, dimmed, with a lock and its price) and the leading Zufall tile with a dice. Focus (#2321): the first owned tile and the worn tile carry the stylesheet's .focus helper, so their border takes the magenta focus colour; the worn tile keeps its blue halo and check. ${NOTE}`,
     obligations: ['Level-locked parts are locked colours of a sold part, so they show in the variant bar (wardrobe-variant-bar), not as tiles.'],
    expectations: [
      { state: 'tile-worn', selector: '#inv-grid .inv-tile.on:not(.locked) .inv-main[data-part][aria-pressed="true"] + .inv-check, #inv-grid .inv-tile.on .inv-check' },
      { state: 'tile-owned', selector: '#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part][aria-pressed="false"]' },
      { state: 'tile-locked', selector: '#inv-grid .inv-tile.locked .inv-main[aria-pressed="false"] .inv-lock' },
      { state: 'tile-random', selector: '#inv-grid .inv-main[data-part="random"] .inv-dice' },
      { state: 'tile-focus', selector: '#inv-grid .inv-tile:not(.on):not(.locked) > .inv-main.focus' },
      { state: 'tile-worn-focus', selector: '#inv-grid .inv-tile.on > .inv-main.focus' },
    ],
    async mount(fixture) {
      await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); click('#inv-cats [data-chip="color"]');
      for (const sel of ['#inv-grid .inv-tile:not(.on):not(.locked) > .inv-main[data-part]:not([data-part="random"])', '#inv-grid .inv-tile.on > .inv-main']) document.querySelector(sel)?.classList.add('focus');
    },
  },
  {
    ...invMeta, ...decl('wardrobe-sheet'), title: 'Wardrobe · sheet and side panel', description: `The wardrobe in the new look (#1122): sand fill, ink edge, title ribbon, close X, the gold balance on the ribbon's left and "Rarity" on its right (#1238); below 560px wide both become the sheet's first line. Portrait phones (390×844) show the bottom sheet, landscape and desktop the side panel; the scene behind is not dimmed. Pick the viewport preset to compare. A worn, an owned and a locked tile are on show. ${NOTE}`,

    obligations: ['Sheet versus side panel geometry and the 180px grid minimum are asserted in tests/ui-library/wardrobe-sheet.spec.ts at 390×844, 844×390 and 320×568.'],
    expectations: [
      { state: 'sheet-ribbon', selector: '.cardwrap > .ptitle #m-title', text: () => t('screens.title.wardrobe') },
      { state: 'sheet-close', selector: '#m-inventory > #inv-back.pclose' },
      { state: 'sheet-gold', selector: '#m-inventory > .ov-head > .gold-chip .gold-icon + #inv-gold' },
      { state: 'sheet-chips', selector: '#inv-cats.chip-row .chip.on[role="tab"]' },
      { state: 'sheet-worn', selector: '#inv-grid .inv-tile.on .inv-check' },
      { state: 'sheet-owned', selector: '#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part]' },
      { state: 'sheet-locked', selector: '#inv-grid .inv-tile.locked .inv-lock' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 }); click('#inv-cats [data-chip="head-top"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-help'), title: 'Wardrobe · rarity filter',
    description: `"Rarity" in the header opens four rarity switches. All tiers are unlocked at level 30; no level requirements are needed. The cards show their tier by the border colour only, without a badge (#1353). Pick 500×900 or 390×844 to see the header row inside the sheet. ${NOTE}`,

    expectations: [
      { state: 'sheet-rarity-help', selector: '#m-inventory > .ov-head > #inv-rarity-help .helpbtn.captioned[aria-expanded="true"]' },
      ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => ({ state: `rarity-${rarity}`, selector: `#inv-rarity-help .helppanel:not([hidden]) .rarity-help-row[data-rarity="${rarity}"]` })),
      { state: 'header-opens-legend', selector: '#inv-rarity-help .helppanel:not([hidden]) .rarity-help-row[data-rarity="pearl"]', absent: '#inv-grid .rarity-pill' },
    ],
    async mount(fixture) {
      await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 });
      click('#inv-cats [data-chip="head-top"]');
      click('#inv-rarity-help .helpbtn');
    },
  },
];

const partSpoken = (id: string, owned: boolean) => () => `${itemLabel(id)}: ${t(owned ? 'screens.shop.owned' : 'screens.shop.notOwned')}`;

const presentWardrobe: LibraryCase[] = (['in-season', 'out-of-season', 'owned'] as const).map(state => ({
  ...invMeta, ...decl(`wardrobe-present-${state}`), title: `Wardrobe · present ball · ${state}`,
  description: state === 'owned'
    ? `The shipped present ball, owned: it stays in the wardrobe, equipped, in any season (#1236). ${NOTE}`
    : `The ball category with the present unowned, ${state === 'in-season' ? 'in December' : 'in July'}: the wardrobe lists no seasonal tile and offers no purchase; its season tab sells it. ${NOTE}`,

  expectations: state === 'owned'
    ? [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:present"][aria-pressed="true"]', absent: '#inv-foot:not([hidden])' }]
    : [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:logo"]', absent: '#inv-grid .inv-main[data-part="ball:present"], #inv-foot:not([hidden])' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, { equipBall }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', 'ball:logo', ...(state === 'owned' ? ['ball:present'] : [])], gold: 500 }),
    ]);
    const seasons = activeSeasons(2026, state === 'in-season' ? 12 : 7, 1);
    const p = model.ctx.session.profile!;
    Object.assign(model.ctx.query, { itemSeasons: () => seasons });
    const inventory = mountInventory(cardRoot(), { ...model.ctx,
      profileActions: { ...model.ctx.profileActions, equip(id) {
        p.ball = equipBall(p, id); delete p.ballRandom; fixture.emit({ name: 'profile.equip', value: id });
      } },
    });
    model.ctx.router.register(inventory.def, inventory.el); inventory.show();
    click('#inv-cats [data-chip="ball"]');
    if (state === 'owned') { click('#inv-grid .inv-main[data-part="ball:present"]'); click('#inv-buy'); }   // select previews, Equip wears (#1237)
  },
}));

const snowmanWardrobe: LibraryCase[] = (['owned', 'hidden'] as const).map(state => ({
  ...invMeta, ...decl(`wardrobe-snowman-${state}`), title: `Wardrobe · Snowman · ${state}`,
  description: state === 'owned'
    ? `The shipped Snowman colour, owned, next to plain White with its own snowflake swatch; it stays in the wardrobe out of season (#1236). ${NOTE}`
    : `The colour category without the Snowman: unowned seasonal colours are not listed (#1236). ${NOTE}`,

  expectations: state === 'owned'
    ? [{ state: 'snow-marker', selector: '#inv-grid .inv-main[data-part="Schneemann"] .inv-color[style*="svg"]' },
       // A tap on an owned tile only previews it since #1237, so owned reads as an unlocked tile, not a worn one.
       { state: 'snowman-owned', selector: '#inv-grid .inv-tile:not(.locked) > .inv-main[data-part="Schneemann"]' }]
    : [{ state: 'snowman-hidden', selector: '#inv-grid .inv-main[data-part="Weiß"]', absent: '#inv-grid .inv-main[data-part="Schneemann"]' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: ['bumps', ...(state === 'owned' ? ['color:Schneemann'] : [])], gold: 500 }),
    ]);
    Object.assign(model.ctx.query, { itemSeasons: () => activeSeasons(2026, 7, 1) });
    const screen = mountInventory(cardRoot(), model.ctx);
    model.ctx.router.register(screen.def, screen.el); screen.show();
    click('#inv-cats [data-chip="color"]');
    if (state === 'owned') click('#inv-grid .inv-main[data-part="Schneemann"]');
  },
}));

// ---------------------------------------------------------------- Wardrobe Sets tab (#1282)
const invSet = (id: string, more = '') => `#inv-grid .inv-set[data-set="${id}"]${more}`;
const SETS_OWNED = ['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball', 'sandcastlehat', 'bucketspadebelt', 'color:Sand', 'ball:beach'];
const wardrobeSetCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-sets'), title: 'Wardrobe · Sets · complete and incomplete',
    description: `Permanent and current Winter sets appear under their categories. Complete Santa, Elf, Snowman and Sandcastle sets can be worn; available incomplete sets can be bought. Unowned sets of other seasons stay hidden. ${NOTE}`,
    expectations: [
      { state: 'set-with-colour', selector: invSet('snowman', ' canvas[data-set-thumb*="color:Schneemann"]') },
      { state: 'set-with-colour', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('color:Schneemann', true) },
      { state: 'set-with-ball', selector: invSet('snowman', ' canvas[data-set-thumb*="ball:snowball"]') },
      { state: 'set-with-ball', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('ball:snowball', true) },
      { state: 'wardrobe-sets-chip', selector: '#inv-cats [data-chip="sets"].on[aria-selected="true"]', text: () => t('screens.shop.sets') },
      { state: 'set-card-parts', selector: invSet('santa', ' canvas[data-set-thumb="santahat santabeard santaoutfit"]') },
      { state: 'set-incomplete', selector: invSet('lifeguard', ':not(.complete) [data-buy-set="lifeguard"]') },
      { state: 'set-complete-mark', selector: invSet('elf', '.complete > span.sr-only'), text: () => t('screens.inv.setComplete') },
      { state: 'set-worn', selector: invSet('santa', '.on .inv-check'), act: () => click(`${invSet('santa')} [data-wear-set="santa"]`) },
      { state: 'wardrobe-set-sections', selector: '#inv-grid > h2.inv-setsec#inv-setsec-holidays' },
      { state: 'set-cards', selector: '#inv-grid .inv-set' },
      { state: 'set-price', selector: invSet('lifeguard', ' .inv-set-prices') },
      { state: 'set-categories', selector: '#inv-grid > h2.inv-setsec' },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['winter'], tab: 'sets', owned: [...OWNED, 'lei', 'curls', ...SETS_OWNED], skinParts: ['curls', 'cap', 'sunglasses', 'lei'], gold: 500 }),
  },
  ...[
    { id: 'wardrobe-set-bar-some-owned', title: 'some set parts owned', seasons: ['winter'], owned: ['santabeard'], gold: 1000, select: 'set:santa' },
    { id: 'wardrobe-sets-incomplete', title: 'no complete set', seasons: ['winter'], owned: ['santabeard'], gold: 1000 },
    { id: 'wardrobe-sets-too-expensive', title: 'too little gold', seasons: ['winter'], owned: [], gold: 50 },
    { id: 'wardrobe-sets-out-of-season', title: 'permanent sets outside seasonal windows', seasons: [], owned: [], gold: 1000, select: 'set:chef' },
    { id: 'wardrobe-sets-buy-pending', title: 'purchase pending', seasons: ['winter'], owned: [], gold: 1000, live: { mode: 'live', busy: true } },
  ].map(options => ({
    ...invMeta, ...decl(options.id), title: `Wardrobe · Sets · ${options.title}`,
    description: `Merged Sets uses the canonical set card and shared selected-item bar. ${NOTE}`,
    expectations: [{ state: 'set-selected', selector: '#inv-foot:not([hidden]) #inv-buy[data-buy-set]' },
      ...options.id === 'wardrobe-sets-incomplete' ? [
        { state: 'positive-card', selector: invSet('elf', ' .inv-set-prices s') },
        { state: 'positive-bar', selector: '#inv-foot .item-foot-save' },
      ] : [],
    ],
    mount: (fixture: FixtureContext) => mountWardrobeShowcase(fixture, { ...options, seasons: options.seasons as ('winter')[], tab: 'sets', select: options.select ?? 'set:elf', live: options.live as { mode: 'live'; busy: boolean } | undefined }),
  })),
  {
    ...invMeta, ...decl('wardrobe-all-owned'), title: 'Wardrobe · all owned',
    description: `New retains every owned item, and Sets retains every complete set. ${NOTE}`,
    expectations: [{ state: 'owned-kept', selector: '#inv-grid .inv-tile:not(.locked)', absent: '#inv-grid .inv-tile.locked' },
      { state: 'all-set-cards', selector: '#inv-grid .inv-set.complete', act: () => click('#inv-cats [data-chip="sets"]') },
      ...COSMETIC_SETS.map(set => ({ state: 'all-set-cards', selector: invSet(set.id, '.complete') })),
    ],
    async mount(fixture) {
      const [{ ITEMS, COLOR_ITEMS }, { BALL_ITEMS }] = await Promise.all([import('../../../src/data/items'), import('../../../src/data/balls')]);
      const ids = [...ITEMS, ...COLOR_ITEMS, ...BALL_ITEMS].map(item => item.id);
      await mountWardrobeShowcase(fixture, { seasons: ['winter'], tab: 'featured', owned: ids });
    },
  },
  {
    ...invMeta, ...decl('wardrobe-sets-owned-out-of-season'), title: 'Wardrobe · Sets · owned outside their season',
    description: `Outside Winter only a complete seasonal set is a set (#2344): the complete Elf set can still be worn, the partly owned Santa set is hidden (its owned beard stays a single item), and unowned seasonal sets stay hidden. ${NOTE}`,
    expectations: [
      { state: 'partial-hidden', selector: invSet('elf'), absent: invSet('santa') },
      { state: 'unowned-hidden', selector: invSet('chef'), absent: invSet('snowman') },
      { state: 'complete-wear', selector: invSet('elf', ' [data-wear-set="elf"]') },
      { state: 'complete-worn', selector: invSet('elf', '.on'), act: () => click('[data-wear-set="elf"]') },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: [], tab: 'sets', owned: ['santabeard', 'elfhat', 'elfoutfit'] }),
  },
  {
    ...invMeta, ...decl('wardrobe-sets-zero-saving'), title: 'Wardrobe · Sets · zero saving',
    description: `A fixture-only Chef definition contains the real free Bumps item, with an empty inventory. The canonical offer and renderer show a zero price without a struck-through price or saving. Purchase and equipment ports are disabled for this pricing specimen. ${NOTE}`,
    expectations: [
      { state: 'zero-card', selector: invSet('chef', ' .inv-set-prices'), absent: `${invSet('chef')} s` },
      { state: 'zero-bar', selector: '#inv-foot:not([hidden]) .item-foot-price', absent: '#inv-foot .item-foot-full, #inv-foot .item-foot-save', act: () => click('[data-buy-set="chef"]') },
    ],
    async mount(fixture) {
      const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, xp: thresholdFor(30), inventory: [], gold: 500 })]);
      const chef = COSMETIC_SETS.find(set => set.id === 'chef')!;
      Object.assign(model.ctx.query, { itemSeasons: () => [] });
      const screen = mountInventory(cardRoot(), { ...model.ctx,
        sets: { list: [{ ...chef, items: ['bumps'] }], equipSet() { throw new Error('Pricing specimen has no equipment action'); } },
      });
      model.ctx.router.register(screen.def, screen.el); screen.show({ tab: 'sets' });
    },
  },
  ...[false, true].map(winter => ({
    ...invMeta, ...decl(winter ? 'wardrobe-no-new-season' : 'wardrobe-no-new'), title: `Wardrobe · no New · ${winter ? 'Winter' : 'Sets'}`,
    description: `Without a release showcase, the row starts with the active season or Sets; category tabs remain available. ${NOTE}`,
    expectations: [{ state: 'no-new', selector: '#inv-cats [data-chip="sets"]', absent: '#inv-cats [data-chip="featured"]' }],
    mount: (fixture: FixtureContext) => mountWardrobeShowcase(fixture, { seasons: winter ? ['winter'] : [], tab: 'featured', newUpTo: '0.0.0' }),
  })),
];

// ---------------------------------------------------------------- Item bar · showcase and category tabs (#1683)
type BarScreen = 'showcase' | 'wardrobe';
type BarContent = typeof ITEM_BAR_CONTENTS[number];
type BarState = typeof ITEM_BAR_WARDROBE_STATES[number] | typeof ITEM_BAR_SHOWCASE_STATES[number];
/** Fixed real items for each content type and purchase/equipment state. */
const BAR_ITEMS: Record<BarContent, { buy: string; showcaseBuy: string; seasonal: string; owned: string; worn: string }> = {
  'part-colours': { buy: 'surferhair', showcaseBuy: 'surferhair', seasonal: 'fangs', owned: 'napoleon', worn: 'headband:rot' },
  'part-plain': { buy: 'headmirror', showcaseBuy: 'shellnecklace', seasonal: 'witchhat', owned: 'whitescarf', worn: 'goldmedal' },
  colour: { buy: 'color:Schwarz', showcaseBuy: 'color:Skelett', seasonal: 'color:Skelett', owned: 'color:Sand', worn: 'color:Pfirsich' },
  ball: { buy: 'ball:pizza', showcaseBuy: 'ball:pumpkin', seasonal: 'ball:pumpkin', owned: 'ball:beach', worn: 'ball:panels' },
};
/** Pin the New showcase samples so future releases do not move them. */
const BAR_NEW_RELEASE = '0.23.0';
const BAR_OWNED = ['bumps', 'napoleon', 'headband', 'headband:rot', 'whitescarf', 'goldmedal', 'color:Sand', 'color:Pfirsich', 'ball:beach', 'ball:panels'];
/** A profile that has bought nothing (#2404): only the free head shape `bumps` and no priced item, so the too-dear bar keeps its earning hint. */
const BAR_UNBOUGHT = ['bumps'];
const BAR_GOLD = 9999;
/** The mounted frame's handles and its two mutable inputs (gold, connection); each state's act sets them, then opens its screen and picks. */
let itemBar: { inventory: InventoryHandle; owned: string[]; stats: { gold: number }; mode: 'local' | 'offline'; price(id: string): number; chip(id: string): string; showcaseTab(id: string): 'featured' | 'seasonal:halloween' } | null = null;
const barItem = (screen: BarScreen, content: BarContent, state: BarState): string => {
  const items = BAR_ITEMS[content];
  return state === 'seasonal' ? items.seasonal : state === 'owned' || state === 'worn' ? items[state] : screen === 'showcase' ? items.showcaseBuy : items.buy;
};
/** Tile ids use a part, ball id or colour name. */
const barTile = (_screen: BarScreen, id: string): string =>
  id.startsWith('ball:') ? id : id.startsWith('color:') ? id.slice('color:'.length) : id.split(':')[0];
const barBox = (_screen: BarScreen): string => '#inv-foot.item-bar';
function showItemBar(screen: BarScreen, content: BarContent, state: BarState): void {
  const bar = itemBar!, id = barItem(screen, content, state);
  bar.stats.gold = state === 'too-dear' || state === 'too-dear-bought' ? 0 : BAR_GOLD;
  bar.owned.splice(0, bar.owned.length, ...state === 'too-dear' ? BAR_UNBOUGHT : BAR_OWNED);
  bar.mode = state === 'offline' ? 'offline' : 'local';
  if (screen === 'showcase') { bar.inventory.show({ tab: bar.showcaseTab(id) }); click(`#inv-grid .inv-main[data-part="${barTile(screen, id)}"]`); }
  else {
    bar.inventory.show();
    click(`#inv-cats [data-chip="${bar.chip(id)}"]`);
    // A worn item without colours has no bar: a tap would take it off (part) or wear it again (colour, ball), so the frame only shows its tile.
    if (state !== 'worn' || content === 'part-colours') click(`#inv-grid .inv-main[data-part="${barTile(screen, id)}"]`);
  }
  // Switching screens replays the panel's 200 ms open (#1116); jump to its end, as frame.ts does after the mount, so boxes are settled.
  for (const a of cardRoot().getAnimations()) a.finish();
}
const BAR_BUTTON: Record<BarState, { on: boolean; label?: (price: number) => string }> = {
  buyable: { on: true, label: () => t('screens.shop.buy') }, seasonal: { on: true, label: () => t('screens.shop.buy') },
  'too-dear': { on: false, label: price => t('screens.shop.short', { missing: price }) },
  'too-dear-bought': { on: false, label: price => t('screens.shop.short', { missing: price }) }, offline: { on: false, label: () => t('screens.shop.needsConnection') },
  owned: { on: true, label: () => t('screens.inv.equip') }, worn: { on: false, label: () => t('screens.inv.equipped') },
};
function itemBarExpectations(screen: BarScreen, content: BarContent, state: BarState): StateExpectation[] {
  const name = `${screen}-${content}-${state}`, bar = `${barBox(screen)}:not([hidden])`, id = barItem(screen, content, state);
  const act = () => showItemBar(screen, content, state);
  if (state === 'worn' && content !== 'part-colours') {
    return [{ state: name, selector: `#inv-grid .inv-tile.on .inv-main[data-part="${barTile(screen, id)}"] .inv-check`, absent: bar, act }];
  }
  const short = state === 'too-dear' || state === 'too-dear-bought';
  const price = state === 'owned' || state === 'worn' ? () => t('screens.shop.owned') : () => t('screens.common.gold', { n: itemBar!.price(id) });
  const button = BAR_BUTTON[state];
  return [
    { state: name, selector: `${bar} .item-foot-name .cosmetic-name .rarity-pill`, act },
    { state: name, selector: `${bar} .item-foot-price${short ? '.short' : ':not(.short)'}`, text: price },
    { state: name, selector: `${bar} .item-bar-buy${button.on ? ':not(:disabled)' : ':disabled'}`, ...button.label ? { text: () => button.label!(itemBar!.price(id)) } : {} },
    ...(state === 'too-dear' ? [{ state: name, selector: `${bar} .item-bar-earning`, text: () => t('screens.shop.earning', { n: 100 }) }] : [{ state: name, selector: bar, absent: `${bar} .item-bar-earning` }]),
    // After a purchase the hint is gone and the button points to no description (#2404).
    ...state === 'too-dear-bought' ? [{ state: name, selector: `${bar} .item-bar-buy:not([aria-describedby])` }] : [],
    content === 'part-colours'
      ? { state: name, selector: `${bar} .item-bar-strip:not([hidden]) .inv-sw` }
      : { state: name, selector: bar, absent: `${bar} .item-bar-strip:not([hidden])` },
    ...screen === 'showcase' && state === 'seasonal' ? [{ state: name, selector: '#inv-grid > .inv-countdown[data-season="halloween"]' }] : [],
  ];
}
const itemBarCase: LibraryCase = {
  ...decl('item-bar'), group: 'Screens', owners: ['m-inventory'],
  sources: [{ file: 'src/ui/item-foot.ts', symbol: 'itemBarHtml / renderItemBar', selector: '.item-bar' }, src('inventory.ts', 'render', '#inv-foot'),
    { file: 'src/styles/screens/profile-credits.css', symbol: '.item-bar' }],
  title: 'Item bar · showcase and category tabs',
  description: `The same wardrobe handle shows each content type on showcase and category tabs: buyable, too dear, seasonal, offline, owned and worn states. Too dear shows the earning hint until the profile has bought an item; the category tab also shows the bar after a purchase, without it. Inspect at phone and desktop widths. ${NOTE}`,
  capabilities: 'Canonical wardrobe factory; each state changes fixture gold and connection before selecting its tab and item.',
  obligations: ['Seasonal purchases appear in season tabs; category tabs retain the owned seasonal rule.', 'A worn plain item has no bar; a worn part with variants shows Equipped.'],
  expectations: ITEM_BAR_CONTENTS.flatMap(content => [
    ...ITEM_BAR_SHOWCASE_STATES.flatMap(state => itemBarExpectations('showcase', content, state)),
    ...ITEM_BAR_WARDROBE_STATES.flatMap(state => itemBarExpectations('wardrobe', content, state)),
  ]),
  async mount(fixture) {
    const [{ mountInventory }, { itemById, cosmeticById }, { activeSeasons }, { featuredShop }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/items'), import('../../../src/data/seasons'), import('../../../src/profile/shop'),
      screenModel(fixture, { profile: true, xp: thresholdFor(30), gold: BAR_GOLD, inventory: BAR_OWNED, skinParts: ['headband:rot', 'goldmedal'] }),
    ]);
    const p = model.ctx.session.profile!;
    p.color = 'Pfirsich'; p.ball = 'ball:panels';
    const seasons = activeSeasons(2026, 10, 20);
    const economy = economyPorts(model.ctx.session, { mode: () => itemBar?.mode ?? 'local' });
    Object.assign(model.ctx.query, { itemSeasons: () => seasons, itemSeasonRemaining: () => 3 * 86400000 });
    const newest = new Set(featuredShop(seasons, BAR_NEW_RELEASE).newest?.items.map(i => i.id));
    const inventory = mountInventory(cardRoot(), { ...model.ctx, cloud: { ...(model.ctx.cloud ?? inertCloud()), economy }, newUpTo: BAR_NEW_RELEASE });
    model.ctx.router.register(inventory.def, inventory.el);
    itemBar = { inventory, owned: p.inventory, stats: model.ctx.session.stats[p.id], mode: 'local', price: id => cosmeticById(id)!.price,
      chip: id => itemById(id)?.slot ?? (id.startsWith('ball:') ? 'ball' : 'color'), showcaseTab: id => newest.has(id) ? 'featured' : 'seasonal:halloween' };
    inventory.show();
  },
};


const rarityCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-rarity-unlocked'), title: 'Wardrobe · all rarities unlocked',
    description: 'Level 30 starts with every switch on, without level requirements.',
    expectations: [{ state: 'all-unlocked', selector: '.rarity-filter:not([hidden]) input[data-filter-rarity="pearl"]:checked', absent: '.rarity-filter small:not([hidden])' }],
    async mount(fixture) { await mountWardrobe(fixture, { xp: thresholdFor(30), inventory: ['bumps'], gold: 1000 }); click('#inv-rarity-help .helpbtn'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-locked'), title: 'Wardrobe · locked rarities hidden',
    description: 'Server level 1 overrides local level 30: Pebble starts on and higher rarities off. Owned Pearl armour stays visible.',
    expectations: [
      { state: 'panel-closed', selector: '#inv-rarity-help button[aria-expanded="false"]' },
      { state: 'owned-visible', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="knightarmor"])' },
      { state: 'some-locked', selector: '.rarity-filter:not([hidden]) input[data-filter-rarity="pearl"]:not(:checked)', act: () => click('#inv-rarity-help .helpbtn') },
      { state: 'level-requirement', selector: '.rarity-filter [data-rarity="pearl"] small:not([hidden])', text: () => t('rarity.fromLevel', { n: 30 }) },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { xp: thresholdFor(30), inventory: ['bumps', 'knightarmor'], gold: 1000 }, true, { mode: 'live', xp: 0 }); click('#inv-cats [data-chip="body"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-rarity-enabled'), title: 'Wardrobe · locked Pearl switched on',
    description: 'Pearl switched on at level 1 reveals its locked tiles. The requirement appears once in its switch row.',
    expectations: [
      { state: 'locked-enabled', selector: '.rarity-filter:not([hidden]) input[data-filter-rarity="pearl"]:checked' },
      { state: 'locked-grid', selector: '#inv-grid .inv-tile.locked[data-rarity="pearl"]' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { xp: 0, inventory: ['bumps'], gold: 1000 }); click('#inv-cats [data-chip="body"]'); click('#inv-rarity-help .helpbtn'); click('[data-filter-rarity="pearl"]'); },
  },
];

export const profileCases: LibraryCase[] = [...profile, ...wardrobe, ...rarityCases, wardrobeNew, ...wardrobeShowcases, ...wardrobeSizeCases, ...presentWardrobe, ...snowmanWardrobe, ...wardrobeSetCases, itemBarCase];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = profileCases;

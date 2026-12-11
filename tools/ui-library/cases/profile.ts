import { decl, INVITE_ROW_STATES, ITEM_BAR_CONTENTS, ITEM_BAR_SHOP_STATES, ITEM_BAR_WARDROBE_STATES } from './profile.decl';
import type { ReferralRow } from '@wobble/shared/protocol';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import { referralDate } from '../../../src/ui/screens/referral';
import { itemLabel } from '../../../src/ui/item-label';
import type { ShopTabId } from '../../../src/profile/shop';
import type { ShopHandle } from '../../../src/ui/screens/shop';
import type { InventoryHandle } from '../../../src/ui/screens/inventory';
export { order } from './profile.decl';
import type { FixtureContext, LibraryCase, SourceRef, StateExpectation } from '../types';
import { click, fastConfirm } from '../acts';
import { t } from '../../../src/i18n';
import { COLOR_NAMES } from '../../../src/data/colors';
import { colorTierState } from '../obligations';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets';
import { cosmeticById } from '../../../src/data/items';
import { screenModel, type ScreenOptions } from '../screen-fixture';

const src = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
const NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';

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

// The leaderboard group (#1342): one case per variant of the fixture port, so every state has its own mount.
const boardSources = [...profileSources, { file: 'src/ui/contracts/board.ts', symbol: 'BoardView' }];
const boardObligations = [...profileObligations, 'The server round trips, the revert toast after a failed write and the publish rules are covered by tests/unit/app/board-entry.test.ts.'];
const SWITCH = '#pf-board-hiddenrow #pf-board-hidden button[role=switch]';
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
  boardCase('profile-board', 'visible and picker', 'Signed-in account whose collection is in place: the board-profile picker lists both profiles with the board profile selected, and the "Hide me" switch is off with its help popup.', [
    { state: 'board-visible', selector: SWITCH, attribute: ['aria-checked', 'false'] },
    { state: 'board-visible', selector: '#l-board-hidden', text: () => t('screens.profile.boardHidden'), absent: `${SWITCH}:disabled` },
    { state: 'board-visible', selector: '#pf-board-help .helpbtn', attribute: ['aria-expanded', 'false'], absent: '#pf-board-hintrow' },
    { state: 'board-picker', selector: '#pf-board-profilerow #pf-board-profile option[value="p-ada"]:checked', absent: '#pf-board-profile option:nth-child(3)' },
    { state: 'board-picker', selector: '#pf-board-profile option[value="p-bo"]', text: 'Bo' },
    { state: 'board-help', selector: '#pf-board-help .helppanel:not([hidden])', text: () => t('screens.profile.boardHiddenHint'), act: () => click('#pf-board-help .helpbtn') },
  ], boardMount({ status: 'ready' })),
  boardCase('profile-board-hidden', 'hidden', 'The server says the account is hidden: the switch is on.', [
    { state: 'board-hidden', selector: SWITCH, attribute: ['aria-checked', 'true'], absent: `${SWITCH}:disabled` },
  ], boardMount({ status: 'ready', hidden: true })),
  boardCase('profile-board-loading', 'loading', 'The first read is pending: the switch and the picker are disabled.', [
    { state: 'board-loading', selector: `${SWITCH}:disabled` }, { state: 'board-loading', selector: '#pf-board-profile:disabled' },
  ], boardMount({ status: 'loading' })),
  boardCase('profile-board-error', 'error', 'The last request failed: the controls stay disabled until the next sync succeeds.', [
    { state: 'board-error', selector: `${SWITCH}:disabled` },
  ], boardMount({ status: 'error' })),
  boardCase('profile-board-signed-out', 'signed out', 'A guest, or an account whose collection is not in place yet: no leaderboard group at all.', [
    { state: 'board-signed-out', selector: '#pf-pane-settings #pf-name', absent: '#pf-board-hiddenrow:not([hidden])' },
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
      { state: 'inactive', selector: '#pf-head .meta button#pf-rank', attribute: ['title', t('screens.leaderboard.meInactive', { days: 30 })] },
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
    { state: 'reward', selector: '#toast.show .achtoast .ts', text: () => t('referral.toastSub', { n: 2 }) },
    { state: 'opens-tab', selector: '#pf-tab-invite[aria-selected=true]', absent: '#toast .toast-item', act: () => click('#toast .toast-item') },
  ], async fixture => {
    const [{ toast }, { referralRewardToast }] = await Promise.all([import('../../../src/ui/components/toast'), import('../../../src/ui/screens/referral')]);
    const profile = await mountProfileHandle(fixture, 'settings', { account: 'signed-in', referral: inviteView([INVITE_ROWS.paid]) });
    toast(referralRewardToast(2, () => { fixture.emit({ name: 'referrals.open' }); profile.reopen('invite'); }, () => true));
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
    ], mount: fixture => mountProfileScreen(fixture, 'settings'),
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
    const [{ mountInventory }, { buy, buyStatus }, { equip }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/profile/shop'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, inventory: ['bumps', 'shellnecklace'], skinParts: [], gold: 500 }),
    ]);
    const p = model.ctx.session.profile!, stats = model.ctx.session.stats[p.id];
    const screen = mountInventory(cardRoot(), { ...model.ctx,
      actions: { ...model.ctx.actions, buyItem(id) {
        if (buyStatus(p, stats, id).kind !== 'buyable') return false;
        buy(p, stats, id); fixture.emit({ name: 'profile.buy', value: id }); return true;
      } },
      profileActions: { ...model.ctx.profileActions, equip(id) { p.skin = equip(p, id); fixture.emit({ name: 'profile.equip', value: id }); } },
    });
    model.ctx.router.register(screen.def, screen.el);
    screen.show({ tab: 'featured' });
  },
};
/** Safe ports over the actual wardrobe, purchase rules and set/equipment model. */
async function mountWardrobeShowcase(fixture: FixtureContext, options: { seasons: readonly import('../../../src/data/seasons').SeasonId[]; tab: string; owned?: readonly string[]; gold?: number }): Promise<void> {
  const [{ mountInventory }, { buy, buyStatus, buySet, setBuyStatus }, { equip, equipBall, equipSet }, { colorOfItem }, model] = await Promise.all([
    import('../../../src/ui/screens/inventory'), import('../../../src/profile/shop'), import('../../../src/profile/inventory'), import('../../../src/data/items'),
    screenModel(fixture, { profile: true, inventory: ['bumps', ...options.owned ?? []], skinParts: [], gold: options.gold ?? 1000 }),
  ]);
  const p = model.ctx.session.profile!, stats = model.ctx.session.stats[p.id];
  const screen = mountInventory(cardRoot(), { ...model.ctx,
    query: { ...model.ctx.query, itemSeasons: () => options.seasons, itemSeasonRemaining: () => 3 * 86400000 + 4 * 3600000 + 12 * 60000 + 9000 },
    actions: { ...model.ctx.actions, buyItem(id) {
      if (buyStatus(p, stats, id, options.seasons).kind !== 'buyable') return false;
      buy(p, stats, id, options.seasons); fixture.emit({ name: 'profile.buy', value: id }); return true;
    } },
    profileActions: { ...model.ctx.profileActions, equip(id) {
      const color = colorOfItem(id);
      if (color) { p.color = color; delete p.colorRandom; }
      else if (id.startsWith('ball:')) { p.ball = equipBall(p, id); delete p.ballRandom; }
      else p.skin = equip(p, id);
      fixture.emit({ name: 'profile.equip', value: id });
    } },
    sets: { list: COSMETIC_SETS, buySet(id) {
      const set = COSMETIC_SETS.find(set => set.id === id)!;
      if (setBuyStatus(p, stats, set, options.seasons).kind !== 'buyable') return false;
      buySet(p, stats, id, options.seasons); fixture.emit({ name: 'profile.buySet', value: id }); return true;
    }, equipSet(id) {
      const loadout = equipSet(p, id); p.skin = loadout.skin;
      if (loadout.color) { p.color = loadout.color; delete p.colorRandom; }
      if (loadout.ball) { p.ball = loadout.ball; delete p.ballRandom; }
      fixture.emit({ name: 'profile.equipSet', value: id });
    } },
  });
  model.ctx.router.register(screen.def, screen.el);
  screen.show();
  click(`#inv-cats [data-chip="${options.tab}"]`);
}
const wardrobeShowcases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-seasonal'), title: 'Wardrobe · Winter · owned and unowned',
    description: `Winter has its own countdown and canonical wardrobe tiles, including the owned Santa hat and unowned present ball. Buy uses the shared item bar. ${NOTE}`,
    expectations: [
      { state: 'winter-tab', selector: '#inv-cats [data-chip="seasonal:winter"].on' },
      { state: 'countdown', selector: '#inv-grid > .inv-countdown[data-season="winter"]', text: '3d 04:12:09' },
      { state: 'owned', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="santahat"])' },
      { state: 'unowned', selector: '#inv-grid .inv-tile.locked:has([data-part="ball:present"])' },
      { state: 'preview', selector: '#inv-buy:not(:disabled)', act: () => click('#inv-grid [data-part="ball:present"]') },
      { state: 'bought', selector: '#inv-grid .inv-tile:not(.locked):has([data-part="ball:present"])', act: () => {
        if (document.querySelector('#inv-grid .inv-tile.locked:has([data-part="ball:present"])')) {
          if (document.getElementById('inv-foot')?.hidden) click('#inv-grid [data-part="ball:present"]');
          click('#inv-buy');
        }
      } },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['winter'], tab: 'seasonal:winter', owned: ['santahat'] }),
  },
  {
    ...invMeta, ...decl('wardrobe-season-overlap'), title: 'Wardrobe · Christmas and Winter',
    description: `Overlapping seasons remain separate tabs before Sets and the item categories. Each tab shows only its season's items and one countdown. ${NOTE}`,
    expectations: [
      { state: 'season-tabs', selector: '#inv-cats [data-chip="featured"] + [data-chip="seasonal:christmas"] + [data-chip="seasonal:winter"] + [data-chip="sets"]' },
      { state: 'winter-isolated', selector: '#inv-grid [data-part="santahat"]', absent: '#inv-grid [data-part="treestar"]', act: () => click('#inv-cats [data-chip="seasonal:winter"]') },
      { state: 'christmas-isolated', selector: '#inv-grid [data-part="treestar"]', absent: '#inv-grid [data-part="santahat"]', act: () => click('#inv-cats [data-chip="seasonal:christmas"]') },
    ],
    mount: fixture => mountWardrobeShowcase(fixture, { seasons: ['christmas', 'winter'], tab: 'seasonal:winter' }),
  },
];
async function mountWardrobe(fixture: FixtureContext, options: ScreenOptions, withHome = false, live?: { mode: 'live' | 'offline'; busy?: boolean }): Promise<void> {
  const [{ mountInventory }, model] = await Promise.all([import('../../../src/ui/screens/inventory'), screenModel(fixture, { profile: true, ...options })]);
  if (withHome) {
    const { mountMainMenu } = await import('../../../src/ui/screens/main-menu');
    const home = mountMainMenu(document.getElementById('menu')!, model.ctx);
    model.ctx.router.register(home.def, home.el);
  }
  // #1346: the server owns this profile's economy; the screen only reads the mode and the server's gold.
  const gold = model.ctx.session.stats[model.ctx.session.profile!.id]?.gold ?? 0;
  const inventory = mountInventory(cardRoot(), live ? { ...model.ctx, economy: { shown: () => ({ gold, xp: 0, pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false } } : model.ctx);
  model.ctx.router.register(inventory.def, inventory.el);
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
/** The footer (#1556, one bar with the shop since #1683) in each of its states, on both front-display sizes. */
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
  'level-lock': { state, selector: '#inv-buy:disabled', text: () => t('screens.inv.levelLocked', { n: 10 }) },
  purchase: { state, selector: '#inv-foot:not([hidden]) .item-foot-price:not(:empty)', absent: '#inv-vbar:not([hidden])' },
}[kind]);
const wardrobeSizeCases: LibraryCase[] = [
  {
    ...invMeta, ...decl('wardrobe-sizes'), title: 'Wardrobe · target screen sizes',
    description: `One frame per target size (#1556), each with an owned cap colour picked: the name, rarity and "Owned" as a caption above one row of colour strip, Equip and Cancel (#1683), one full row of items above it, gold and "Rarity ?" above the figure. 382×678 carries the home-screen bottom inset of 34 px. ${NOTE}`,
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
        screenModel(fixture, { profile: true, inventory: ['bumps', 'cap', 'cap:rot'], skinParts: ['cap:rot'], gold: 500 }),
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
      // A colour that unlocks at a level shows the level in place of a price (cap:gold at level 10).
      { state: 'bar-level-lock', selector: '#inv-vbar .vsw:has(.inv-sw[data-id="cap:gold"]) small', text: () => t('screens.inv.levelLocked', { n: 10 }), act: openVariantBar },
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
    ...invMeta, ...decl('wardrobe-footer-states'), title: 'Wardrobe · footer states (shared with the shop)',
    description: `The wardrobe footer is the shop's selected-item bar (#1683, case item-bar): colour swatches, name with rarity badge, price or "Owned" and one primary action. A locked item shows its price and Buy (affordable) or the missing gold (too expensive); an owned item shows Equip and only that button wears it; the worn item shows a disabled Equipped. Selecting only changes the preview. ${NOTE}`,

    obligations: ['The shop footer shows the not-owned, affordable and too-expensive states in shop-selected and shop-too-expensive; an owned item leaves the shop, so Equip and Equipped exist only in the wardrobe.'],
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
    ...invMeta, ...decl('wardrobe-categories'), title: 'Wardrobe · every category', description: `One chip per item slot plus balls, in the shared scrolling chip row of the shop (#1122). ${NOTE}`,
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
      { state: 'chip-order', selector: ['featured', 'color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(cat => `.chip[data-chip="${cat}"]`).reduce((chain, sel, i) => (i ? `${chain} + ${sel}` : `#inv-cats > ${sel}:first-child`), '') },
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
        // #1236: an unowned seasonal colour has no tile in the wardrobe; the shop sells it in season.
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
    ...invMeta, ...decl('wardrobe-tile-states'), title: 'Wardrobe · tile states', description: `Colour tile states (#565, #577, #1122): worn (blue edge and a check), owned, locked (dashed, dimmed, with a lock and its price) and the leading Zufall tile with a dice. ${NOTE}`,
     obligations: ['Level-locked parts are locked colours of a sold part, so they show in the variant bar (wardrobe-variant-bar), not as tiles.'],
    expectations: [
      { state: 'tile-worn', selector: '#inv-grid .inv-tile.on:not(.locked) .inv-main[data-part][aria-pressed="true"] + .inv-check, #inv-grid .inv-tile.on .inv-check' },
      { state: 'tile-owned', selector: '#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part][aria-pressed="false"]' },
      { state: 'tile-locked', selector: '#inv-grid .inv-tile.locked .inv-main[aria-pressed="false"] .inv-lock' },
      { state: 'tile-random', selector: '#inv-grid .inv-main[data-part="random"] .inv-dice' },
    ],
    async mount(fixture) { await mountWardrobe(fixture, { inventory: ['bumps'], gold: 500 }); click('#inv-cats [data-chip="color"]'); },
  },
  {
    ...invMeta, ...decl('wardrobe-sheet'), title: 'Wardrobe · sheet and side panel', description: `The wardrobe in the new look (#1122): sand fill, ink edge, title ribbon, close X, the gold balance on the ribbon's left and "Rarity ?" on its right (#1238); below 560px wide both become the sheet's first line. Portrait phones (390×844) show the bottom sheet, landscape and desktop the side panel; the scene behind is not dimmed. Pick the viewport preset to compare. A worn, an owned and a locked tile are on show. ${NOTE}`,

    obligations: ['Sheet versus side panel geometry and the 180px grid minimum are asserted in tests/ui-library/wardrobe-sheet.spec.ts at 390×844, 844×390 and 320×568.'],
    expectations: [
      { state: 'sheet-ribbon', selector: '.cardwrap > .ptitle #m-title', text: 'Wardrobe' },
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
    ...invMeta, ...decl('wardrobe-rarity-help'), title: 'Wardrobe · rarity legend',
    description: `"Rarity ?" in the header opens the legend (#1238): four tiers by icon and name, no prices. The cards show their tier by the border colour only, without a badge (#1353). Pick 500×900 or 390×844 to see the header row inside the sheet. ${NOTE}`,

    expectations: [
      { state: 'sheet-rarity-help', selector: '#m-inventory > .ov-head > #inv-rarity-help .helpbtn.captioned[aria-expanded="true"]' },
      { state: 'header-opens-legend', selector: '#inv-rarity-help .helppanel:not([hidden]) .rarity-help-row[data-rarity="pearl"]', absent: '#inv-grid .rarity-pill' },
    ],
    async mount(fixture) {
      await mountWardrobe(fixture, { inventory: OWNED, skinParts: ['cap:rot'], gold: 500 });
      click('#inv-cats [data-chip="head-top"]');
      click('#inv-rarity-help .helpbtn');
    },
  },
];

// ---------------------------------------------------------------- Shop (#1061; New, Seasonal and Sets only since #1684)
/** Fixed local calendar date per case, so the winter offer never depends on the real clock. */
const shopMonth = { 'in-season': 12, 'out-of-season': 7 } as const;
/** Owned in every shop case: one top hat colour (a mixed part: the other colours are still on sale) and every Robin Hood hat colour
 * (fully bought, shown as owned, #1684). Both are in the newest release, so the New tab shows both cases. */
const SHOP_OWNED = ['bumps', 'tophat', 'robinhoodhat', 'robinhoodhat:braun', 'robinhoodhat:grau'];
const SHOP_REMAINING_MS = ((3 * 24 + 4) * 60 + 12) * 60_000 + 9_000;
/** Ownership on the New tab, which lists only the newest release: a fully bought part stays as an owned card without a price or a selection. */
const featuredOwnership = [
  { state: 'variants-bought', selector: '#shop-grid .shopitem[data-part="tophat"] .shop-dots' },
  { state: 'variants-bought', selector: '#shop-grid .shopitem[data-part="tophat"]', absent: '#shop-grid .inv-sw, #shop-grid [data-buy]' },
  { state: 'fully-owned-marked', selector: '#shop-grid div.shopitem.owned[data-part="robinhoodhat"] .shop-owned', text: () => t('screens.shop.owned'),
    absent: '#shop-grid button.shopitem[data-part="robinhoodhat"], #shop-grid .shopitem[data-part="robinhoodhat"] .shop-price' },
];
interface ShopCaseOptions { /** The server owns the profile's economy (#1346): `offline` cannot be reached, `busy` has a purchase in flight. */ economy?: { mode: 'live' | 'offline'; busy?: boolean }; help?: boolean; tab?: ShopTabId; day?: number; gold?: number;
  /** Catalogue cut at this release: New then lists that release, a fixed long sample whose states need variants (#1729). */
  featuredUpTo?: string; everythingBought?: boolean; select?: string;
  /** The device setting "Show owned items in the shop" (#1967); off, the production default, hides complete sets and fully bought parts. */
  showOwned?: boolean;
  /** Further owned items beside SHOP_OWNED (#2079: a bought winter part on the Seasonal tab). */
  own?: readonly string[];
  sets?: { own?: readonly string[]; ownAll?: boolean; /** Every part of this category's sets owned (#2157 hidden category). */ ownCategory?: string; /** Only these sets in the port (#1734 one-category sample). */ only?: readonly string[] } }
/** Set offers of the mounted sets case, read lazily by the price expectations. */
const setOffers = new Map<string, { price: number; fullPrice: number }>();
async function mountShopCase(fixture: FixtureContext, season: keyof typeof shopMonth, options: ShopCaseOptions = {}): Promise<void> {
  const [{ mountShop }, { activeSeasons }, { buySet, saleCatalogue, setBuyStatus }, { COSMETIC_SETS, cosmeticSetById }, { setOffer }] = await Promise.all([
    import('../../../src/ui/screens/shop'), import('../../../src/data/seasons'), import('../../../src/profile/shop'),
    import('../../../src/data/cosmetic-sets'), import('../../../src/profile/cosmetic-sets'),
  ]);
  const seasons = activeSeasons(2026, shopMonth[season], options.day ?? 1);
  const ownSets = options.sets?.ownAll ? COSMETIC_SETS.flatMap(s => s.items)
    : options.sets?.ownCategory ? COSMETIC_SETS.filter(s => s.category === options.sets!.ownCategory).flatMap(s => s.items) : options.sets?.own ?? [];
  const inventory = options.everythingBought ? saleCatalogue().map(i => i.id) : [...new Set([...SHOP_OWNED, ...options.own ?? [], ...ownSets])];
  const model = await screenModel(fixture, { profile: true, gold: options.gold ?? 500, inventory });
  const p = model.ctx.session.profile!;
  model.ctx.session.showOwnedInShop = options.showOwned ?? false;
  setOffers.clear();
  for (const set of COSMETIC_SETS) setOffers.set(set.id, setOffer(p.inventory, set, seasons));
  const gold = options.gold ?? 500, live = options.economy;
  const shop = mountShop(cardRoot(), { ...model.ctx,
    ...live ? { economy: { shown: () => ({ gold, xp: 0, pending: 0 }), mode: () => live.mode, busy: () => live.busy ?? false } } : {},
    // A fixed remaining time keeps the countdown the same on every run: 3d 04:12:09.
    query: { itemSeasons: () => seasons, itemSeasonRemaining: () => SHOP_REMAINING_MS, blobColor: i => model.ctx.query.blobColor(i) },
    ...options.featuredUpTo ? { newUpTo: options.featuredUpTo } : {},
    // The sets port calls the real buySet on the fixture profile (#1282); the game passes app/profile-service.ts `buySet` through UiContext.sets.
    ...options.sets ? { sets: { list: options.sets.only ? COSMETIC_SETS.filter(s => options.sets!.only!.includes(s.id)) : COSMETIC_SETS, buySet(id: string) {
      const set = cosmeticSetById(id), stats = model.ctx.session.stats[p.id];
      if (!set || setBuyStatus(p, stats, set, seasons).kind !== 'buyable') return false;
      buySet(p, stats, id, seasons); fixture.emit({ name: 'profile.buySet', value: id }); return true;
    } } } : {},
  });
  model.ctx.router.register(shop.def, shop.el);
  shop.open(options.tab);
  if (options.select) click(`#shop-grid .shopitem[data-part="${options.select}"]`);
  if (options.help) click('#shop-rarity-help .helpbtn');
}
const shopMeta = {
  group: 'Screens', owners: ['m-shop'], sources: [src('shop.ts', 'mountShop', '#shop-grid'), { file: 'src/profile/shop.ts', symbol: 'featuredShop / shopTabs' }],
  capabilities: 'Production shop factory with real catalog data and a fixed local calendar date; the New, Seasonal and Sets chips are the shared chip-row component.',
  obligations: ['Buying is a fixture port that emits profile.buy; the purchase itself (selection clears, item leaves, focus moves) is covered by the unit tests. Inspect at desktop (1280×800), phone (390×844) and 320px viewport presets.'],
} as const;
/** The New-tab cases show the catalogue as of this release: a long list with colours, so their states and the card-height
 * specs do not move with each new release (the live game lists the newest one; the Shark set made it two plain items, #1729). */
const FEATURED_SAMPLE = '0.17.0';
/** The one empty state of a fully bought tab (#2071): the shopping-bag icon over the own-everything line. */
const emptyState = (at: string) => `${at} > .shop-empty-ic[aria-hidden="true"] > svg`;
const shopInSeason: LibraryCase = {
  ...shopMeta, ...decl('shop-featured-in-season'), title: 'Shop · New · winter (December)',
  description: `Default New tab in December: "Just arrived" lists the newest release only (the winter items sit in the Seasonal tab), one tile per part with no buy button. The shop has no category tabs (#1684): single items are bought in the wardrobe. The profile owns one top hat colour (its tile shows dots for the other colours only) and every Robin Hood hat colour (an owned card, since "Show owned items in the shop" is on here; off, see Shop · New · owned hidden). The catalogue ends at release ${FEATURED_SAMPLE}, a fixed sample. ${NOTE}`,

  expectations: [
    { state: 'featured-tab', selector: '#shop-cats [data-chip="featured"].on[aria-selected="true"]', text: () => t('screens.shop.new') },
    { state: 'seasonal-chip', selector: '#shop-cats [data-chip="seasonal:winter"]' },
    { state: 'no-category-chips', selector: '#shop-cats [data-chip]', absent: ['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].map(c => `#shop-cats [data-chip="${c}"]`).join(', ') },
    { state: 'seasonal-apart', selector: '#shop-grid .shop-sec', absent: '.shopitem[data-part="santahat"], .shopitem[data-part="ball:present"], .shop-countdown' },
    { state: 'new-release', selector: '#shop-grid [data-part="knighthelmet"]' }, { state: 'new-release', selector: '#shop-grid [data-part="ball:pizza"]' },
    { state: 'new-release', selector: '#shop-grid [data-part="necktie"]' },
    ...featuredOwnership,
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE, showOwned: true }),
};
/** #1967: the production default hides a fully bought part; a part with colours left keeps its tile. */
const shopOwnedHidden: LibraryCase = {
  ...shopMeta, ...decl('shop-owned-hidden'), title: 'Shop · New · owned hidden (default)',
  description: `Default New tab with "Show owned items in the shop" off (the device default, #1967): the fully bought Robin Hood hat has no card; the top hat, with colours still on sale, keeps its tile. The catalogue ends at release ${FEATURED_SAMPLE}, a fixed sample. ${NOTE}`,
  expectations: [
    { state: 'owned-hidden', selector: '#shop-grid button.shopitem[data-part="tophat"]', absent: '#shop-grid [data-part="robinhoodhat"], #shop-grid .shopitem.owned' },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE }),
};
const shopSeasonalTab: LibraryCase = {
  ...shopMeta, ...decl('shop-seasonal-in-season'), title: 'Shop · Seasonal tab · winter (December)',
  description: `Seasonal tab right after New in December: every winter item on sale, one countdown above the item list and no tile countdown ("Ends in 3d 04:12:09"; fixed here, live in the game). ${NOTE}`,

  expectations: [
    { state: 'seasonal-tab', selector: '#shop-cats [data-chip="seasonal:winter"].on[aria-selected="true"]', absent: '#shop-cats [data-chip="featured"].on' },
    { state: 'seasonal-offer', selector: '#shop-grid [data-part="santahat"]' }, { state: 'seasonal-offer', selector: '#shop-grid [data-part="ball:present"]' },
    { state: 'seasonal-offer', selector: '#shop-grid [data-part="color:Schneemann"]' },
    { state: 'season-label', selector: '.shopitem[data-part="santahat"] .shop-season', text: () => t('screens.shop.season.winter') },
    { state: 'countdown', selector: '#shop-grid > .shop-countdown', text: () => t('screens.shop.endsIn', { time: '3d 04:12:09' }) },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter' }),
};
/** #2071: a season tab whose items are all bought keeps its countdown, but never shows it alone. */
const shopSeasonalComplete: LibraryCase = {
  ...shopMeta, ...decl('shop-seasonal-complete'), title: 'Shop · Seasonal tab · everything bought',
  description: `The player owns every winter item in December: the Seasonal tab keeps its chip and countdown, and the empty state (shopping-bag icon and a line that says the player owns everything here) follows it, announced once (role="status"). The same empty state ends a complete New tab (Shop · everything bought · owned hidden) and a complete set section (Shop · Sets tab · complete sets hidden). ${NOTE}`,
  expectations: [
    { state: 'event-tab-complete', selector: '#shop-cats [data-chip="seasonal:winter"].on[aria-selected="true"]' },
    { state: 'event-tab-complete', selector: '#shop-grid > .shop-countdown + .shop-empty[role="status"] > p', text: () => t('screens.shop.ownAll'), absent: '#shop-grid .shopitem, #shop-foot:not([hidden])' },
    { state: 'event-tab-complete', selector: emptyState('#shop-grid > .shop-countdown + .shop-empty') },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', everythingBought: true }),
};
/** #2079: season tabs follow "Show owned items in the shop" like New. The Santa hat, a winter part without colours, is bought. */
const shopSeasonalOwnedShown: LibraryCase = {
  ...shopMeta, ...decl('shop-seasonal-owned-shown'), title: 'Shop · Seasonal tab · owned shown',
  description: `Seasonal tab in December with "Show owned items in the shop" on: the bought Santa hat stays as an owned card (no price, no selection, as on New); the other winter parts keep their tiles under the countdown. ${NOTE}`,
  expectations: [
    { state: 'season-owned-shown', selector: '#shop-grid div.shopitem.owned[data-part="santahat"] .shop-owned', text: () => t('screens.shop.owned'),
      absent: '#shop-grid button.shopitem[data-part="santahat"], #shop-grid .shopitem[data-part="santahat"] .shop-price, #shop-grid .shop-empty' },
    { state: 'season-owned-shown', selector: '#shop-grid > .shop-countdown ~ button.shopitem[data-part="ball:present"]' },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', own: ['santahat'], showOwned: true }),
};
const shopSeasonalOwnedHidden: LibraryCase = {
  ...shopMeta, ...decl('shop-seasonal-owned-hidden'), title: 'Shop · Seasonal tab · owned hidden (default)',
  description: `Seasonal tab in December with "Show owned items in the shop" off (the device default): the bought Santa hat has no card; the other winter parts keep their tiles under the countdown. ${NOTE}`,
  expectations: [
    { state: 'season-owned-hidden', selector: '#shop-grid > .shop-countdown ~ button.shopitem[data-part="ball:present"]', absent: '#shop-grid [data-part="santahat"], #shop-grid .shopitem.owned' },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', own: ['santahat'] }),
};
const shopOverlappingSeasons: LibraryCase = {
  ...shopMeta, ...decl('shop-overlapping-seasons'), title: 'Shop · Christmas and winter tabs',
  description: 'December 20: Christmas and Winter have separate named tabs. Each tab has one countdown above its own items; the default remains New.',
  expectations: [
    { state: 'season-tabs', selector: '#shop-cats [data-chip="seasonal:christmas"]', text: () => t('screens.shop.seasonName.christmas') },
    { state: 'season-tabs', selector: '#shop-cats [data-chip="seasonal:winter"].on', text: () => t('screens.shop.seasonName.winter') },
    { state: 'season-isolated', selector: '#shop-grid [data-part="santahat"]', absent: '#shop-grid [data-part="treestar"], .shopitem .shop-countdown' },
    { state: 'single-countdown', selector: '#shop-grid > .shop-countdown[data-season="winter"]' },
  ],
  mount: fixture => mountShopCase(fixture, 'in-season', { day: 20, tab: 'seasonal:winter' }),
};
const shopOutOfSeason: LibraryCase = {
  ...shopMeta, ...decl('shop-featured-out-of-season'), title: 'Shop · New · out of season (July)',
  description: `Default New tab in July: only the "Just arrived" section shows; winter items are absent. Bought colours do not show; with "Show owned items in the shop" on, a fully bought part stays as an owned card. The catalogue ends at release ${FEATURED_SAMPLE}, a fixed sample. ${NOTE}`,

  expectations: [
    { state: 'featured-tab', selector: '#shop-cats [data-chip="featured"].on' },
    { state: 'new-release', selector: '#shop-grid [data-part="knighthelmet"]' },
    { state: 'winter-absent', selector: '#shop-grid .shop-sec', absent: '.shopitem[data-part="santahat"]' },
    { state: 'seasonal-chip-absent', selector: '#shop-cats [data-chip="featured"]', absent: '#shop-cats [data-chip="seasonal:winter"]' },
    ...featuredOwnership,
  ],
  mount: fixture => mountShopCase(fixture, 'out-of-season', { featuredUpTo: FEATURED_SAMPLE, showOwned: true }),
};
const shopSelected: LibraryCase[] = [
  {
    ...shopMeta, ...decl('shop-rarity-help'), title: 'Shop · rarity legend',
    description: 'The coloured borders (no badge on the cards, #1353), the tier pill in the footer name and the selected ring; "Rarity ?" at the right of the header opens the legend of the four tiers, without prices (#1238). Pick 500×900 or 390×844 for the header row and the three-column grid of narrow screens.',

    expectations: [
      { state: 'rarity-help', selector: '#shop-rarity-help .helpbtn[aria-expanded="true"]' },
      { state: 'rarity-header', selector: '#m-shop > .ov-head > .gold-chip + #shop-rarity-help .helpbtn.captioned', absent: '#shop-rarity-help .rarity-help-note' },
      { state: 'rarity-selected', selector: '#shop-grid .shopitem.on[data-rarity="pebble"]', absent: '#shop-grid .rarity-pill' },
      ...(['pebble', 'shell', 'starfish', 'pearl'] as const).map(rarity => ({ state: `rarity-${rarity}`, selector: `#shop-rarity-help .rarity-help-row[data-rarity="${rarity}"]` })),
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', select: 'earmuffs', help: true }),   // near the top: a selection that scrolls the card would close the legend
  },
  {
    ...shopMeta, ...decl('shop-selected'), title: 'Shop · tile selected, footer buys',
    description: `A Santa hat tile on the Seasonal tab is selected: the tile gets the blue frame and the sticky footer shows the item, its price and Kaufen. The tiles have no buy button of their own. ${NOTE}`,

    expectations: [
      { state: 'selected-tile', selector: '#shop-grid .shopitem.on[data-part="santahat"][aria-pressed="true"]', absent: '#shop-grid [data-buy]' },
      { state: 'footer-buy', selector: '#shop-foot:not([hidden]) #shop-buy[data-buy="santahat"]:not(:disabled)', text: () => t('screens.shop.buy') },
      { state: 'footer-buy', selector: '#shop-foot .item-foot-line .item-foot-name + .item-foot-price:not(.short)' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', select: 'santahat' }),
  },
  {
    ...shopMeta, ...decl('shop-too-expensive'), title: 'Shop · too expensive item selected',
    description: `The player has no gold: the pizza ball tile of the New tab stays selectable, the footer price turns to the warning colour and the button is disabled and names the missing amount. ${NOTE}`,

    expectations: [
      { state: 'too-expensive', selector: '#shop-grid .shopitem.on[data-part="ball:pizza"]' },
      { state: 'too-expensive', selector: '#shop-foot .shop-price.short' },
      { state: 'too-expensive', selector: '#shop-buy:disabled', text: 'Gold' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE, gold: 0, select: 'ball:pizza' }),
  },
  {
    ...shopMeta, ...decl('shop-variants-bought'), title: 'Shop · part with some colours bought',
    description: `The top hat of the New tab with the base colour bought: the tile shows dots for the colours still on sale only, the first of them is preselected, and the footer offers just those colours. ${NOTE}`,

    expectations: [
      { state: 'variants-bought', selector: '#shop-grid .shopitem.on[data-part="tophat"] .shop-dots' },
      { state: 'colour-choice', selector: '#shop-foot #shop-colors.item-bar-strip .inv-sw.on[data-id="tophat:grau"]', absent: '#shop-foot [data-id="tophat"]' },
      { state: 'colour-choice', selector: '#shop-buy[data-buy="tophat:grau"]:not(:disabled)' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE, select: 'tophat' }),
  },
  {
    ...shopMeta, ...decl('shop-all-owned'), title: 'Shop · everything bought',
    description: `The player owns everything on sale (#1684 AC-4): the shop entry stays and the New tab still lists the newest release, every part as an owned card while "Show owned items in the shop" is on; the active season tab stays. ${NOTE}`,

    expectations: [
      { state: 'new-tab-kept', selector: '#shop-cats:not([hidden]) [data-chip="featured"].on', absent: '#shop-grid .shop-empty' },
      { state: 'owned-marked', selector: '#shop-grid div.shopitem.owned[data-part="knighthelmet"] .shop-owned', text: () => t('screens.shop.owned'), absent: '#shop-grid button.shopitem, #shop-foot:not([hidden])' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE, everythingBought: true, showOwned: true }),
  },
  {
    ...shopMeta, ...decl('shop-all-owned-hidden'), title: 'Shop · everything bought · owned hidden (default)',
    description: `The player owns everything on sale and "Show owned items in the shop" is off (#1967 AC-4): the New tab keeps its chip and heading, and the empty state (icon and a line that says the player owns everything here) replaces an empty area (#2071). ${NOTE}`,
    expectations: [
      { state: 'item-tab-complete', selector: '#shop-cats:not([hidden]) [data-chip="featured"].on' },
      { state: 'item-tab-complete', selector: '#shop-grid > h2.shop-sec + .shop-empty[role="status"] > p', text: () => t('screens.shop.ownAll'), absent: '#shop-grid .shopitem' },
      { state: 'item-tab-complete', selector: emptyState('#shop-grid > h2.shop-sec + .shop-empty') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { featuredUpTo: FEATURED_SAMPLE, everythingBought: true }),
  },
  {
    ...shopMeta, ...decl('shop-all-bought'), title: 'Shop · no tab left',
    description: `No tab is left (July: no season; no Sets tab; the New tab capped before the first release, the fixture's way to empty it): the chip row hides and the grid shows the same empty state as a complete tab, with the everything-bought text, announced once (role="status", #2071). ${NOTE}`,
    expectations: [
      { state: 'shop-complete', selector: '#shop-cats[hidden]' },
      { state: 'shop-complete', selector: '#shop-grid > .shop-empty[role="status"]:only-child > p', text: () => t('screens.shop.allBought'), absent: '#shop-grid .shopitem, #shop-foot:not([hidden])' },
      { state: 'shop-complete', selector: emptyState('#shop-grid > .shop-empty') },
    ],
    mount: fixture => mountShopCase(fixture, 'out-of-season', { featuredUpTo: '0.0.0' }),
  },
];
// ---------------------------------------------------------------- Shop · cosmetic sets (#1282, T1: library only)
const goldText = (n: number) => t('screens.common.gold', { n });
/** The spoken state of one set part, as setPartsSpoken writes it. */
const partSpoken = (id: string, owned: boolean) => () => `${itemLabel(id)}: ${t(owned ? 'screens.shop.owned' : 'screens.shop.notOwned')}`;
const setPrice = (id: string) => () => goldText(setOffers.get(id)!.price);
const setFull = (id: string) => () => goldText(setOffers.get(id)!.fullPrice);
const setCard = (id: string, tag = '') => `#shop-grid ${tag}.shop-set[data-part="set:${id}"]`;
const setSave = (id: string) => () => t('screens.shop.setSave', { gold: goldText(setOffers.get(id)!.fullPrice - setOffers.get(id)!.price) });
/** The buy bar of a selected set (#1966): every part with its single price, the owned ones struck through, the price against the sum and the saving. */
function setBarExpectations(id: string, owned: readonly string[]): StateExpectation[] {
  const state = owned.length ? 'set-bar-some-owned' : 'set-bar-none-owned', bar = '#shop-foot:not([hidden])';
  const parts = COSMETIC_SETS.find(s => s.id === id)!.items;
  return [
    { state, selector: `${bar} .item-bar-strip:not([hidden])[role="group"]` },
    ...parts.map((part, i): StateExpectation => ({ state, selector: `${bar} .item-bar-strip > ${owned.includes(part) ? 's.set-part.owned' : 'span.set-part'}:nth-child(${i + 1})`,
      text: () => `${itemLabel(part)}${goldText(cosmeticById(part)!.price)}` })),
    ...owned.length ? [] : [{ state, selector: bar, absent: `${bar} .set-part.owned` }],
    { state, selector: `${bar} .item-foot-price:not(.short)`, text: setPrice(id) },
    { state, selector: `${bar} s.item-foot-full`, text: setFull(id) },
    { state, selector: `${bar} .item-foot-save`, text: setSave(id) },
    { state, selector: `${bar} #shop-buy[data-buy-set="${id}"]:not(:disabled)`, text: () => t('screens.shop.buy') },
  ];
}
const setsMeta = {
  ...shopMeta, sources: [src('shop.ts', 'mountShop / setCardHtml', '#shop-grid .shop-set'), { file: 'src/profile/cosmetic-sets.ts', symbol: 'setOffer' }, { file: 'src/profile/shop.ts', symbol: 'setBuyStatus / buySet' }],
  obligations: ['The game passes the same sets port through UiContext.sets (#1282). Buying runs the real buySet on the fixture profile. Inspect at desktop (1280×800), phone (390×844) and 320px viewport presets.'],
} as const;
const shopSets: LibraryCase[] = [
  {
    ...setsMeta, ...decl('shop-sets'), title: 'Shop · Sets tab · winter (December)',
    description: `The Sets tab after New and Seasonal: one item-sized card per set on sale, with one dressed wobble, its rarest part’s rarity, the set price (20 % off the missing parts, rounded down) and the single prices struck through. The player owns the Santa beard, so Santa costs less. Select a card to buy in the footer; a bought set leaves the view (#1967) and focus moves to the next card. ${NOTE}`,

    expectations: [
      { state: 'set-with-colour', selector: `${setCard('snowman')} canvas[data-set-thumb*="color:Schneemann"]` },
      { state: 'set-with-colour', selector: `${setCard('snowman')} > .sr-only`, text: partSpoken('color:Schneemann', false) },
      { state: 'set-with-ball', selector: `${setCard('snowman')} canvas[data-set-thumb*="ball:snowball"]` },
      { state: 'set-with-ball', selector: `${setCard('snowman')} > .sr-only`, text: partSpoken('ball:snowball', false) },
      // #1944: permanent sets with a matching colour or ball show them on the card too (Sandcastle, Frog, Hawaii).
      { state: 'set-with-colour', selector: `${setCard('sandcastle')} canvas[data-set-thumb*="color:Sand"]` },
      { state: 'set-with-colour', selector: `${setCard('frog')} canvas[data-set-thumb*="color:Frosch"]` },
      { state: 'set-with-ball', selector: `${setCard('sandcastle')} canvas[data-set-thumb*="ball:beach"]` },
      { state: 'set-with-ball', selector: `${setCard('hawaii')} canvas[data-set-thumb*="ball:coconut"]` },
      { state: 'sets-chip', selector: '#shop-cats [data-chip="sets"].on[aria-selected="true"]', text: () => t('screens.shop.sets'), absent: '#shop-cats [data-chip="featured"].on' },
      { state: 'set-cards', selector: setCard('santa'), text: () => t('screens.cosmeticSet.santa') }, { state: 'set-cards', selector: setCard('elf'), text: () => t('screens.cosmeticSet.elf') },
      { state: 'set-cards', selector: `${setCard('santa')} canvas[data-set-thumb="santahat santabeard santaoutfit"]` }, { state: 'set-cards', selector: `${setCard('elf')} canvas[data-set-thumb="elfhat elfoutfit"]` },
      // A permanent set (#1686) is on sale in December too; a set names one colour, the Lifeguard the red cap.
      { state: 'set-cards', selector: setCard('lifeguard'), text: () => t('screens.cosmeticSet.lifeguard') }, { state: 'set-cards', selector: `${setCard('lifeguard')} canvas[data-set-thumb="cap:rot lifeguardswimsuit whistle"]` },
      // The spoken line names each part with its state: the owned beard and the missing hat (#1835).
      { state: 'set-part-owned', selector: `${setCard('santa')} > .sr-only`, text: partSpoken('santabeard', true), absent: `${setCard('elf')} .shop-set-done` },
      { state: 'set-part-owned', selector: `${setCard('santa')} > .sr-only`, text: partSpoken('santahat', false) },
      { state: 'set-price', selector: `${setCard('santa')} .shop-price`, text: setPrice('santa') }, { state: 'set-price', selector: `${setCard('santa')} s.shop-set-full`, text: setFull('santa') },
      { state: 'set-price', selector: `${setCard('elf')} .shop-price`, text: setPrice('elf') }, { state: 'set-price', selector: `${setCard('elf')} s.shop-set-full`, text: setFull('elf') },
      { state: 'set-selected', selector: `${setCard('santa')}.on[aria-pressed="true"]`, act: () => click(setCard('santa')) },
      { state: 'set-selected', selector: '#shop-foot:not([hidden]) #shop-buy[data-buy-set="santa"]:not(:disabled)', text: () => t('screens.shop.buy') },
      { state: 'set-selected', selector: '#shop-foot .item-foot-price:not(.short)', text: setPrice('santa') },
      { state: 'set-bought', selector: `${setCard('santa', 'button')}`, absent: `${setCard('elf')}, #shop-foot:not([hidden])`, act: () => { click(setCard('elf')); click('#shop-buy[data-buy-set="elf"]'); } },
      { state: 'set-bought', selector: '#shop-gold', text: () => String(500 - setOffers.get('elf')!.price) },
      // #1734: one heading per category in the fixed order, Holidays first while winter runs; a jump chip per category.
      { state: 'set-categories', selector: '#shop-grid > h2.shop-sec:first-child#shop-setsec-holidays', text: () => t('screens.setCategory.holidays') },
      { state: 'set-categories', selector: '#shop-setsec-holidays ~ #shop-setsec-jobs ~ #shop-setsec-heroes', text: () => t('screens.setCategory.heroes') },
      { state: 'set-categories', selector: '#shop-setsec-holidays + .shop-set[data-part="set:santa"]' },
      { state: 'set-jump', selector: '#shop-setcats:not([hidden]) [data-chip="holidays"]:first-child', text: () => t('screens.setCategory.holidays') },
      { state: 'set-jump', selector: '#shop-setcats [data-chip="style"].on[aria-selected="true"]', text: () => t('screens.setCategory.style'), act: () => click('#shop-setcats [data-chip="style"]') },
      { state: 'set-season-mark', selector: `${setCard('ski')} .shop-season`, text: () => t('screens.shop.season.winter'), absent: `${setCard('santa')} .shop-season, ${setCard('knight')} .shop-season` },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', sets: { own: ['santabeard'] } }),
  },
  {
    ...setsMeta, ...decl('shop-sets-one-category'), title: 'Shop · Sets tab · one category on offer',
    description: `Only the Santa and Elf sets are in the port: the view shows the Holidays heading and no jump row, since one category needs no control (#1734). ${NOTE}`,

    expectations: [
      { state: 'set-one-category', selector: '#shop-grid > h2.shop-sec#shop-setsec-holidays', text: () => t('screens.setCategory.holidays'), absent: '#shop-setcats:not([hidden]), #shop-setcats .chip' },
      { state: 'set-one-category', selector: setCard('elf'), text: () => t('screens.cosmeticSet.elf') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', sets: { only: ['santa', 'elf'] } }),
  },
  {
    ...setsMeta, ...decl('shop-sets-complete'), title: 'Shop · Sets tab · one set complete, owned shown',
    description: `The player owns every Santa part and "Show owned items in the shop" is on: the Santa card shows all parts checked and "Owned", with no price and no buy action; Elf is still on sale. ${NOTE}`,

    expectations: [
      { state: 'set-complete', selector: `${setCard('santa', 'div')}.complete .shop-set-done`, text: () => t('screens.shop.owned'), absent: `${setCard('santa')} .shop-price, ${setCard('santa', 'button')}` },
      { state: 'set-complete', selector: `${setCard('elf', 'button')}:not(.complete) .shop-price`, text: setPrice('elf') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', showOwned: true, sets: { own: ['santahat', 'santabeard', 'santaoutfit'] } }),
  },
  {
    ...setsMeta, ...decl('shop-sets-owned-hidden'), title: 'Shop · Sets tab · complete sets hidden (default)',
    description: `The player owns every Holidays set and "Show owned items in the shop" is off: the finished category has no heading, cards or empty state (#2157). The remaining categories keep their headings, cards and jump chips. ${NOTE}`,
    expectations: [
      { state: 'complete-hidden', selector: '#shop-grid .shop-set', absent: `${setCard('santa')}, ${setCard('elf')}, #shop-grid .shop-set.complete` },
      { state: 'set-section-complete', selector: '#shop-grid > h2.shop-sec:first-child#shop-setsec-beach', text: () => t('screens.setCategory.beach'), absent: '#shop-setsec-holidays, #shop-grid .shop-empty' },
      { state: 'jump-skips-empty', selector: '#shop-setcats:not([hidden]) [data-chip]:first-child', absent: '#shop-setcats [data-chip="holidays"]' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', sets: { ownCategory: 'holidays' } }),
  },
  {
    ...setsMeta, ...decl('shop-sets-too-expensive'), title: 'Shop · Sets tab · too little gold',
    description: `The player has 50 gold: the Elf card stays selectable, the footer price turns to the warning colour and the button is disabled and names the missing amount, as for single items. ${NOTE}`,

    expectations: [
      { state: 'set-too-expensive', selector: `${setCard('elf')}.on` },
      { state: 'set-too-expensive', selector: '#shop-foot .item-foot-price.short', text: setPrice('elf') },
      { state: 'set-too-expensive', selector: '#shop-buy[data-buy-set="elf"]:disabled', text: () => t('screens.shop.short', { missing: setOffers.get('elf')!.price - 50 }) },
      // #1966: the parts and the saving stay in the bar of a set the player cannot afford.
      { state: 'set-bar-too-expensive', selector: '#shop-foot .item-bar-strip:not([hidden]) .set-part:not(.owned)', text: () => `${itemLabel('elfhat')}${goldText(cosmeticById('elfhat')!.price)}` },
      { state: 'set-bar-too-expensive', selector: '#shop-foot .item-foot-save', text: setSave('elf') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', gold: 50, sets: {}, select: 'set:elf' }),
  },
  {
    ...setsMeta, ...decl('shop-set-bar-some-owned'), title: 'Shop · set buy bar · some parts owned',
    description: `Santa selected while the player owns the Santa beard (#1966): the bar names the set, its price, the struck-through sum of the missing parts and the saving in gold; the strip lists every part with its single price, the owned beard struck through. ${NOTE}`,
    expectations: setBarExpectations('santa', ['santabeard']),
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', sets: { own: ['santabeard'] }, select: 'set:santa' }),
  },
  {
    ...setsMeta, ...decl('shop-set-bar-none-owned'), title: 'Shop · set buy bar · no part owned',
    description: `Elf selected with no part owned (#1966): every part with its single price, none struck through, the set price against the sum of all parts and the saving. ${NOTE}`,
    expectations: setBarExpectations('elf', []),
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', sets: {}, select: 'set:elf' }),
  },
  {
    ...setsMeta, ...decl('shop-sets-out-of-season'), title: 'Shop · Sets tab out of season (July)',
    description: `In July the permanent sets are on sale, so the Sets tab stays (#1686); the winter sets (Santa, Elf, Snowman, Ski) and the other seasonal sets have no card. ${NOTE}`,

    expectations: [
      { state: 'sets-out-of-season', selector: '#shop-cats [data-chip="sets"].on[aria-selected="true"]', text: () => t('screens.shop.sets') },
      { state: 'sets-out-of-season', selector: setCard('knight'), text: () => t('screens.cosmeticSet.knight'), absent: `${setCard('santa')}, ${setCard('elf')}, ${setCard('snowman')}, ${setCard('ski')}, ${setCard('leprechaun')}` },
    ],
    mount: fixture => mountShopCase(fixture, 'out-of-season', { tab: 'sets', sets: {} }),
  },
  {
    ...setsMeta, ...decl('shop-sets-all-complete'), title: 'Shop · no Sets tab once every set on sale is complete (July)',
    description: `The player owns every part of every set and every other item. Opening Sets hands over to New: no Sets chip remains, and the fully bought tab shows one empty state, announced once (#2157). ${NOTE}`,

    expectations: [
      { state: 'sets-chip-absent', selector: '#shop-cats [data-chip="featured"].on', absent: '#shop-cats [data-chip="sets"], #shop-grid .shop-set, #shop-grid [id^="shop-setsec-"]' },
      { state: 'sets-chip-absent', selector: '#shop-grid > .shop-empty[role="status"] > p', text: () => t('screens.shop.ownAll') },
      { state: 'sets-chip-absent', selector: emptyState('#shop-grid > .shop-empty') },
    ],
    mount: fixture => mountShopCase(fixture, 'out-of-season', { tab: 'sets', everythingBought: true, sets: { ownAll: true } }),
  },
];
// ---------------------------------------------------------------- Shop · server economy (#1346, sets #1523)
const shopLive: LibraryCase[] = [
  {
    ...shopMeta, ...decl('shop-needs-connection'), title: 'Shop · offline, server economy',
    description: `A profile whose economy the server owns, with no connection (the browser is offline or the last request failed): a selected item keeps its price, but the button is disabled and reads "Needs a connection"; the polite status region says the same. Nothing is queued. ${NOTE}`,

    expectations: [
      { state: 'needs-connection', selector: '#shop-grid .shopitem.on[data-part="santahat"]' },
      { state: 'needs-connection', selector: '#shop-buy:disabled', text: () => t('screens.shop.needsConnection') },
      { state: 'needs-connection', selector: '#shop-status', text: () => t('screens.shop.needsConnection') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', select: 'santahat', economy: { mode: 'offline' } }),
  },
  {
    ...shopMeta, ...decl('shop-buy-pending'), title: 'Shop · purchase waits for the server',
    description: `A profile whose economy the server owns, with its purchase on the way: the button is disabled and reads "Buying…" until the server answers. ${NOTE}`,

    expectations: [
      { state: 'buy-pending', selector: '#shop-grid .shopitem.on[data-part="santahat"]' },
      { state: 'buy-pending', selector: '#shop-buy:disabled', text: () => t('screens.shop.buying') },
      { state: 'buy-pending', selector: '#shop-status', text: () => t('screens.shop.buying') },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'seasonal:winter', select: 'santahat', economy: { mode: 'live', busy: true } }),
  },
  {
    ...setsMeta, ...decl('shop-sets-buy-pending'), title: 'Shop · Sets tab · purchase waits for the server',
    description: `A profile whose economy the server owns buys a set through the server's set route (#1523), with its purchase on the way: the set's button is disabled and reads "Buying…" until the server answers, as for a single item. ${NOTE}`,

    expectations: [
      { state: 'set-buy-pending', selector: `${setCard('elf')}.on` },
      { state: 'set-buy-pending', selector: '#shop-buy[data-buy-set="elf"]:disabled', text: () => t('screens.shop.buying') },
      { state: 'set-buy-pending', selector: '#shop-status', text: () => t('screens.shop.buying'), absent: '#shop-foot .shop-price.short' },
    ],
    mount: fixture => mountShopCase(fixture, 'in-season', { tab: 'sets', gold: 500, sets: {}, select: 'set:elf', economy: { mode: 'live', busy: true } }),
  },
];
const shopCases: LibraryCase[] = [shopInSeason, shopOwnedHidden, shopSeasonalTab, shopSeasonalComplete, shopSeasonalOwnedShown, shopSeasonalOwnedHidden, shopOutOfSeason, ...shopSelected, ...shopSets, ...shopLive];

const presentWardrobe: LibraryCase[] = (['in-season', 'out-of-season', 'owned'] as const).map(state => ({
  ...invMeta, ...decl(`wardrobe-present-${state}`), title: `Wardrobe · present ball · ${state}`,
  description: state === 'owned'
    ? `The shipped present ball, owned: it stays in the wardrobe, equipped, in any season (#1236). ${NOTE}`
    : `The ball category with the present unowned, ${state === 'in-season' ? 'in December' : 'in July'}: the wardrobe lists no seasonal tile and offers no purchase; the shop's Seasonal tab sells it (#1236). ${NOTE}`,

  expectations: state === 'owned'
    ? [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:present"][aria-pressed="true"]', absent: '#inv-foot:not([hidden])' }]
    : [{ state: `present-${state}`, selector: '#inv-grid .inv-main[data-part="ball:logo"]', absent: '#inv-grid .inv-main[data-part="ball:present"], #inv-foot:not([hidden])' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, { buy, buyStatus }, { equipBall }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'), import('../../../src/profile/shop'), import('../../../src/profile/inventory'),
      screenModel(fixture, { profile: true, inventory: ['bumps', 'ball:logo', ...(state === 'owned' ? ['ball:present'] : [])], gold: 500 }),
    ]);
    const seasons = activeSeasons(2026, state === 'in-season' ? 12 : 7, 1);
    const p = model.ctx.session.profile!;
    const inventory = mountInventory(cardRoot(), { ...model.ctx,
      query: { ...model.ctx.query, itemSeasons: () => seasons },
      actions: { ...model.ctx.actions, buyItem(id) {
        const stats = model.ctx.session.stats[p.id];
        if (buyStatus(p, stats, id, seasons).kind !== 'buyable') return false;
        buy(p, stats, id, seasons); fixture.emit({ name: 'profile.buy', value: id }); return true;
      } },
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
       { state: 'snowman-owned', selector: '#inv-grid .inv-main[data-part="Schneemann"][aria-pressed="true"]' }]
    : [{ state: 'snowman-hidden', selector: '#inv-grid .inv-main[data-part="Weiß"]', absent: '#inv-grid .inv-main[data-part="Schneemann"]' }],
  async mount(fixture) {
    const [{ mountInventory }, { activeSeasons }, model] = await Promise.all([
      import('../../../src/ui/screens/inventory'), import('../../../src/data/seasons'),
      screenModel(fixture, { profile: true, inventory: ['bumps', ...(state === 'owned' ? ['color:Schneemann'] : [])], gold: 500 }),
    ]);
    const screen = mountInventory(cardRoot(), { ...model.ctx,
      query: { ...model.ctx.query, itemSeasons: () => activeSeasons(2026, 7, 1) },
    });
    model.ctx.router.register(screen.def, screen.el); screen.show();
    click('#inv-cats [data-chip="color"]');
    if (state === 'owned') click('#inv-grid .inv-main[data-part="Schneemann"]');
  },
}));

// ---------------------------------------------------------------- Wardrobe Sets tab (#1282)
const SET_WORN = ['curls', 'cap', 'sunglasses', 'lei'] as const;
const invSet = (id: string, more = '') => `#inv-grid .inv-set[data-set="${id}"]${more}`;
async function mountWardrobeSets(fixture: FixtureContext, own: readonly string[]): Promise<void> {
  const [{ mountInventory }, { COSMETIC_SETS }, { equipSet }] = await Promise.all([
    import('../../../src/ui/screens/inventory'), import('../../../src/data/cosmetic-sets'), import('../../../src/profile/inventory'),
  ]);
  const model = await screenModel(fixture, { profile: true, inventory: [...OWNED, 'lei', 'curls', ...own], skinParts: SET_WORN, gold: 500 });
  const p = model.ctx.session.profile!;
  const screen = mountInventory(cardRoot(), { ...model.ctx,
    // The sets port runs the real equipSet on the fixture profile; the game passes app/profile-service.ts `equipSet` through UiContext.sets (#1282).
    sets: { list: COSMETIC_SETS, equipSet(id: string) {
      const loadout = equipSet(p, id); p.skin = loadout.skin;
      if (loadout.color) { p.color = loadout.color; delete p.colorRandom; }
      if (loadout.ball) { p.ball = loadout.ball; delete p.ballRandom; }
      fixture.emit({ name: 'profile.equipSet', value: id });
    } },
  });
  model.ctx.router.register(screen.def, screen.el); screen.show();
  if (document.querySelector('#inv-cats [data-chip="sets"]')) click('#inv-cats [data-chip="sets"]');
}
const wardrobeSetsMeta = {
  ...invMeta, sources: [src('inventory.ts', 'mountInventory / setCardHtml', '#inv-grid .inv-set'), src('inventory-model.ts', 'wardrobeSets'), { file: 'src/profile/inventory.ts', symbol: 'equipSet' }],
  obligations: ['The game passes the same sets port through UiContext.sets (#1282). Wear set runs the real equipSet on the fixture profile; the menu figure it dresses is outside this frame. Inspect at desktop (1280×800), phone (390×844) and 320px viewport presets.'],
} as const;
const wardrobeSetCases: LibraryCase[] = [
  {
    ...wardrobeSetsMeta, ...decl('wardrobe-sets'), title: 'Wardrobe · Sets tab',
    description: `Only complete sets appear in the wardrobe. Santa, Elf, Snowman and Sandcastle are fully owned; their cards preview every part, including colour and ball. Partly owned Lifeguard, Ninja, Hawaii and Rapper sets are absent. Cards announce completion without an owned/total count. Wear set runs the production equipSet and resets uncovered slots (#1974). ${NOTE}`,

    expectations: [
      { state: 'set-with-colour', selector: invSet('snowman', ' canvas[data-set-thumb*="color:Schneemann"]') },
      { state: 'set-with-colour', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('color:Schneemann', true) },
      { state: 'set-with-ball', selector: invSet('snowman', ' canvas[data-set-thumb*="ball:snowball"]') },
      { state: 'set-with-ball', selector: invSet('snowman', '.on .inv-check'), act: () => click(`${invSet('snowman')} button[data-wear-set="snowman"]`) },
      { state: 'set-with-ball', selector: invSet('snowman', ' > span.sr-only'), text: partSpoken('ball:snowball', true) },
      { state: 'wardrobe-sets-chip', selector: '#inv-cats [data-chip="sets"].on[aria-selected="true"]', text: () => t('screens.shop.sets') },
      { state: 'set-card-parts', selector: invSet('santa', ' b'), text: () => t('screens.cosmeticSet.santa') }, { state: 'set-card-parts', selector: invSet('elf', ' b'), text: () => t('screens.cosmeticSet.elf') },
      { state: 'set-card-parts', selector: invSet('santa', ' canvas[data-set-thumb="santahat santabeard santaoutfit"]') },
      { state: 'set-card-parts', selector: invSet('elf', ' canvas[data-set-thumb="elfhat elfoutfit"]') },
      { state: 'set-partial-hidden', selector: invSet('elf'), absent: [invSet('lifeguard'), invSet('ninja'), invSet('hawaii'), invSet('rapper')].join(', ') },
      // Complete is announced in the card's spoken line, not by a hidden mark (#1835).
      { state: 'set-complete-mark', selector: invSet('elf', '.complete > span.sr-only'), text: () => t('screens.inv.setComplete') },
      { state: 'set-worn', selector: invSet('santa', '.on .inv-check'), absent: invSet('elf', '.on'), act: () => click(`${invSet('santa')} button[data-wear-set="santa"]`) },
      { state: 'set-worn', selector: `${invSet('santa')} button.inv-set-wear`, text: () => t('screens.cosmeticSet.santa') },
      // #1734: the shop's categories, one heading per category with an owned set.
      { state: 'wardrobe-set-sections', selector: '#inv-grid > h2.shop-sec#inv-setsec-holidays', text: () => t('screens.setCategory.holidays') },
      { state: 'wardrobe-set-sections', selector: '#inv-setsec-holidays + .inv-set[data-set="santa"]' },
      { state: 'wardrobe-set-sections', selector: '#inv-grid > h2.shop-sec#inv-setsec-beach', text: () => t('screens.setCategory.beach') },
    ],
    mount: fixture => mountWardrobeSets(fixture, ['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'carrotnose', 'charcoaleyes', 'bobblebeanie', 'color:Schneemann', 'ball:snowball', 'sandcastlehat', 'bucketspadebelt', 'color:Sand', 'ball:beach']),
  },
  {
    ...wardrobeSetsMeta, ...decl('wardrobe-sets-none'), title: 'Wardrobe · no Sets tab without a complete set',
    description: `The player owns the Santa hat and beard, plus the Snowman colour and ball, but neither full set. The wardrobe has no Sets chip even with the sets port. ${NOTE}`,

    expectations: [{ state: 'wardrobe-sets-absent', selector: '#inv-cats [data-chip="color"].on', absent: '#inv-cats [data-chip="sets"], #inv-grid .inv-set' }],
    mount: fixture => mountWardrobeSets(fixture, ['santahat', 'santabeard', 'color:Schneemann', 'ball:snowball']),
  },
];

// ---------------------------------------------------------------- Item bar · shop and wardrobe (#1683)
type BarScreen = 'shop' | 'wardrobe';
type BarContent = typeof ITEM_BAR_CONTENTS[number];
type BarState = typeof ITEM_BAR_WARDROBE_STATES[number] | typeof ITEM_BAR_SHOP_STATES[number];
/**
 * The item each state shows. Seasonal exists only in the shop: the wardrobe lists a seasonal item only once it is owned (#1236,
 * #1764). The shop shows the real Halloween fangs, witch hat, colour (Skelett) and ball (pumpkin) on 20 October. Worn and owned
 * exist only in the wardrobe: an owned item leaves the shop.
 */
const BAR_ITEMS: Record<BarContent, { buy: string; shopBuy: string; seasonal: string; owned: string; worn: string }> = {
  'part-colours': { buy: 'surferhair', shopBuy: 'surferhair', seasonal: 'fangs', owned: 'napoleon', worn: 'headband:rot' },
  'part-plain': { buy: 'headmirror', shopBuy: 'shellnecklace', seasonal: 'witchhat', owned: 'whitescarf', worn: 'goldmedal' },
  colour: { buy: 'color:Schwarz', shopBuy: 'color:Skelett', seasonal: 'color:Skelett', owned: 'color:Sand', worn: 'color:Pfirsich' },
  ball: { buy: 'ball:pizza', shopBuy: 'ball:pumpkin', seasonal: 'ball:pumpkin', owned: 'ball:beach', worn: 'ball:panels' },
};
/**
 * The shop sells only the newest release and the seasonal offer (#1684): its buy samples are parts of the New tab, cut at this
 * release so a later release does not move them (#2001), and the Halloween colour and ball, which only the Seasonal tab sells.
 */
const BAR_NEW_RELEASE = '0.23.0';
const BAR_OWNED = ['bumps', 'napoleon', 'headband', 'headband:rot', 'whitescarf', 'goldmedal', 'color:Sand', 'color:Pfirsich', 'ball:beach', 'ball:panels'];
const BAR_GOLD = 9999;
/** The mounted frame's handles and its two mutable inputs (gold, connection); each state's act sets them, then opens its screen and picks. */
let itemBar: { shop: ShopHandle; inventory: InventoryHandle; stats: { gold: number }; mode: 'local' | 'offline'; price(id: string): number; chip(id: string): string; shopTab(id: string): 'featured' | 'seasonal:halloween' } | null = null;
const barItem = (screen: BarScreen, content: BarContent, state: BarState): string => {
  const items = BAR_ITEMS[content];
  return state === 'seasonal' ? items.seasonal : state === 'owned' || state === 'worn' ? items[state] : screen === 'shop' ? items.shopBuy : items.buy;
};
/** The tile's `data-part`: a part id (colours of one part share it), a ball id, the colour name in the wardrobe and the colour id in the shop. */
const barTile = (screen: BarScreen, id: string): string =>
  id.startsWith('ball:') ? id : id.startsWith('color:') ? (screen === 'shop' ? id : id.slice('color:'.length)) : id.split(':')[0];
const barBox = (screen: BarScreen): string => (screen === 'shop' ? '#shop-foot.item-bar' : '#inv-foot.item-bar');
function showItemBar(screen: BarScreen, content: BarContent, state: BarState): void {
  const bar = itemBar!, id = barItem(screen, content, state);
  bar.stats.gold = state === 'too-dear' ? 0 : BAR_GOLD;
  bar.mode = state === 'offline' ? 'offline' : 'local';
  if (screen === 'shop') { bar.shop.open(bar.shopTab(id)); click(`#shop-grid .shopitem[data-part="${barTile(screen, id)}"]`); }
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
  'too-dear': { on: false, label: price => t('screens.shop.short', { missing: price }) }, offline: { on: false, label: () => t('screens.shop.needsConnection') },
  owned: { on: true, label: () => t('screens.inv.equip') }, worn: { on: false, label: () => t('screens.inv.equipped') },
};
function itemBarExpectations(screen: BarScreen, content: BarContent, state: BarState): StateExpectation[] {
  const name = `${screen}-${content}-${state}`, bar = `${barBox(screen)}:not([hidden])`, id = barItem(screen, content, state);
  const act = () => showItemBar(screen, content, state);
  if (state === 'worn' && content !== 'part-colours') {
    return [{ state: name, selector: `#inv-grid .inv-tile.on .inv-main[data-part="${barTile(screen, id)}"] .inv-check`, absent: bar, act }];
  }
  const price = state === 'owned' || state === 'worn' ? () => t('screens.shop.owned') : () => t('screens.common.gold', { n: itemBar!.price(id) });
  const button = BAR_BUTTON[state];
  return [
    { state: name, selector: `${bar} .item-foot-name .cosmetic-name .rarity-pill`, act },
    { state: name, selector: `${bar} .item-foot-price${state === 'too-dear' ? '.short' : ':not(.short)'}`, text: price },
    { state: name, selector: `${bar} .item-bar-buy${button.on ? ':not(:disabled)' : ':disabled'}`, ...button.label ? { text: () => button.label!(itemBar!.price(id)) } : {} },
    ...(state === 'too-dear' ? [{ state: name, selector: `${bar} .item-bar-earning`, text: () => t('screens.shop.earning', { n: 100 }) }] : [{ state: name, selector: bar, absent: `${bar} .item-bar-earning` }]),
    content === 'part-colours'
      ? { state: name, selector: `${bar} .item-bar-strip:not([hidden]) .inv-sw` }
      : { state: name, selector: bar, absent: `${bar} .item-bar-strip:not([hidden])` },
    ...screen === 'shop' && state === 'seasonal' ? [{ state: name, selector: `#shop-grid .shopitem.on[data-part="${barTile(screen, id)}"] .shop-season` }] : [],
  ];
}
const itemBarCase: LibraryCase = {
  ...decl('item-bar'), group: 'Screens', owners: ['m-shop', 'm-inventory'],
  sources: [{ file: 'src/ui/item-foot.ts', symbol: 'itemBarHtml / renderItemBar', selector: '.item-bar' }, src('shop.ts', 'footView', '#shop-foot'), src('inventory.ts', 'render', '#inv-foot'),
    { file: 'src/styles/screens/profile-credits.css', symbol: '.item-bar' }],
  title: 'Item bar · shop and wardrobe',
  description: `One selected-item bar for shop and wardrobe (#1683), from one markup and one stylesheet: for a part with colours, a part without colours, a colour and a ball, the shop states buyable, too dear, seasonal and offline and the wardrobe states buyable, too dear, owned, worn and offline. The name and its rarity show in every state, also with the colour strip open. One height in both screens and for every content type: 82 px before any earning guidance, with name, rarity and price as a caption above the strip (when there are colours) and the buttons; a name too long for one line wraps to a second caption line (98 px) instead of being cut. Unaffordable purchases add the shared earning explanation below the controls. Seasonal is a Halloween item on 20 October. ${NOTE}`,
  capabilities: 'Production shop and wardrobe factories in one frame on one fixture profile; each state sets the gold (none when too dear) and the connection of a server-owned economy (offline), then opens its screen and picks its item.',
  obligations: [
    'An owned item leaves the shop, so owned and worn exist only in the wardrobe.',
    'A worn item without colours has no bar in the wardrobe: a tap takes the part off or wears the colour or ball again, so those worn states show the worn tile and no bar. Equipped shows only with the colour strip open.',
    'The wardrobe lists seasonal items only once owned (#1236), so seasonal exists only in the shop (#1764): the real Halloween fangs and witch hat, colour (Skelett) and ball (pumpkin).',
    'The shop sells only its New and Seasonal tabs (#1684): its buy states use parts of the New tab (surfer hair, shell necklace) and the Halloween colour and ball, its only colour and ball on sale. The wardrobe buy samples share the rarity of each shop sample, so the pills compare.',
    'Shop and wardrobe heights, element order and type are compared in tests/ui-library/item-bar.spec.ts. Inspect at the phone (390×844) and desktop (1280×800) viewport presets.',
  ],
  expectations: ITEM_BAR_CONTENTS.flatMap(content => [
    ...ITEM_BAR_SHOP_STATES.flatMap(state => itemBarExpectations('shop', content, state)),
    ...ITEM_BAR_WARDROBE_STATES.flatMap(state => itemBarExpectations('wardrobe', content, state)),
  ]),
  async mount(fixture) {
    const [{ mountShop }, { mountInventory }, { itemById, cosmeticById }, { activeSeasons }, { featuredShop }, model] = await Promise.all([
      import('../../../src/ui/screens/shop'), import('../../../src/ui/screens/inventory'), import('../../../src/data/items'),
      import('../../../src/data/seasons'), import('../../../src/profile/shop'), screenModel(fixture, { profile: true, gold: BAR_GOLD, inventory: BAR_OWNED, skinParts: ['headband:rot', 'goldmedal'] }),
    ]);
    const p = model.ctx.session.profile!;
    p.color = 'Pfirsich'; p.ball = 'ball:panels';
    const seasons = activeSeasons(2026, 10, 20);
    const economy = { shown: () => null, mode: () => itemBar?.mode ?? 'local' };
    const query = { ...model.ctx.query, itemSeasons: () => seasons, itemSeasonRemaining: () => SHOP_REMAINING_MS };
    const newest = new Set(featuredShop(seasons, BAR_NEW_RELEASE).newest?.items.map(i => i.id));
    const shop = mountShop(cardRoot(), { ...model.ctx, query, economy, newUpTo: BAR_NEW_RELEASE });
    const inventory = mountInventory(cardRoot(), { ...model.ctx, query, economy });
    model.ctx.router.register(shop.def, shop.el); model.ctx.router.register(inventory.def, inventory.el);
    itemBar = { shop, inventory, stats: model.ctx.session.stats[p.id], mode: 'local', price: id => cosmeticById(id)!.price,
      chip: id => itemById(id)?.slot ?? (id.startsWith('ball:') ? 'ball' : 'color'), shopTab: id => newest.has(id) ? 'featured' : 'seasonal:halloween' };
    inventory.show();
  },
};

export const profileCases: LibraryCase[] = [...profile, ...wardrobe, wardrobeNew, ...wardrobeShowcases, ...wardrobeSizeCases, ...shopCases, shopOverlappingSeasons, ...presentWardrobe, ...snowmanWardrobe, ...wardrobeSetCases, itemBarCase];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = profileCases;

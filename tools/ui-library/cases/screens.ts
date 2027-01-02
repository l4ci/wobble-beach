import { decl } from './screens.decl';
import { cloudOf } from '../cloud-fixture';
import type { FriendsView } from '../../../src/ui/contracts/friends';
export { order } from './screens.decl';
import type { LibraryCase, StateExpectation, FixtureContext } from '../types';
import { bonusRunPorts, careerPorts, economyPorts, screenModel, tourPlayers, type ScreenOptions } from '../screen-fixture';
import { serviceModel, type ServiceOptions } from '../net-fixture';
import { getLang, t } from '../../../src/i18n';
import { NEWS, type NewsEntry, type NewsText } from '../../../src/data/news';
import { catalogNewsTexts, shownNewsText } from '../news-texts';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { careerEntry } from '../../../src/ui/screens/career-model';
import { HOME_NEWS_UNREAD, MIDDLE_NEWS, NEWEST_NEWS, NEWS_CLOCK, OLDEST_NEWS } from '../news-contract';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import type { ScreenRouter } from '../../../src/ui/router';
import { click, wait, until } from '../acts';
import { cardRoot, mountHomeMenu, mountPlayPanel, playtestPorts, PORTS_NOTE as FIXTURE_NOTE, screenSrc as src, showToolbar } from '../case-setup';
import type { ScreenId } from '../../../src/config/screens';
import type { PlayTile } from '../../../src/config/play-tiles';
import type { AgainMode } from '../../../src/profile/play-history';
import type { OpenMatchPorts } from '../../../src/ui/contracts/open-match';
import { PODIUM_MIN_WINS } from '../../../src/config/rules';
import type { AchievementRewardTiers } from '@wobble/shared/protocol';

const menuRoot = (): HTMLElement => document.getElementById('menu')!;
const key = (target: EventTarget, name: string): void => { target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); };

// ---------------------------------------------------------------- Home
/** The friends view of the mounted home case (#2326) and its render; a state adds requests to the view. */
let homeFriends: { view: { reply: FriendsView['reply'] } | null; render(): void } = { view: null, render() {} };
async function mountHome(fixture: FixtureContext, options: ScreenOptions, newsClock = false, brand = false, rewards?: { tiers: AchievementRewardTiers | null | undefined }, openMatch?: OpenMatchPorts): Promise<ScreenRouter> {
  const [{ updateProfileButton }, model] = await Promise.all([
    import('../../../src/ui/screens/profile'), screenModel(fixture, options),
  ]);
  // The production Quests handler passes its trigger node; only serializable action data may leave the frame.
  const actions = { ...model.ctx.actions, showQuests: () => fixture.emit({ name: 'quests.show' }) };
  // The career port is a fixture event, as on the career screen; Again offers Career only with it (#3080).
  model.ctx.career ??= careerPorts(fixture);
  if (rewards) {
    const mode = (): 'local' | 'live' => rewards.tiers === undefined ? 'local' : 'live';
    cloudOf(model.ctx).economy = economyPorts(model.ctx.session, { mode });
    // The production owner of the tiers over an in-memory read (#1950).
    const { createAchievementRewards } = await import('../../../src/app/achievement-rewards');
    model.ctx.achievementRewards = createAchievementRewards({ scope: () => 'fixture-account', mode, read: async () => rewards.tiers ?? null });
  }
  // Registers on model.ctx.router: the spread keeps the same router object.
  const menu = mountHomeMenu({ ...model.ctx, actions, ...(openMatch && { openMatch }) }, menuRoot());
  homeFriends = { view: options.friends ?? null, render: () => menu.render() };
  if (rewards) showHomeRewards = value => {
    rewards.tiers = value;
    // Like the production economy changed callback, invalidate tiers before repainting the new facts.
    const profile = model.ctx.session.profile;
    if (profile) model.ctx.achievementRewards?.load(profile.id, 'reset');
    menu.render();
  };
  model.ctx.router.show('m-step1');
  if (model.ctx.session.profile) updateProfileButton(model.ctx.session.profile, options.purist ? null : 1450);
  const now = Date.now;
  if (newsClock) Date.now = () => NEWS_CLOCK;
  try { menu.render(); } finally { Date.now = now; }
  // The logo and its Purist Edition label live in #m-brand, outside the routed screen.
  if (brand) (await import('../../../src/ui/components/menu-brand')).createMenuBrand(document.getElementById('m-brand')!, menuRoot()).show('m-step1');
  return model.ctx.router;
}
const home = (id: string, title: string, description: string, options: ScreenOptions, expectations: StateExpectation[], newsClock = false, brand = false): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${FIXTURE_NOTE}`,
  sources: [src('main-menu.ts', 'mountMainMenu / render()', '#m-step1 .home-nav / .home-quick / .pfpill'), { file: 'src/profile/features.ts', symbol: 'visibleFeatures' }],
  owners: ['m-step1'], expectations,
  obligations: ['The idle-scene backdrop behind the home screen is not part of this frame; the logo is shown by menu-brand.', 'The menu the profile pill opens is shown by the profile-menu cases.'],
  capabilities: 'Real main-menu factory and router. Taglines are random in production; the scene backdrop is the frozen noon fixture.',
  mount: async fixture => { await mountHome(fixture, options, newsClock, brand); },
});

let showHomeRewards: (tiers: AchievementRewardTiers | null) => void;
const again = (lastPlayedMode: AgainMode) => ({ lastPlayedMode, playCounts: { bot: 0, online: 0, '2p': 0, tournament: 0, bots: 0, event: 0, career: 0, [lastPlayedMode]: 1 } });
const OPEN_MATCH: OpenMatchPorts = { view: () => ({ state: 'open', opponent: 'Mia', sets: [1, 0], score: [7, 5], expiresAt: NEWS_CLOCK + 5 * 3_600_000 }), now: () => NEWS_CLOCK, continue() {}, giveUp() {} };
const AGAIN_MODES = [['bot', 'menu.main.quickBot'], ['2p', 'menu.mode.2p'], ['bots', 'menu.mode.bots'], ['career', 'screens.career.title'], ['online', 'menu.main.online'], ['tournament', 'menu.mode.tour']] as const;
const LARGE_HOME_SIZES = [['large-1280', 1280, 800], ['large-1920', 1920, 1080], ['large-2560', 2560, 1440], ['large-3840', 3840, 2160]] as const;
const SIGN_CASES: readonly (readonly [string, string, string, ScreenOptions, string, Pick<StateExpectation, 'selector' | 'absent'>])[] = [
  ['home-sign-new', 'Home · signpost of a new player', 'Before the first finished match the signpost has only the quest board.', { games: 0, questsDone: 0 }, 'sign-quests-only', { selector: '.has-sign #m-sign-quests:not([hidden])', absent: '#m-sign-event:not([hidden]), #m-sign-career:not([hidden])' }],
  ['home-sign-career-done', 'Home · signpost with the career complete', 'With every opponent beaten the career board goes.', { careerStep: CAREER_OPPONENTS.length }, 'sign-no-career', { selector: '.has-sign #m-sign-event:not([hidden])', absent: '#m-sign-career:not([hidden])' }],
  ['home-sign-purist', 'Home · signpost in Purist', 'Purist hides the career and the quests, so only the weekly event has a board.', { purist: true }, 'sign-event-only', { selector: '.has-sign #m-sign-event:not([hidden])', absent: '#m-sign-career:not([hidden]), #m-sign-quests:not([hidden])' }],
  ['home-sign-night', 'Home · signpost at night', 'The wood takes the light of the hour from the scene; the text keeps its contrast.', { daytime: 'night' }, 'sign-night', { selector: '.has-sign #m-sign[style*="rgba("]' }],
];
const homeCases: LibraryCase[] = [
  // #1406: the Goals entry counts the achievements with gold to claim; the fixture profile has 16 open, the default one none.
  {
    ...home('home-ach-claims', 'Home · achievement rewards to claim', 'Goals shows a coin (#3176) and its accessible name counts the claimable rows. Server rewards cap the count; with unknown or unpaid tiers there is no coin.',
      { profile: true, openClaims: true }, [
        { state: 'claims-open', selector: '#m-quests[aria-label*="16"] #m-quests-badge.gold:not([hidden]) .gold-icon' },
        { state: 'claims-server', act: () => showHomeRewards({ tiers: { wins: 1 }, payableTiers: { wins: 4 } }), selector: '#m-quests[aria-label*="1"]:not([aria-label*="16"]) #m-quests-badge.gold:not([hidden]) .gold-icon' },
        // Unknown comes last: its failed-read cooldown must not mask a later fixture reply.
        ...['claims-unpaid', 'claims-pending'].map(state => ({ state, act: () => showHomeRewards(state === 'claims-pending' ? null : { tiers: {}, payableTiers: {} }), selector: '#m-quests:not([aria-label])', absent: '#m-quests-badge:not([hidden])' })),
      ]),
    async mount(fixture) { await mountHome(fixture, { profile: true, openClaims: true }, false, false, { tiers: undefined }); },
  },
  // #1346: the server's economy is live and a finished match waits to be booked (the device was offline).
  home('home-gold-pending', 'Home · gold waiting to be booked', 'The gold chip shows the server balance, followed by a small note with the gold of finished matches the server has not booked yet. Hidden when nothing waits or the economy is not live.',
    { profile: true, economy: { gold: 300, pending: 12 } }, [
      { state: 'gold-pending', selector: 'button#m-gold:not([hidden]) #m-gold-n', text: '300' },
      { state: 'gold-pending', selector: 'button#m-gold:not([hidden]) #m-gold-pending:not([hidden])', text: () => t('screens.menu.goldPending', { n: 12 }) },
    ]),
  home('home-ach-claims-none', 'Home · no achievement rewards to claim', 'Every reached tier claimed: the Goals entry shows no badge and only its visible label names it.',
    { profile: true }, [{ state: 'claims-none', selector: '#m-quests:not([aria-label])', absent: '#m-quests-badge:not([hidden])' }]),
  home('home-locale-review', 'Home · locale review', 'Select any language in the catalog toolbar to review the home screen translation at desktop and phone sizes.',
    { profile: true }, [{ state: 'locale-review', selector: '#m-playbig .nav-label', text: () => t('menu.main.play') },
      // #1338: a bottom-bar label too long for its button shrinks its own font (text-fit); review it in Danish or Polish at 390×844.
      { state: 'label-fit', selector: '#m-quests .nav-label[data-fit]', text: () => t('quests.title') }]),
  {
    ...decl('home-pad-navigation'), title: 'Home · gamepad focus', group: 'Screens',
    description: 'The existing focus ring and spatial navigation on the production home screen.',
    sources: [src('main-menu.ts', 'mountMainMenu'), { file: 'src/ui/keyboard-nav.ts', symbol: 'createMenuKeyboard' }],
    owners: ['m-step1'],
    capabilities: 'Production menu actions; the fixture supplies directions without a physical controller.',
    expectations: [
      { state: 'pad-focus', selector: '#menu.kb #m-playbig', focused: true, act: () => { menuRoot().dispatchEvent(new Event('fixture-pad-down')); } },
      { state: 'pointer-focus', selector: '#menu:not(.kb) #m-playbig', act: () => { menuRoot().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); } },
      { state: 'pad-event', selector: '#m-event, .sign-board', focused: true, act: () => { menuRoot().dispatchEvent(new Event('fixture-pad-history-event')); } },
      { state: 'pad-again', selector: '#m-again', focused: true, act: () => { menuRoot().dispatchEvent(new Event('fixture-pad-history-again')); } },
      { state: 'toolbar-pad-focus', selector: '#app-controls #settings-button', focused: true, act: () => { menuRoot().dispatchEvent(new Event('fixture-pad-toolbar')); } },
    ],
    async mount(fixture) {
      const router = await mountHome(fixture, { profile: true, weeklyEvent: true, playHistory: again('tournament') });
      const model = await screenModel(fixture, { profile: true });
      // The home has no match to return to; the app hides the menu button here.
      document.getElementById('menubtn')!.classList.add('hidden');
      showToolbar(model.ctx);
      const keyboard = createMenuKeyboard(menuRoot(), router);
      menuRoot().addEventListener('fixture-pad-history-event', () => { document.getElementById('m-again')!.focus(); keyboard.menuAction('left'); });
      menuRoot().addEventListener('fixture-pad-history-again', () => {
        // A desktop has the signpost (#3083) in place of the event button.
        for (const id of ['m-event', 'm-sign-quests']) document.getElementById(id)!.focus();
        keyboard.menuAction('right');
        // On a desktop the wobble with its pencil button (#3262) stands between the signpost and Again, so the way leads over it.
        if (document.activeElement?.id === 'm-figure') keyboard.menuAction('down');
      });
      menuRoot().addEventListener('fixture-pad-down', () => keyboard.menuAction('down'));
      menuRoot().addEventListener('pointerdown', () => keyboard.noteInput('pointer'));
      menuRoot().addEventListener('fixture-pad-toolbar', () => { document.getElementById('settings-button')!.focus(); keyboard.menuAction('pause'); });
    },
  },
  // Again (#3080): the last played mode in one tap. A frame for each mode, then the cases without the button and with a closed one.
  ...AGAIN_MODES.map(([mode, name]) => home(`home-again-${mode}`, `Home · Again: ${mode}`, 'The button beside the weekly event names the last played mode and repeats it in one tap with its last settings. Career starts the next opponent, Online the quick search; a tournament opens its setup.',
    { profile: true, weeklyEvent: true, playHistory: again(mode) }, [
      { state: 'again', selector: '#m-again:not([hidden])[aria-disabled="false"] #m-again-text', text: () => t('menu.main.again', { mode: t(name) }) },
      { state: 'event-beside', selector: '#m-event:not([hidden]) + #m-again' },
    ])),
  home('home-again-none', 'Home · no match played yet', 'Without a match there is no Again button, and none after the weekly event, which has its own button.',
    { profile: true, weeklyEvent: true }, [{ state: 'again-absent', selector: '#m-event:not([hidden])', absent: '#m-again:not([hidden])' }]),
  home('home-again-phone', 'Home · 2 Players last on a phone', 'A phone cannot play 2 Players, so there is no Again button.',
    { profile: true, weeklyEvent: true, phone: true, playHistory: again('2p') }, [{ state: 'again-absent', selector: '#m-event:not([hidden])', absent: '#m-again:not([hidden])' }]),
  {
    ...home('home-again-closed', 'Home · Again with a match in progress', 'While another match is open the button is grey and says why; a tap starts nothing.',
      { profile: true, weeklyEvent: true, playHistory: again('bot') }, [{ state: 'again-closed', selector: '#m-again.locked[aria-disabled="true"][title]:not([title=""])', also: '.open-match:not([hidden])' }]),
    async mount(fixture) { await mountHome(fixture, { profile: true, weeklyEvent: true, playHistory: again('bot') }, false, false, undefined, OPEN_MATCH); },
  },
  home('home-guest', 'Home · guest', 'No active profile: wardrobe entry locked, gold chip hidden and no shop entry, no account state on the profile pill. The bottom bar closes around Spielen.', {},
     [
      { state: 'profile-guest', selector: '#m-profile1' }, { state: 'wobble-absent', selector: '#m-inv1', absent: '#m-figure:not([hidden])' }, { state: 'inventory-locked', selector: '#m-inv1.locked[aria-disabled="true"]' },
      { state: 'shop-absent', selector: '#m-inv1', absent: '#m-shop1' }, { state: 'gold-hidden', selector: '#m-gold[hidden]' },
      { state: 'account-hidden', selector: '#m-profile1:not(.account-synced):not(.account-warn):not(.account-signed-out)' },
      // #2588: without the account service there is no leaderboard to open, so there is no Ranking.
      { state: 'leaderboard-icon-absent', selector: '.home-rail > #m-replays1', absent: '#m-board1:not([hidden])' },
    ]),
  // #2584 / #2613: the logo block (version line, logo, tagline) and the home on large windows, one frame per window size. The frame publishes the same `--ui-scale` and `--home-k` as the game.
  {
    ...home('home-large', 'Home · large windows', 'The home with the logo, its tagline and the version line on windows of 1280x800, 1920x1080, 2560x1440 and 3840x2160. The menu grows with the window by the factor of src/config/ui-scale.ts, capped at 1.8; the logo block and the bottom rows follow the inner factor of the game, lowered until the wobble keeps 90 % of its size.',
      { profile: true, weeklyEvent: true, playHistory: again('bot') }, LARGE_HOME_SIZES.map(([state]) => ({ state, selector: '#m-brand .menu-brand > #m-version.menu-version:not(:empty) + .logo[role="img"]' })), false, true),
    viewports: Object.fromEntries(LARGE_HOME_SIZES.map(([state, width, height]) => [state, { width, height }])),
  },
  home('home-profile', 'Home · active profile', 'Profile chip with colour and name, gold balance (a button that opens the wardrobe showcase), version above the logo, wardrobe entry unlocked, no shop entry. The profile button shows the colour, the name, the level and a bar with the way to the next level (#3080). The duo-browser-landscape state is the measured iPhone Duo browser viewport: 871×553 CSS px, bottom safe area 34px (orchestrator relay round 28, 2026-11-27). The duo-home-landscape state is the measured home-screen viewport: 867×669 CSS px, bottom safe area 34px, other insets 0 (#1611 device finding, 2026-11-27). Select either viewport; native safe-area values come from the browser, and the spec forces the measured inset through CDP. 640×360 and 844×390 use the short-screen brand (#1739).', { profile: true },
     [
      { state: 'duo-browser-landscape', selector: '#m-step1 .home-nav', also: '#m-playbig' },
      { state: 'duo-home-landscape', selector: '#m-step1 .home-nav', also: '#m-playbig' },
      { state: 'purist-label-hidden', selector: '#m-purist[hidden]' },
      { state: 'level-bar', selector: '#m-profile1 .pf-level + .pf-xp > u[style*="width"]', absent: '#m-profile1 .flag' },
      { state: 'shop-absent', selector: '#m-inv1', absent: '#m-shop1' }, { state: 'gold-chip', selector: 'button#m-gold:not([hidden]) #m-gold-n', text: '120' }, { state: 'version-above-logo', selector: '.menu-brand > #m-version.menu-version:not(:empty) + .logo' },
      { state: 'profile-active', selector: '#m-profile1 i[style*="background"]' }, { state: 'wobble-button', selector: '#m-figure:not([hidden])[aria-label]' }, { state: 'inventory-unlocked', selector: '#m-inv1[aria-disabled="false"]' },
    ], false, true),
  home('home-purist', 'Home · Purist', 'Purist hides wardrobe, replays, achievements and gold entries, suppresses the signed-out account nudge and shows the Purist Edition label under the logo, which opens Settings. With accounts Friends stays, and Ranking, so Play has one entry on each side (#3085).',
    { profile: true, purist: true, account: 'signed-out', nudgeDue: true }, [
      { state: 'gold-hidden', selector: '#m-gold[hidden]' }, { state: 'purist-label', selector: '#m-purist:not([hidden])', text: () => t('menu.main.puristEdition') },
      { state: 'purist-dock-reduced', selector: '#m-inv1', absent: '#m-shop1' }, { state: 'purist-dock-reduced', selector: '#m-inv1[style*="display: none"]' }, { state: 'account-nudge-suppressed', selector: '#m-account-nudge[hidden]' },
      { state: 'purist-friends-ranking', selector: '.home-nav:not(.bare) #m-friends1:not([hidden])', also: '#m-board1:not([hidden])', absent: '#m-quests:not([hidden])' },
    ], false, true),
  // #2823: with accounts the Friends tile stays in Purist (home-purist); without accounts no entry is left, so there is no dock.
  home('home-purist-no-accounts', 'Home · Purist without accounts', 'Purist on a build without accounts: no entry is left beside Play, so Play stands on the sand with no dock (#2823).',
    { profile: true, purist: true }, [
      { state: 'purist-no-dock', selector: '.home-nav.bare #m-playbig', absent: '#m-friends1:not([hidden])' },
    ]),
  home('home-event', 'Home · weekly event chip', 'The event button above the bar shows the name and the time left of this week\'s event; it opens the event details (weekly-event cases). The clock is pinned (fixture port).',
    { profile: true, weeklyEvent: true }, [
      { state: 'event-chip', selector: '#m-event:not([hidden]) #m-event-name:not(:empty)' }, { state: 'event-chip', selector: '#m-event:not([hidden]) #m-event-time:not(:empty)' },
    ]),
  // #3083: the signpost on the beach of a desktop. One frame for each window size; the frame places it with the game's own layout code.
  ...SIGN_CASES.map(([id, title, description, options, state, expected]) => ({
    ...home(id, title, description, { profile: true, weeklyEvent: true, questsDone: 2, careerStep: 0, ...options }, [{ state, ...expected }], false, true),
    viewports: { [state]: { width: 1280, height: 800 } }, ...(options.daytime === 'night' && { daytime: 'night' as const }),
  })),
  {
    ...home('home-sign', 'Home · signpost', 'A desktop has a signpost left of the wobble with the weekly event, the next career opponent and today\'s quests; it takes the place of the event button. It grows with the menu as far as the beach is wide enough. A desktop window without room for it keeps the event button, like phones.',
      { profile: true, weeklyEvent: true, questsDone: 2 }, [
        ...(['sign', 'sign-large'] as const).flatMap(state => [
          { state, selector: '#m-step1.has-sign #m-sign-event #m-sign-event-time:not(:empty)' },
          { state, selector: '#m-step1.has-sign #m-sign-career-next', text: () => careerEntry(0).label },
          { state, selector: '#m-step1.has-sign #m-sign-quests-done', text: () => t('menu.sign.questsDone', { n: 2, total: 3 }) }]),
        { state: 'sign-no-room', selector: '#m-event:not([hidden]) #m-event-name:not(:empty)', absent: '.has-sign' },
      ], false, true),
    viewports: { sign: { width: 1280, height: 800 }, 'sign-large': { width: 1920, height: 1080 }, 'sign-no-room': { width: 940, height: 760 } },
  },
  // Half a day off a whole number of days: the count is the same at every time of the day.
  ...([['home-holiday', 'Home · holiday', 'christmas', 9, 'holiday-flag'], ['home-winter', 'Home · winter', 'winter', 60, 'winter-flag'],
    ['home-spring', 'Home · spring', 'spring', 92, 'spring-flag'], ['home-summer', 'Home · summer', 'summer', 45, 'summer-flag'], ['home-autumn', 'Home · autumn', 'autumn', 9, 'autumn-flag']] as const).map(([id, title, season, days, state]) =>
    home(id, title, 'The flag of a holiday (#3142) or of one of the four long seasons (#3143): the flag of a theme week with the ball of the season, its name and the days that are left. It comes out of the left border of the window.',
      { profile: true, weeklyEvent: true, seasons: [season], seasonHours: days * 24 - 12 }, [
        { state, selector: `#m-week:not([hidden])[data-week="${season}"] img[src^="data:"]` },
        { state: 'days-left', selector: '#m-week-end', text: () => t('menu.week.daysLeft', { n: days }) },
      ], false, true)),
  // #3309: one flag for each running season. They come in any order; the one that ends first is on top.
  ...([['home-two-seasons', 'Home · two seasons', ['spring', 'weekFairy'], [900, 80], ['weekFairy', 'spring'], 'two-flags'],
    ['home-three-seasons', 'Home · three seasons', ['newYear', 'winter', 'christmas'], [324, 1548, 12], ['christmas', 'newYear', 'winter'], 'three-flags']] as const).map(([id, title, seasons, seasonHours, shown, state]) => ({
    ...home(id, title, 'Each running season has a flag at the left border, at most three. The one that ends first is on top and large; the others show the ball and the name, on an upright phone only the ball. In a window without room above the umbrella the lower ones go.',
      { profile: true, weeklyEvent: true, seasons, seasonHours }, [
        ...shown.map((season, at) => ({ state, selector: `#m-week${at ? `-${at + 1}` : ''}:not([hidden])[data-week="${season}"] img[src^="data:"]` })),
      ], false, true),
    viewports: { [state]: { width: 1280, height: 800 } },
  })),
  ...([['home-theme-week', 'Home · theme week', 80], ['home-theme-week-last-day', 'Home · theme week, last day', 9]] as const).map(([id, title, hours]) =>
    home(id, title, 'The violet flag at the left border in a theme week (#2950): the ball of the week, its name and its end in words. It opens the wardrobe at the week. Below 390 px width or 375 px height it shows only the ball. It hides in Purist, without a profile, and while the notice of a match in progress takes its place.',
      { profile: true, weeklyEvent: true, seasons: ['weekFairy'], seasonHours: hours }, id === 'home-theme-week'
        ? [{ state: 'week-flag', selector: '#m-week:not([hidden])[data-week="weekFairy"] img[src^="data:"]' }, { state: 'until-sunday', selector: '#m-week-end', text: () => t('menu.week.until') }]
        : [{ state: 'last-day', selector: '#m-week-end', text: () => t('menu.week.lastDay') }], false, true)),
  ...([
    ['weekSpace', 'space', 'Space Week', 'Comet, the first of the two balls of the week'],
    ['weekOcean', 'ocean', 'Ocean Week', 'Porthole, the first of the two balls of the week'],
    ['weekChampions', 'champions', 'Champions Week', 'Rosette, the ball of the week'],
    ['weekHeroes', 'superhero', 'Superhero Week', 'Masked Ball, the ball of the week'],
    ['weekTime', 'time', 'Time Travel Week', 'Pocket Watch, the ball of the week'],
  ] as const).map(([week, id, name, ball]) => home(`home-${id}-week`, `Home · ${name}`, `The violet flag in ${name} (#2950): it shows ${ball}. The rest is as in every theme week.`,
    { profile: true, weeklyEvent: true, seasons: [week], seasonHours: 80 },
    [{ state: `${id}-flag`, selector: `#m-week:not([hidden])[data-week="${week}"] img[src^="data:"]` }], false, true)),
  home('home-news', 'Home · unread news icon', 'The round news icon in the top row with a dot for unread posts; its accessible name has their number (#3080). The clock is pinned to the day after the newest post.', {},
     [
      { state: 'news-icon-badge', selector: `#m-news-icon[aria-label*="${HOME_NEWS_UNREAD}"] #m-news-badge:not([hidden]):empty` },
    ], true),
  home('home-news-playtest', 'Home · unread playtest', 'Every post is read and a playtest runs (#3082): its entry in the news counts as unread until the news was opened once.', { playtest: true },
     [
      { state: 'playtest-unread', selector: '#m-news-icon[aria-label*="1"] #m-news-badge:not([hidden]):empty' },
    ], true),
  home('home-news-loading', 'Home · news awaiting identity', 'The news badge stays hidden while the initial account lookup is unresolved.', { account: 'loading' },
     [
      { state: 'news-loading', selector: '#m-news-badge[hidden]' },
    ], true),
  // #2499: the previous visit is the newest post's day, so the account count is the posts of that day; counted from the dates, not by unreadCount, and never all posts.
  home('home-news-account', 'Home · account news count', 'Only the posts of the newest day are on or after the previous visit day. The accessible name has the account count.',
    { account: 'signed-in', previousVisit: `${NEWEST_NEWS.date}T23:59:59Z` }, [
      { state: 'news-account-count', selector: `#m-news-icon[aria-label*="${NEWS.filter(e => e.date === NEWEST_NEWS.date).length}"] #m-news-badge:not([hidden])` },
    ], true),
  home('home-account-signed-out', 'Home · account signed out, nudge', 'Signed-out profile pill with the save-progress nudge; any key dismisses it.',
    { account: 'signed-out', nudgeDue: true }, [
      { state: 'account-signed-out', selector: '#m-profile1.account-signed-out' }, { state: 'account-nudge-shown', selector: '#m-account-nudge:not([hidden])' },
      { state: 'account-nudge-dismissed', selector: '#m-account-nudge[hidden]', act: () => key(document.body, 'x') },
      // A guest on a build with accounts still has the leaderboard (it reads the public board).
      { state: 'leaderboard-icon', selector: '.home-nav-side:last-child > #m-quests + #m-board1:not([hidden]) > svg.dock-icon[aria-hidden="true"]' },
    ]),
  home('home-account-signed-in', 'Home · account signed in', 'Signed in and in sync: the check on the profile pill (#2888), no nudge.', { profile: true, account: 'signed-in', nudgeDue: true },
     [{ state: 'account-signed-in', selector: '#m-profile1.account-synced' }, { state: 'leaderboard-icon', selector: '.home-nav-side:last-child > #m-quests + #m-board1:not([hidden]) > svg.dock-icon[aria-hidden="true"]' }]),
  // #2326: the Friends tile after the wardrobe in the left half of the bar, signed in only; its mark counts the received requests.
  home('home-friends', 'Home · Friends tile', 'A signed-in player has the Friends tile right after the wardrobe (where the shop tile sat). Its red mark counts the received friend requests and the accessible name says so; without requests the mark is hidden. A quieter green mark counts the friends online or in a match (#2327), hidden while none is. The signed-out tile is home-friends-signed-out. The fixture friends port emits friends.poll on each render and friends.open on a click.',
    { profile: true, account: 'signed-in', friends: { status: 'ready', reply: { friends: [], incoming: [], outgoing: [], allowRequests: true }, pending: [] } }, [
      { state: 'friends-tile', selector: '.home-nav-side:first-child #m-inv1 + #m-friends1:not([hidden]):not([aria-label]) .nav-label', text: () => t('menu.main.friends'), absent: '#m-friends1-badge:not([hidden])' },
      { state: 'friends-requests', selector: '#m-friends1[aria-label] #m-friends1-badge:not([hidden])', text: '2', act: () => {
        const view = homeFriends.view, reply = view?.reply;
        if (!view || !reply) throw new Error('No home-friends case is mounted');
        const request = (name: string, publicId: string) => ({ player: { publicId, name, country: 'DE', level: 3, look: null }, at: 1 });
        Object.assign(view, { reply: { ...reply, incoming: [request('Bo', 'BoPublicId000000000004'), request('Kenji', 'KenjiPublicId000000005')] } });
        homeFriends.render();
      } },
      // #2327: a quieter green mark counts the friends online or in a match; hidden while none is.
      { state: 'friends-online', selector: '#m-friends1[aria-label] #m-friends1-online:not([hidden])', text: '2', act: () => {
        const view = homeFriends.view, reply = view?.reply;
        if (!view || !reply) throw new Error('No home-friends case is mounted');
        const friend = (name: string, publicId: string) => ({ publicId, name, country: 'DE', level: 3, look: null });
        Object.assign(view, { reply: { ...reply, incoming: [], friends: [friend('Ada', 'AdaPublicId00000000002'), friend('Malik', 'MalikPublicId000000001'), friend('Juno', 'JunoPublicId0000000003')] },
          presence: { AdaPublicId00000000002: 'online', MalikPublicId000000001: 'match' } });
        homeFriends.render();
      } },
    ]),
  // #2542: a signed-out player sees the same tile at the same place, with no mark; it opens the pitch (friends case, state signed-out).
  home('home-friends-signed-out', 'Home · Friends tile, signed out', 'Accounts on, nobody signed in: the Friends tile sits at the same place and size as for a signed-in player (right after the wardrobe), with neither the request mark nor the online count. A click opens the friends pitch (friends case, state signed-out). The fixture friends port emits friends.open on a click.',
    { profile: true, account: 'signed-out', friends: { status: 'off', reply: null, pending: [] } }, [
      { state: 'friends-tile-signed-out', selector: '.home-nav-side:first-child #m-inv1 + #m-friends1:not([hidden]):not([aria-label]) .nav-label', text: () => t('menu.main.friends'), absent: '#m-friends1-badge:not([hidden]), #m-friends1-online:not([hidden])' },
    ]),
];

// ---------------------------------------------------------------- Mode select
/** The panel opens on `last`; the Online cases open on their tab with Quick match. */
async function mountModes(fixture: FixtureContext, options: ServiceOptions, { last, careerStep, playtest }: { last?: PlayTile; careerStep?: number; playtest?: boolean } = {}): Promise<void> {
  // The service model gives the Online tiles their online view and emitting online actions.
  const model = await serviceModel(fixture, options);
  // The career entry (#1725) opens the career screen: emitted. A step needs the fixture profile's stats.
  model.ctx.career = careerPorts(fixture);
  model.ctx.bonusRun = bonusRunPorts(fixture);
  model.ctx.actions.openTeam = from => fixture.emit({ name: 'team.open', value: from });
  const p = model.ctx.session.profile;
  if (p && careerStep !== undefined) model.ctx.session.stats[p.id] = { ...model.ctx.session.stats[p.id]!, careerStep };
  if (playtest) {   // its card opens from the fourth tile: emitted
    model.ctx.playtest = playtestPorts(fixture);
    model.ctx.actions.openPlaytest = () => fixture.emit({ name: 'playtest.open' });
  }
  await mountPlayPanel(model.ctx, last);
  // In the game a tile's setup card is mounted before the tile opens it; here an empty one stands in (#3162).
  for (const id of ['m-step2', 'm-tour']) {
    if (!document.getElementById(id)) document.getElementById('cardwrap')!.append(Object.assign(document.createElement('div'), { id, hidden: true }));
  }
}
const modeSources = [src('mode-select.ts', 'mountModeSelect', '.modebtn'), { file: 'src/ui/device-lock.ts', symbol: 'twoPlayerLock' }];
const careerEntrySources = [src('mode-select.ts', 'mountModeSelect', '#mode-career'), { file: 'src/ui/screens/career-model.ts', symbol: 'careerEntry' }];
const lastBoss = CAREER_OPPONENTS[CAREER_OPPONENTS.length - 1]!;
const onlineCardSources = [{ file: 'src/ui/components/online-card.ts', symbol: 'mountOnlineCard' }, { file: 'src/ui/components/online-card.ts', symbol: 'onlineCardModel' }, src('mode-select.ts', 'mountModeSelect', '#mg-online')];
const tabOpen = (tab: string, panel: string, others: string) => `.play-board > #play-tabs[role="tablist"]:has(> #play-tab-${tab}[aria-selected="true"]) ~ #${panel}[role="tabpanel"][aria-labelledby="play-tab-${tab}"]:not([hidden])${others}`;
const modeCases: LibraryCase[] = [
  {
    ...decl('mode-select'), title: 'PLAY panel · Solo', group: 'Screens', description: `The panel above the bar of the home screen (#3084): three tabs, one row of tiles (two rows on an upright phone), the same height in every tab. A player without a match finds Solo with Career in yellow. The career tile has the next opponent in its picture and as its tag. PLAY, the X, Escape, Back and a tap beside the panel close it. Pick Portrait 390×844 or Landscape 844×390 in the viewport control. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'],
    obligations: ['The wobble behind the panel is part of the canvas and not of this frame.'],
    capabilities: 'Real mode-select factory over the real home screen.',
    expectations: [
      { state: 'tab-solo', selector: tabOpen('solo', 'mg-solo', ''), absent: '#m-sub h2, #mg-online:not([hidden]), #mg-local:not([hidden])' },
      { state: 'tab-solo', selector: '#play-tab-solo[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.groupSolo') },
      { state: 'tab-solo', selector: '#m-step1.covered #m-playbig[aria-expanded="true"]', role: 'button' },
      { state: 'bot', selector: '#mg-solo > .modebtn[data-mode="bot"]:first-child', role: 'button', text: () => t('menu.mode.bot') },
      { state: 'career', selector: '#mg-solo > .modebtn[data-mode="bot"] + #mode-career.on[aria-current="true"]:not([hidden]) > .mode-tag', text: () => t(CAREER_OPPONENTS[0]!.nameKey) },
      { state: 'career', selector: `#mode-career > .mode-scene[data-drawn="career ${CAREER_OPPONENTS[0]!.skin.parts[0]}"][data-ready]:first-child` },
      { state: 'run', selector: '#mode-career + #mode-run:not([hidden]) > .mode-name', text: () => t('menu.mode.run') },
      { state: 'run', selector: '#mode-run > .mode-flag:not([hidden])', text: () => t('menu.mode.flagNew') },
      { state: '2v2', selector: '#mode-run + #mode-team-solo.modebtn > .mode-scene[data-ready]' },
      { state: '2v2', selector: '#mode-team-solo > .mode-flag', text: () => t('menu.mode.flagBeta') },
      { state: '2v2', selector: '#mode-team-solo', role: 'button', text: () => t('menu.mode.2v2') },
      { state: 'bots', selector: '#mode-team-solo + .modebtn[data-mode="bots"]:last-child', role: 'button', text: () => t('menu.mode.bots') },
    ],
    mount: fixture => mountModes(fixture, {}),
  },
  {
    ...decl('mode-select-two'), title: 'PLAY panel · Local', group: 'Screens', description: `The third tab names where you play, its tiles how many play: 1v1, 2v2 and the tournament, with the height of the other tabs. The tournament was played last and is yellow. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory over the real home screen.',
    expectations: [
      { state: 'tab-two', selector: tabOpen('two', 'mg-local', ''), absent: '#mg-online:not([hidden]), #mg-solo:not([hidden])' },
      { state: 'tab-two', selector: '#play-tab-two[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.groupLocal') },
      { state: '2p', selector: '#mg-local > .modebtn[data-mode="2p"]:first-child:not(.on)', role: 'button', text: () => t('menu.mode.2p') },
      { state: '2v2', selector: '#mg-local > .modebtn[data-mode="2p"] + #mode-team.modebtn:not(.on)', role: 'button', text: () => t('menu.mode.2v2') },
      { state: '2v2', selector: '#mg-local #mode-team > .mode-flag', text: () => t('menu.mode.flagBeta') },
      { state: 'tournament', selector: '#mg-local > #mode-team + .modebtn[data-mode="tournament"].on', role: 'button', text: () => t('menu.mode.tour') },
    ],
    mount: fixture => mountModes(fixture, {}, { last: 'tournament' }),
  },
  {
    ...decl('mode-select-playtest'), title: 'PLAY panel · Playtest', group: 'Screens', description: `The fourth tab, there only while a playtest runs (#2982): a match against the bot, two against two with three bots (#3338), the two ways to play online among its players, and under the four match cards a flat info card for the new moves (#3330). Vs Bot was played last and is yellow. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: ['A playtest that ends, and the way back from a match, a search and the card, are covered by tests/unit/ui/play-panel.test.ts and tests/visual/playtest.spec.ts.'], capabilities: 'Real mode-select factory over the real home screen; fixture playtest whose server pairs its players.',
    viewports: { phone: { width: 390, height: 844 }, landscape: { width: 844, height: 390 } },
    expectations: [
      { state: 'tab-playtest', selector: tabOpen('playtest', 'mg-playtest', ''), absent: '#mg-online:not([hidden]), #mg-solo:not([hidden]), #mg-local:not([hidden])' },
      { state: 'tab-playtest', selector: '#play-tabs > :nth-child(4):last-child#play-tab-playtest[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.playtest') },
      { state: 'tab-playtest', selector: '#play-pt-bot.on:first-child', role: 'button', text: () => t('menu.mode.bot') },
      { state: 'tab-playtest', selector: '#play-pt-bot + #play-pt-2v2:not([hidden]):not(.locked)', role: 'button', text: () => t('menu.mode.2v2') },
      { state: 'tab-playtest', selector: '#play-pt-quick:not([hidden]):not(.locked)', role: 'button', text: () => t('menu.online.quick') },
      { state: 'tab-playtest', selector: '#play-pt-friend:not([hidden]):not(.locked)', role: 'button', text: () => t('menu.online.friend') },
      { state: 'tab-playtest', selector: '#play-pt-friend + #play-pt-moves.movesinfo:last-child', role: 'button', text: () => t('menu.mode.playtestMoves') },
      { state: 'phone', selector: '#play-tabs > :nth-child(4):last-child#play-tab-playtest[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.playtest') },
      { state: 'landscape', selector: '#play-tabs > :nth-child(4):last-child#play-tab-playtest[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.playtest') },
    ],
    mount: fixture => mountModes(fixture, {}, { last: 'pt-bot', playtest: true }),
  },
  {
    ...decl('mode-select-playtest-unreachable'), title: 'PLAY panel · Playtest, server unreachable', group: 'Screens', description: `The two online tiles are locked with the reason as their title, and a press names it; the bot and the card with the moves stay open. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory; fixture online view with reach unreachable.',
    expectations: [
      { state: 'playtest-unreachable', selector: '#play-pt-quick.locked[aria-disabled="true"][title]', role: 'button', text: () => t('menu.online.quick') },
      { state: 'playtest-unreachable', selector: '#play-pt-friend.locked[aria-disabled="true"][title]', role: 'button', text: () => t('menu.online.friend') },
      { state: 'playtest-unreachable', selector: '#play-pt-bot:not(.locked)', role: 'button', text: () => t('menu.mode.bot') },
    ],
    mount: fixture => mountModes(fixture, { online: { reach: 'unreachable' } }, { last: 'pt-bot', playtest: true }),
  },
  {
    ...decl('mode-select-playtest-over'), title: 'PLAY panel · Playtest over', group: 'Screens', description: `The last match was one of a playtest that ended since: the panel has three tabs again and opens on Solo with Career in yellow. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory over the real home screen; no playtest port.',
    expectations: [
      { state: 'playtest-over', selector: tabOpen('solo', 'mg-solo', ''), absent: '#play-tab-playtest, #mg-playtest:not([hidden])' },
      { state: 'playtest-over', selector: '#mode-career.on', role: 'button' },
    ],
    mount: fixture => mountModes(fixture, {}, { last: 'pt-bot' }),
  },
  {
    ...decl('mode-select-career-complete'), title: 'PLAY panel · career complete', group: 'Screens', description: `The career tile (#1725, #1818) once every opponent is beaten: the tag reads the complete state, the art shows the final boss's look; it still opens the career (emits career.open). ${FIXTURE_NOTE}`,
    sources: careerEntrySources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory; fixture profile at career step 20, emitting career port.',
    expectations: [
      { state: 'career-complete', selector: '#mode-career #mode-career-next', text: () => t('screens.career.entryDone') },
      { state: 'career-complete', selector: '#mg-solo > .modebtn[data-mode="bot"] + #mode-run + #mode-team-solo + .modebtn[data-mode="bots"] + #mode-career:last-child' },
      { state: 'career-complete', selector: `#mode-career > .mode-scene[data-drawn="career ${lastBoss.skin.parts[0]}"][data-ready]` },
    ],
    mount: fixture => mountModes(fixture, { profile: true }, { careerStep: CAREER_OPPONENTS.length }),
  },
  {
    ...decl('mode-select-purist'), title: 'PLAY panel · Purist', group: 'Screens', description: `Purist hides the career with the rest of the progression (#1725): Solo keeps Vs Bot, the Bonus Run and Bot vs Bot, and Vs Bot is yellow without a match. ${FIXTURE_NOTE}`,
    sources: careerEntrySources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory with the Purist setting on.',
    expectations: [
      { state: 'purist', selector: '#mg-solo > .modebtn[data-mode="bot"].on ~ #mode-run:not([hidden]) ~ .modebtn[data-mode="bots"]:last-child', absent: '#mode-career:not([hidden])' },
    ],
    mount: fixture => mountModes(fixture, { purist: true }),
  },
  {
    ...decl('mode-select-match-running'), title: 'PLAY panel · match in progress', group: 'Screens', description: `A bot match in progress (#2407) closes Vs Bot, Career and the Bonus Run, each with the reason. The card of that match stands on the home screen only. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: [], capabilities: 'Real mode-select factory; a fixed match in progress, no store.',
    expectations: ['.modebtn[data-mode="bot"]', '#mode-career', '#mode-run'].map(tile => ({ state: 'locked', selector: `${tile}.locked[aria-disabled="true"]`, attribute: ['title', () => t('screens.menu.openMatchBlocked')] as const })),
    mount: async fixture => {
      const { ctx } = await serviceModel(fixture, { account: 'signed-in', profile: true }), now = Date.parse('2026-12-14T12:00:00Z');
      ctx.career = careerPorts(fixture); ctx.bonusRun = bonusRunPorts(fixture);
      ctx.openMatch = { view: () => ({ state: 'open', opponent: 'Mia', sets: [1, 0], score: [7, 5], expiresAt: now + 3_600_000 }), now: () => now, continue() {}, giveUp() {} };
      await mountPlayPanel(ctx, 'bot');
    },
  },
  {
    ...decl('online-card'), title: 'Online card · signed in', group: 'Screens', description: `The Online tab of the PLAY panel, signed in, no leaderboard place known: Quick-Match and Ranked start a search (emit online.quick, online.ranked), Freund einladen opens the lobby, Turnier its room; Ranked shows its name alone. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view, signed-in account and emitting online actions, no weekly event port.',
    expectations: [
      { state: 'default', selector: tabOpen('online', 'mg-online', ' > #oc-quick.on'), absent: '#mg-solo:not([hidden]), #mg-local:not([hidden])' },
      { state: 'default', selector: '#oc-quick.modebtn > .mode-scene[aria-hidden="true"][data-ready]' },
      { state: 'default', selector: '#oc-ranked.modebtn > .mode-scene[aria-hidden="true"] ~ .mode-name[data-fit]' },
      { state: 'default', selector: '#play-tab-online[aria-selected="true"]', role: 'tab', text: () => t('menu.mode.online') },
      { state: 'default', selector: '#mg-online #oc-quick.modebtn:enabled', role: 'button', text: () => t('menu.online.quick') },
      { state: 'default', selector: '#mg-online #oc-ranked.modebtn:enabled', role: 'button', text: () => t('menu.online.ranked') },
      { state: 'default', selector: '#mg-online #oc-friend:enabled', role: 'button', text: () => t('menu.online.friend') },
      { state: 'default', selector: '#oc-quick.modebtn + #oc-ranked.modebtn + #oc-friend.modebtn + #oc-team.modebtn + #oc-cup.modebtn > .mode-scene[aria-hidden="true"][data-ready]' },
      { state: 'default', selector: '#mg-online #oc-team:enabled', role: 'button', text: () => t('menu.mode.2v2') },
      { state: 'default', selector: '#mg-online #oc-team > .mode-flag', text: () => t('menu.mode.flagBeta') },
      { state: 'default', selector: '#mg-online #oc-cup:enabled', role: 'button', text: () => t('cup.title') },
      // Without a place Ranked shows only its name; the leaderboard link is gone from the card.
      { state: 'default', selector: '#oc-ranked #oc-ranked-place[hidden]', absent: '#mg-online #oc-leaderboard, #mg-online .oc-link, #oc-ranked-place:not([hidden])' },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-in' }, { last: 'quick' }),
  },
  {
    ...decl('online-card-rank'), title: 'Online card · Ranked with the leaderboard place', group: 'Screens', description: `Signed in with a leaderboard place: Ranked shows the place as its tag in the profile header's wording (the same board read, #2588); the tile keeps its height. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture signed-in account and a public leaderboard view with the profile listed at place 12.',
    expectations: [
      { state: 'ranked-place', selector: '#mg-online #oc-ranked:enabled > #oc-ranked-place.mode-tag:not([hidden])', text: () => t('screens.profile.rank', { rank: 12 }) },
      { state: 'ranked-place', selector: '#mg-online #oc-ranked:enabled > .mode-name', text: () => t('menu.online.ranked') },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-in', profile: true, board: { status: 'ready' }, leaderboard: { status: 'ready', reply: {
      top: [], asOf: 0, activeDays: 30, regional: [], me: { state: 'listed', row: { rank: 12, name: 'Ada', country: 'DE', rating: 1500, games: 30, provisional: false, you: true } },
    } } }, { last: 'ranked' }),
  },
  {
    ...decl('online-card-rank-turbo'), title: 'Online card · Ranked with the Turbo place', group: 'Screens', description: `A player with places in Classic and Turbo (#2926): Ranked shows the one of the mode played last, with its name. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture signed-in account, a leaderboard view with both modes, and Turbo as the mode played last.',
    expectations: [{ state: 'ranked-place-turbo', selector: '#mg-online #oc-ranked:enabled > #oc-ranked-place.mode-tag:not([hidden])', text: () => t('screens.profile.rankIn', { mode: t('menu.online.rankedTurbo'), rank: 5 }) }],
    mount: fixture => {
      const place = (rank: number) => ({ state: 'listed' as const, row: { rank, name: 'Ada', country: 'DE', rating: 1500, games: 30, provisional: false, you: true } });
      return mountModes(fixture, { account: 'signed-in', profile: true, board: { status: 'ready' }, lastRankedMode: 'turbo', leaderboard: { status: 'ready', reply: {
        top: [], asOf: 0, activeDays: 30, regional: [], me: place(3), mode: 'classic', modes: { classic: place(3), turbo: place(5) },
      } } }, { last: 'ranked' });
    },
  },
  {
    ...decl('online-card-signed-out'), title: 'Online card · signed out', group: 'Screens', description: `Accounts on, nobody signed in: Ranked reads "Für Ranked anmelden" and opens sign-in (emits account.open), never the ranked search. Quick-Match stays open to guests. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view and signed-out account.',
    expectations: [
      { state: 'signed-out', selector: '#mg-online #oc-ranked:enabled', role: 'button', text: () => t('menu.online.rankedSignIn') },
      { state: 'signed-out', selector: '#mg-online #oc-quick:enabled', role: 'button', text: () => t('menu.online.quick') },
      { state: 'signed-out', selector: '#mg-online #oc-friend:enabled', role: 'button', text: () => t('menu.online.friend'), absent: '#mg-online #oc-ranked-place:not([hidden]), #mg-online #oc-leaderboard' },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-out' }, { last: 'quick' }),
  },
  {
    ...decl('online-card-lookup'), title: 'Online card · account lookup pending', group: 'Screens', description: `Accounts on, the first account lookup has not answered: Ranked reads Ranked but stays disabled until it is known whether to search or to ask for sign-in (rankedStart: wait). Quick-Match stays open. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view and an account lookup that has not settled.',
    expectations: [
      { state: 'lookup-pending', selector: '#mg-online #oc-ranked:disabled', role: 'button', text: () => t('menu.online.ranked') },
      { state: 'lookup-pending', selector: '#mg-online #oc-quick:enabled', role: 'button', text: () => t('menu.online.quick') },
    ],
    mount: fixture => mountModes(fixture, { account: 'loading' }, { last: 'quick' }),
  },
  {
    ...decl('online-card-accounts-off'), title: 'Online card · accounts off', group: 'Screens', description: `Without the account service there is no Ranked; Quick-Match and Freund einladen stay. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture account view with accounts disabled.',
    expectations: [
      { state: 'accounts-off', selector: '#mg-online #oc-quick:enabled', role: 'button', absent: '#mg-online #oc-ranked:not([hidden])' },
    ],
    mount: fixture => mountModes(fixture, { accountView: { enabled: false } }, { last: 'quick' }),
  },
  {
    ...decl('online-card-unreachable'), title: 'Online card · server unreachable', group: 'Screens', description: `The last online attempt could not reach the signalling server: Quick-Match, Ranked and Freund einladen are disabled, "Server nicht erreichbar" and "Erneut versuchen" stand over the tiles, inside the same height; a place on Ranked stays. Retry (emits online.retryReach) clears the flag, opens the buttons and focuses Quick-Match. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view with reach unreachable; Retry sets it back to ok.',
    expectations: [
      { state: 'unreachable', selector: '#mg-online #oc-quick:disabled', role: 'button' },
      { state: 'unreachable', selector: '#mg-online #oc-ranked:disabled', role: 'button' },
      { state: 'unreachable', selector: '#mg-online #oc-friend:disabled', role: 'button' },
      { state: 'unreachable', selector: '#mg-online #oc-team:disabled', role: 'button' },
      { state: 'unreachable', selector: '#mg-online #oc-cup:disabled', role: 'button' },
      { state: 'unreachable', selector: '#mg-online #oc-status:not([hidden])', text: () => t('menu.online.unreachable') },
      { state: 'unreachable', selector: '#mg-online #oc-retry:enabled:not([hidden])', role: 'button', text: () => t('menu.online.retry') },
      { state: 'retried', selector: '#mg-online #oc-quick:enabled', act: () => document.querySelector<HTMLButtonElement>('#oc-retry')!.click(), absent: '#mg-online #oc-status:not([hidden]), #mg-online #oc-retry:not([hidden])' },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-in', online: { reach: 'unreachable' } }, { last: 'quick' }),
  },
  {
    ...decl('online-card-offline'), title: 'Online card · browser offline', group: 'Screens', description: `The browser reports no network: the three buttons are disabled, "Keine Internetverbindung" and "Erneut versuchen" show. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view with reach offline.',
    expectations: [
      { state: 'offline', selector: '#mg-online #oc-quick:disabled', role: 'button' },
      { state: 'offline', selector: '#mg-online #oc-status:not([hidden])', text: () => t('menu.online.offline') },
      { state: 'offline', selector: '#mg-online #oc-retry:not([hidden])', role: 'button' },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-in', online: { reach: 'offline' } }, { last: 'quick' }),
  },
  {
    ...decl('online-card-search-running'), title: 'Online card · search running', group: 'Screens', description: `A search is under way (the card renders behind the search screen): Quick-Match, Ranked and Freund einladen are disabled so no second search starts. No status line. ${FIXTURE_NOTE}`,
    sources: onlineCardSources, owners: ['m-sub'], obligations: [],
    capabilities: 'Real mode-select factory; fixture online view with a waiting quick search.',
    expectations: [
      { state: 'search-running', selector: '#mg-online #oc-quick:disabled', role: 'button', absent: '#mg-online #oc-status:not([hidden]), #mg-online #oc-retry:not([hidden])' },
      { state: 'search-running', selector: '#mg-online #oc-ranked:disabled', role: 'button' },
      { state: 'search-running', selector: '#mg-online #oc-friend:disabled', role: 'button' },
      { state: 'search-running', selector: '#mg-online #oc-team:disabled', role: 'button' },
      { state: 'search-running', selector: '#mg-online #oc-cup:disabled', role: 'button' },
    ],
    mount: fixture => mountModes(fixture, { account: 'signed-in', online: { conn: { phase: 'waiting', quick: true } } }, { last: 'quick' }),
  },
  {
    ...decl('mode-select-two-player-locked'), title: 'PLAY panel · no local play', group: 'Screens', description: `A phone without a second input device cannot be shared (#3329): the Local tab shows one message with a picture in place of its three tiles, and the panel does not open on it. ${FIXTURE_NOTE}`,
    sources: modeSources, owners: ['m-sub'], obligations: [], capabilities: 'Fixture device facts: coarse pointer only, 390 px short side, no gamepad.',
    expectations: [
      { state: 'local-message', selector: '#mg-local:not([hidden]) > #play-two-empty:not([hidden]) .empty-title', text: () => t('menu.mode.localEmpty') },
      { state: 'local-message', selector: '#play-two-empty .play-two-text', text: () => t('menu.twoPlayerLock'), absent: '#mg-local > .modebtn:not([hidden])' },
      { state: 'local-message', selector: '#play-two-empty .empty-scene[data-painted]' },
    ],
    mount: async fixture => {
      await mountModes(fixture, { phone: true }, { last: '2p' });
      document.getElementById('play-tab-two')!.click();   // the panel opens on Solo, never on a tab with nothing to play
    },
  },
];

// ---------------------------------------------------------------- Match setup
async function mountSetup(fixture: FixtureContext, options: ScreenOptions, after?: (api: SetupApi) => void, before?: (ctx: SetupApi['ctx']) => void): Promise<void> {
  const [{ mountMatchSetup }, model] = await Promise.all([import('../../../src/ui/screens/match-setup'), screenModel(fixture, options)]);
  before?.(model.ctx);
  if (options.mode === 'tournament') {
    const players = tourPlayers(['Ada', 'Bo', 'Cy']);
    Object.assign(model.ctx.session.tour, { players, stage: 'running', cur: { a: players[0], b: players[1], m: { a: 0, b: 1, srcA: null, srcB: null, winner: null, done: false, score: '', label: 'Final' } } });
  }
  const setup = mountMatchSetup(cardRoot(), model.ctx);
  model.ctx.router.register(setup.def, setup.el);
  model.ctx.router.show('m-step2');
  setup.prepare();
  setup.render();
  window.__wbSetup = { ctx: model.ctx, render: () => setup.render() };
  after?.(window.__wbSetup);
}
interface SetupApi { ctx: Awaited<ReturnType<typeof screenModel>>['ctx']; render(): void }
declare global { interface Window { __wbSetup?: SetupApi } }
const setupApi = (): SetupApi => window.__wbSetup!;
const setupSources = [src('match-setup.ts', 'mountMatchSetup / renderStep2', '#m-step2'), { file: 'src/ui/components/input-selection.ts', symbol: 'inputSelectionChips' }];
const mutableQuery = (api: SetupApi) => api.ctx.query as { -readonly [K in keyof typeof api.ctx.query]: (typeof api.ctx.query)[K] };
const setup = (id: string, title: string, description: string, options: ScreenOptions, expectations: StateExpectation[], obligations: string[] = []): LibraryCase => ({
  ...decl(id), title, group: 'Screens', description: `${description} ${FIXTURE_NOTE}`, sources: setupSources, owners: ['m-step2'], expectations,
  obligations, capabilities: 'Real match-setup factory, chips and dropdowns; session mutations stay in the fixture session.',
  // Cases about the rules open the folded line (#3257); the others show the screen as a player meets it.
  mount: fixture => mountSetup(fixture, options, options.custom || options.paused || options.mode === 'tournament' ? openMatchRules : undefined),
});
const openMatchRules = (): void => { const head = document.querySelector<HTMLButtonElement>('#m-rules-head[aria-expanded=false]'); head?.click(); };
const foldMatchRules = (): void => { document.querySelector<HTMLButtonElement>('#m-rules-head[aria-expanded=true]')?.click(); };
/** Two pad model names (#2571): a long real-world id and a short one. */
const PAD_NAMES = ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'DualSense Wireless Controller'] as const;
/** The fixture pad claim: `cancel` and `claim` act as B and as a press on the first pad of a running claim. */
interface PadClaimFixture { needed: boolean; cancel(): void; claim(): void }
declare global { interface Window { __wbPadClaim?: PadClaimFixture } }
/** Local two-player setup with two pads in the frame (#2571). `needed`: no claim holds yet, so Play waits for one. */
const padSetup = (id: string, title: string, description: string, needed: boolean, expectations: StateExpectation[]): LibraryCase => ({
  ...setup(id, title, description, { mode: '2p', devs: ['gamepad', 'gamepad'] }, expectations),
  sources: [...setupSources, { file: 'src/ui/components/pad-claim.ts', symbol: 'padClaimRow' }],
  mount: fixture => mountSetup(fixture, { mode: '2p', devs: ['gamepad', 'gamepad'] }, undefined, ctx => {
    const f: PadClaimFixture = { needed, cancel: () => {}, claim: () => {} };
    window.__wbPadClaim = f;
    const env = ctx.deviceEnv;
    ctx.deviceEnv = () => ({ ...env(), gamepads: 2 });
    ctx.padClaim = {
      fallback: () => null,
      lost: () => [null, null],
      state: () => ({ needed: f.needed, sides: f.needed ? [null, null] : PAD_NAMES }),
      claim: (_side, onClaimed, onCancel) => {
        fixture.emit({ name: 'setup.pad-claim' });
        f.cancel = onCancel; f.claim = () => { f.needed = false; onClaimed(PAD_NAMES); };
        return () => {};
      },
    };
  }),
});
const padClaim = (): PadClaimFixture => window.__wbPadClaim!;
/** A click on the idle row's control, as a player does; nothing when a claim already runs. */
const startPadClaim = (): void => { document.querySelector<HTMLButtonElement>('#m-pad-claim[data-phase=idle] .pad-claim-start')?.click(); };
/** The environment tab with this arena and light (#2815), once the picture is painted. */
const showArena = async (arena: number, daytime: number): Promise<void> => {
  const api = setupApi(); Object.assign(api.ctx.session.custom, { arena, daytime }); mutableQuery(api).menuMode = 'start'; api.render();
  document.getElementById('tab-cu-environment')!.click();
  for (let i = 0; i < 100 && !document.querySelector(`#pv-cu-arena > [data-shows="${arena}/${daytime}"], #pv-cu-arena.is-random > svg`); i++) await wait(50);
};
const setupCases: LibraryCase[] = [
  setup('setup-bot', 'Setup · vs bot', 'Single player: profile slot first, then the same screen with a guest name field.', { mode: 'bot', profile: true },
     [
      { state: 'bot', selector: '#m-vs.bot-vs' }, { state: 'bot', selector: '#m-vs [data-icon="achievement:robot"] > svg' }, { state: 'profile-slot', selector: '#r-prof1:not([hidden])' }, { state: 'profile-slot', selector: '#pf-chip1 .flag-icon img[alt]:not([alt=""])' },
      { state: 'guest-slot', selector: '#r-name1:not([hidden])', act: () => { const api = setupApi(); api.ctx.session.profile = null; api.render(); } },
      { state: 'rules-folded', selector: '#m-rules-head[aria-expanded=false]', also: '#m-court .setup-court .beach-figure > canvas', act: foldMatchRules },
      { state: 'regular-rules', selector: '#m-step2 #r-sets:not([hidden])', act: openMatchRules }, { state: 'setup-flow', selector: '#m-step2 > .actions #m-play.primary:not(.big)' },
      { state: 'close-x', selector: '#m-step2 > #m-back.pclose', text: () => t('menu.back') },
      // #1815: no personality row; every bot match draws one at random and never shows it.
      { state: 'bot', selector: '#m-step2 #r-diff', absent: '#r-pers, #c-pers, #m-pers-hint' },
    ]),
  setup('setup-bots', 'Setup · bot vs bot', 'Two bots: no human input or colour rows.', { mode: 'bots' }, [{ state: 'bots', selector: '#m-vs.bot-vs' },
      { state: 'custom-on', selector: '#cu-points [role=combobox]', also: '#c-rules', act: () => { const api = setupApi(); api.ctx.session.custom.on = true; api.render(); openMatchRules(); } }]),
  setup('setup-local-two', 'Setup · local two players', 'Two human slots with distinct inputs (WASD and arrows).', { mode: '2p', devs: ['wasd', 'arrows'] },
     [
      { state: 'input-dropdown', selector: '#m-slots .dd-btn[role=combobox]' },
      { state: 'input-open', selector: '#m-slots .dd.open .dd-opt[aria-selected=true] .dd-check:not([hidden])', act: () => { setupApi().render(); document.querySelector<HTMLButtonElement>('#m-slots .dd-btn')!.click(); } },
      { state: 'local-two', selector: '#m-slots:not([hidden])' }, { state: 'slots', selector: '#m-slots input' }, { state: 'input-free', selector: '#m-input-conflict[hidden]' },
    ]),
  setup('setup-local-two-conflict', 'Setup · local two, input conflict', 'Both players on WASD: the explanation appears and Play is disabled.', { mode: '2p', devs: ['wasd', 'wasd'] },
     [
      { state: 'input-conflict', selector: '#m-input-conflict:not([hidden])', also: '#m-input-conflict .ic svg' }, { state: 'play-disabled', selector: '#m-play:disabled' },
    ]),
  padSetup('setup-local-two-pads', 'Setup · local two, pad side claim', 'Both players on gamepads with two pads and no claim (#2571): the row shows "Choose sides" and Play waits. The control starts the claim: the left player presses a button. B ends it and the row is idle again.', true,
    [
      { state: 'pad-claim-idle', selector: '#m-pad-claim[data-phase=idle] .pad-claim-start', also: '#m-play:disabled' },
      // No claim runs, so the text sends the player to the control instead of asking for a press.
      { state: 'pad-claim-idle', selector: '#m-input-conflict > span:last-child', text: () => t('screens.input.conflict.pad-claim-idle') },
      { state: 'pad-claim', selector: '#m-pad-claim[data-phase=capture] .pad-claim-prompt', text: () => t('screens.padClaim.prompt'), act: () => startPadClaim(), also: '#m-play:disabled' },
      { state: 'pad-claimed', selector: '#m-pad-claim[data-phase=idle] .pad-claim-sides', act: () => { startPadClaim(); padClaim().claim(); }, also: '#m-play:not(:disabled)' },
    ]),
  padSetup('setup-local-two-pads-claimed', 'Setup · local two, pads claimed', 'A claim holds (#2571): the model name of each side and the control that claims again; Play is free.', false,
    [{ state: 'pads-claimed', selector: '#m-pad-claim[data-phase=idle] .pad-claim-name[title]', also: '#m-play:not(:disabled)' }]),
  setup('setup-tournament-match', 'Setup · tournament match', 'The next tournament pairing with its fixed colours and input rows. In a run that started with Custom rules (#1667) the step shows the run\'s copy of the seven rules, locked, never Sets and Tempo from the settings.', { mode: 'tournament' },
    [{ state: 'tournament-match', selector: '#m-vs' },
      { state: 'custom-run-locked', selector: '#cu-points [role=combobox]:disabled', text: () => t('menu.setup.to', { n: 21 }), also: '#l-cu-points .lockmark svg', absent: '#r-sets:not([hidden])',
        act: () => { const api = setupApi(), s = api.ctx.session; Object.assign(s.tour.rules, { on: true, points: 21, gravity: 0.7 }); Object.assign(s, { setsMode: 3, turbo: true }); s.custom.on = false; api.render(); } }],
    ['The tournament overlay and bracket around this match are shown by the tournament-* cases.']),
  setup('setup-custom-rules', 'Setup · custom rules', 'Local coop with custom dropdowns (closed, open and locked); two or three options are a joined strip, on and off is a switch, and Reset stands in the bottom row.', { mode: '2p', custom: true, devs: ['wasd', 'arrows'] },
     [
      { state: 'rules-summary', selector: '#m-rules-head[aria-expanded=false] #m-rules-sub', text: () => [t('menu.setup.custom'), t('menu.setup.oneSet'), t('menu.setup.ruleValue', { row: t('menu.setup.speed'), value: `${t('menu.setup.speed.1')}\u00a0(1×)` }), t('menu.setup.to', { n: 15 })].join(' · '), act: foldMatchRules },
      { state: 'custom-rules', selector: '#cu-points [role=combobox]', also: '#cu-speed .dd-opt .inline-icon svg[aria-hidden="true"], #cu-grav .dd-opt .inline-icon svg[aria-hidden="true"]', act: openMatchRules },
      { state: 'environment-tab', selector: '#panel-cu-environment:not([hidden]) #cu-grav', act: () => document.getElementById('tab-cu-environment')!.click() },
      { state: 'special-tab', selector: '#panel-cu-special:not([hidden]) #cu-speedup', act: () => document.getElementById('tab-cu-special')!.click() },
      { state: 'rule-help', selector: '#r-cu-catchup .helppanel:not([hidden])', text: () => t('menu.setup.help.catchup'), act: () => { document.getElementById('tab-cu-special')!.click(); document.querySelector<HTMLButtonElement>('#r-cu-catchup .helpbtn')!.click(); } },
      { state: 'changed-tabs', selector: '#tab-cu-environment[data-changed=true]', act: () => { const api = setupApi(); api.ctx.session.custom.gravity = .7; api.render(); } },
      { state: 'points-open', selector: '#cu-points .dd.open [role=listbox]:not([hidden])', act: () => { setupApi().render(); document.getElementById('tab-cu-basic')!.click(); document.querySelector<HTMLButtonElement>('#cu-points .dd-btn')!.click(); } },
      { state: 'arena-open', selector: '#cu-arena .dd.open [role=option]', act: () => { document.getElementById('tab-cu-environment')!.click(); document.querySelector<HTMLButtonElement>('#cu-arena .dd-btn')!.click(); } },
      { state: 'daytime-open', selector: '#cu-daytime .dd.open [role=option]', act: () => { document.getElementById('tab-cu-environment')!.click(); document.querySelector<HTMLButtonElement>('#cu-daytime .dd-btn')!.click(); } },
      { state: 'gravity-open', selector: '#cu-grav .dd.open .dd-opt[aria-selected=true] .dd-check:not([hidden])', act: () => { setupApi().render(); document.getElementById('tab-cu-environment')!.click(); document.querySelector<HTMLButtonElement>('#cu-grav .dd-btn')!.click(); } },
      { state: 'locked-controls', selector: '#cu-points [role=combobox]:disabled', also: '#c-rules.locked', act: () => { const api = setupApi(); mutableQuery(api).menuMode = 'pause'; api.render(); document.getElementById('tab-cu-basic')!.click(); } },
      // Reset to defaults (#1965): disabled while every rule is standard, enabled after a change, disabled in a locked panel.
      // Acts run in order in one frame: reset-enabled leaves the pause that locked-controls entered.
      { state: 'reset-disabled', selector: '#reset-cu-:disabled', text: () => t('menu.setup.reset') },
      { state: 'reset-enabled', selector: '#reset-cu-:not(:disabled)', text: () => t('menu.setup.reset'), act: () => { const api = setupApi(); api.ctx.session.custom.gravity = .7; mutableQuery(api).menuMode = 'start'; api.render(); } },
      { state: 'reset-locked', selector: '#reset-cu-:disabled', also: '#cu-points [role=combobox]:disabled', act: () => { const api = setupApi(); api.ctx.session.custom.gravity = .7; mutableQuery(api).menuMode = 'pause'; api.render(); } },
      { state: 'arena-preview', selector: '#pv-cu-arena > canvas[data-shows="1/4"]', act: () => showArena(1, 4) },
      { state: 'arena-preview-night', selector: '#pv-cu-arena > canvas[data-shows="4/5"]', act: () => showArena(4, 5) },
      { state: 'arena-preview-random', selector: '#pv-cu-arena.is-random > svg', act: () => showArena(9, 2) },
    ]),
  // VS bar on a phone (#1441): the frame width is the phone width, so open frame.html?case=…&verify=off at 320, 375 or 390 to see it there.
  { ...setup('setup-vs-bot-names', 'Setup · VS bar, long bot name', 'Each plate keeps the mark and the name on one line, a long name ends in an ellipsis, and the level or difficulty sits on its own line below.', { mode: 'bot', profile: true },
     [
      { state: 'vs-name-line', selector: '#m-vs .pl:last-child .pname > .inline-icon[data-icon="achievement:robot"] + b', text: 'Asynchroner Prakti' },
      { state: 'vs-detail-line', selector: '#m-vs .pl:last-child .pn > .pname + small', text: () => t('menu.diff.1') },
    ]), mount: fixture => mountSetup(fixture, { mode: 'bot', profile: true }, api => {
      if (api.ctx.session.profile) api.ctx.session.profile.name = 'Volker';
      mutableQuery(api).botName = () => 'Asynchroner Prakti'; api.render();
    }) },
  { ...setup('setup-vs-two-names', 'Setup · VS bar, two long names', 'Two players with long names: each stays on one line inside its plate and ends in an ellipsis instead of wrapping.', { mode: '2p', devs: ['wasd', 'arrows'] },
     [{ state: 'vs-two-names', selector: '#m-vs .pl:last-child .pname b', text: 'Asynchroner Praktikant' }]),
    mount: fixture => mountSetup(fixture, { mode: '2p', devs: ['wasd', 'arrows'] }, api => { api.ctx.session.playerNames[0] = 'BeachVolleyPlayerX'; api.ctx.session.playerNames[1] = 'Asynchroner Praktikant'; api.render(); }) },
  setup('setup-paused', 'Setup · paused match', 'Opened from the pause menu: the primary button reads Resume, the rule strips are locked and each locked row carries the lock mark under the hint.', { mode: 'bot', paused: true, profile: true },
     [{ state: 'paused-resume', selector: '#c-sets.locked' },
      { state: 'custom-locked', selector: '#cu-points [role=combobox]:disabled', also: '#l-cu-points .lockmark svg', act: () => { const api = setupApi(); api.ctx.session.custom.on = true; api.render(); } },
      { state: 'close-to-pause', selector: '#m-step2 > #m-back.pclose', text: () => t('menu.setup.backToPause') }, { state: 'locked-hint', selector: '#m-locked-hint:not([hidden])', also: '#l-sets .lockmark svg' }]),
];

// ---------------------------------------------------------------- Tournament setup
const LONG = '123456789012345678';
const tourSetup = async (fixture: FixtureContext): Promise<void> => {
  const [{ mountTournamentSetup }, model] = await Promise.all([import('../../../src/ui/screens/tournament-setup'), screenModel(fixture, { mode: 'tournament', profile: true })]);
  model.ctx.session.tour.players = tourPlayers(['Ada', 'Bo', 'Cy', 'Di'], model.ctx.session.profile?.id ?? null);
  const handle = mountTournamentSetup(cardRoot(), model.ctx);
  model.ctx.router.register(handle.def, handle.el);
  model.ctx.router.show('m-tour');
  handle.render();
  window.__wbSetup = { ctx: model.ctx, render: () => handle.render() };
};
/** Custom on with two changed rules (points 21, Moon gravity), as the solo setup left them. */
const customTour = (points = 21): void => { const api = setupApi(); Object.assign(api.ctx.session.custom, { on: true, points, gravity: 0.7 }); api.render(); };
const openRules = (): void => { openTourRules(); if (document.getElementById('t-rules-pop')!.hidden) click('#t-rules-edit'); };
const closePlayer = (): void => { if (!document.getElementById('t-player-pop')!.hidden) click('#t-player-close'); };
const openTourRules = (): void => { closePlayer(); document.querySelector<HTMLButtonElement>('#t-fold-head[aria-expanded=false]')?.click(); };
const openPlayer = (index: number): void => { closePlayer(); click(`#t-tile-${index}`); };
/** The language with the longest rule labels and popup texts (measured over the 8 languages, #1667 T2). */
const LONG_LOCALE = 'fr';
const tournamentCases: LibraryCase[] = [{
  ...decl('tournament-setup'), title: 'Tournament setup · player tiles, player card and rules', group: 'Screens',
  description: `Two, three, four and eight players as tiles with a dashed tile that adds one; a tap opens the card of a player; the rules are folded behind one line (#3257). Long names, the card and open input dropdowns. With three players in single elimination a line above Start says the tournament prize needs two wins and a bye does not count (#2670). The Rules row (#1667) switches to the solo setup's Custom set: its pill line, changed rules marked, stands in for Sets and Tempo. The conflict state keeps shared assignments: only the next pairing in the bracket checks an input conflict. ${FIXTURE_NOTE}`,
  sources: [src('tournament-setup.ts', 'mountTournamentSetup / drawTourSetup', '#cardwrap > #m-tour'), { file: 'src/ui/components/slot.ts', symbol: 'renderSlot' }, { file: 'src/ui/components/rule-pills.ts', symbol: 'customRulePills / rulePills', selector: '#t-pills' }],
  owners: ['m-tour'],
  obligations: ['The tournament overlay, bracket and podium are shown by the tournament-* cases.'], capabilities: 'Real tournament-setup factory; players live in the fixture session.',
  expectations: [
    { state: 'default', selector: '#t-start' },
    { state: 'two-players', selector: '#t-start:disabled', act: () => { const api = setupApi(); api.ctx.session.tour.players = tourPlayers(['Ada', 'Bo'], api.ctx.session.profile?.id ?? null); api.render(); } },
    { state: 'populated', selector: '#t-players > :nth-child(8)', act: () => { const api = setupApi(); api.ctx.session.tour.players = tourPlayers(['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'], api.ctx.session.profile?.id ?? null); api.render(); } },
    { state: 'long-names', selector: '#t-player-body input', value: LONG, act: () => { const api = setupApi(); api.ctx.session.tour.players = tourPlayers(Array.from({ length: 8 }, () => LONG)); api.render(); openPlayer(0); } },
    { state: 'player-card', selector: '#t-player-pop:not([hidden]) #t-player-foot .rm', text: () => t('screens.slot.removePlayer'), act: () => openPlayer(1) },
    { state: 'rules-folded', selector: '#t-fold-head[aria-expanded=false] #t-fold-sub', text: () => [t('menu.setup.bo3'), t('menu.setup.speedNormal'), t('menu.tsetup.single')].join(' · ') },
    { state: 'setup-flow', selector: '#m-tour > .actions #t-start' },
    { state: 'turbo', selector: '#t-speed .strip-opt:last-child[aria-pressed=true]', act: () => { openTourRules(); const api = setupApi(); api.ctx.session.turbo = true; api.render(); } },
    { state: 'input-open', selector: '#t-slot-device-0 [role=listbox]:not([hidden])', act: async () => { openPlayer(0); const button = document.querySelector<HTMLElement>('#t-slot-device-0 [role=combobox]')!; button.scrollIntoView({ block: 'center' }); await wait(0); button.click(); } },
    { state: 'input-conflict', selector: '#t-slot-device-1 [role=option][aria-selected=true]', text: 'WASD', act: () => { const api = setupApi(); api.ctx.session.tour.players.forEach(p => p.device = 'wasd'); api.render(); openPlayer(1); } },
    { state: 'rules-standard', selector: '#t-rules .strip-opt[aria-pressed=true]', text: () => t('menu.setup.standard'), also: '#t-speed-row:not([hidden]) #t-speed', absent: '#t-pills:not([hidden])', act: openTourRules },
    { state: 'rules-custom', selector: '#t-pills:not([hidden]) .pill:nth-child(3).changed', text: () => t('menu.setup.to', { n: 21 }), also: '#t-speed-row[hidden]',
      act: () => { openTourRules(); const api = setupApi(); Object.assign(api.ctx.session.custom, { on: true, points: 21, gravity: 0.7 }); api.render(); } },
    // #2670: three players in single elimination give one seat a bye, so its champion can end below the award's won matches.
    { state: 'award-hint', selector: '#t-award-hint:not([hidden])', text: () => t('menu.tsetup.awardWins', { n: PODIUM_MIN_WINS }),
      act: () => { openTourRules(); const api = setupApi(); api.ctx.session.tour.format = 'single'; api.ctx.session.tour.players = tourPlayers(['Ada', 'Bo', 'Cy'], api.ctx.session.profile?.id ?? null); api.render(); } },
  ],
  mount: tourSetup,
}, {
  ...decl('tournament-rules-popup'), title: 'Tournament setup · Custom rules popup', group: 'Screens',
  description: `"Change rules" under the pill line opens a popup with the shared rule controls grouped into Basic, Environment and Special tabs (one implementation, custom-rule-controls.ts). A pick shows at once in the pill line; below 15 points the setup says the run pays no tournament prize. The popup traps focus, closes on Escape, the X or a tap on the dim, and gives the focus back to "Change rules". ${FIXTURE_NOTE}`,
  sources: [src('tournament-setup.ts', 'mountTournamentSetup / openRules', '#m-tour > #t-rules-pop'), { file: 'src/ui/components/custom-rule-controls.ts', symbol: 'customRuleRowsHtml / renderCustomRuleControls', selector: '#t-rules-pop .sect' }, { file: 'src/ui/components/rule-pills.ts', symbol: 'rulePills', selector: '#t-pills' }],
  owners: ['m-tour'], obligations: [], capabilities: 'Real tournament-setup factory and rule controls; the rule set lives in the fixture session.',
  expectations: [
    { state: 'open', selector: '#t-rules-pop:not([hidden]) #tcu-points [role=combobox]', text: () => t('menu.setup.to', { n: 21 }), also: '#t-rules-edit[aria-expanded="true"]', act: () => { customTour(); openRules(); } },
    { state: 'changed', selector: '#t-pills .pill:nth-child(3).changed', text: () => t('menu.setup.to', { n: 10 }), also: '#t-pills .pill.changed .pill-mark',
      act: () => { customTour(10); openRules(); } },
    { state: 'no-prize-hint', selector: '#t-noprize:not([hidden])', text: () => t('menu.tsetup.noPrize', { n: 15 }), act: () => customTour(10) },
    { state: 'long-locale', selector: '#t-rules-pop:not([hidden]) #l-tcu-ball', text: () => t('menu.setup.ballSize'),
      act: async () => {
        const [{ loadLang, setLang }, { applyI18n }] = await Promise.all([import('../../../src/i18n'), import('../../../src/ui/i18n-dom')]);
        await loadLang(LONG_LOCALE); setLang(LONG_LOCALE); document.documentElement.lang = LONG_LOCALE; applyI18n(document);
        customTour(10); openRules(); document.getElementById('tab-tcu-environment')!.click();
      } },
  ],
  mount: tourSetup,
}];

// ---------------------------------------------------------------- Onboarding
/** Sends the sign-in mail from the login view, then submits a code in the check-your-mail state. */
async function enterOnboardingCode(code: string): Promise<void> {
  await sendOnboardingMail();
  (document.getElementById('ob-code') as HTMLInputElement).value = code;
  (document.getElementById('ob-code-form') as HTMLFormElement).requestSubmit();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
}
/** Sends the sign-in mail from the login view and waits for the check-your-mail state. */
async function sendOnboardingMail(): Promise<void> {
  showOnboardingView('login');
  (document.getElementById('ob-email') as HTMLInputElement).value = 'a@b.test';
  (document.getElementById('ob-login-form') as HTMLFormElement).requestSubmit();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
}
/** Ends the wait of the mailed address: one render with the frame clock 61 s on, then the real clock again. */
function endOnboardingWait(): void {
  const now = Date.now;
  Date.now = () => now.call(Date) + 61_000;
  try { setupApi().render(); } finally { Date.now = now; }
}
/** Moves the onboarding card to one of its views by clicking through its own buttons, from whichever view is open. */
function showOnboardingView(view: 'start' | 'profile' | 'login'): void {
  const click = (id: string): void => (document.getElementById(id) as HTMLButtonElement).click();
  if (!document.getElementById('ob-profile')!.hidden) click('ob-back');
  if (!document.getElementById('ob-loginview')!.hidden) click('ob-login-back');
  if (view === 'profile') click('ob-new');
  if (view === 'login') click('ob-login');
}
const onboardingCase: LibraryCase = {
  ...decl('onboarding'), title: 'Onboarding · start, login, mail resend, draft, random name, tilt permission', group: 'Screens',
  description: `First-run card on a tilt-capable touch device: the centred start screen with its own logo (the home brand, version and tagline stay hidden, #2166), a game explanation, two actions and one globe language dropdown above the card on all four views (#2318), the email login with its check-your-mail state (resend with a cooldown in seconds that survives Back and a changed address, a refused resend that waits as long as the server says, change address, "Sending…" while a request runs, #2312), and the profile draft with the new wobble beside the form (above it on phones), which takes each picked colour and hops for a colour or a rolled name (#2811). Every view ends with the imprint and privacy links under its buttons (#2317). Each inner view has its own label-style heading; its supporting copy uses the news body text size. Tilt pending keeps the previous selection; denied tilt is never shown as selected. ${FIXTURE_NOTE}`,
  sources: [src('onboarding.ts', 'mountOnboarding / renderOnboard', '#m-onboard'), src('main-menu.ts', 'mountMainMenu', '#m-brand'), { file: 'src/ui/components/menu-brand.ts', symbol: 'createMenuBrand' }, { file: 'src/ui/components/input-selection.ts', symbol: 'inputSelectionChips', selector: '#ob-dev' }, { file: 'src/render/skins/item-image.ts', symbol: 'drawResultWobble', selector: '#ob-wobble' }, { file: 'src/ui/legal/links.ts', symbol: 'renderLegalLinks', selector: '#ob-legal' }],
  owners: ['m-onboard'],
  obligations: ['Stale tilt callbacks after submit are not exercised; the real iOS permission prompt is a platform limit.', 'The link request is a fixture port that reports the mail as sent; the real mail and its link are not exercised. The mail-sending state holds the request open; resend-ready moves the frame clock past the 60 s cooldown for one render instead of waiting; resend-refused answers the resend as refused with a 30 s wait, the real server limit is not exercised.', 'The code check is a fixture port: 111111 answers wrong, 222222 answers expired. The real server check, the binding cookie and the profile load after a good code are not exercised.'],
  capabilities: 'Fixture: coarse pointer + tilt. The permission result is a controlled promise, not a sensor.',
  expectations: [
    { state: 'start', selector: '#ob-start #ob-new.primary', act: () => showOnboardingView('start'), also: '#ob-start #ob-login' },
    { state: 'start', selector: '#ob-explanation', text: () => t('screens.onboard.explanation') },
    // The card carries the only logo: no home brand, version or tagline behind it, and the card is centred (#2166).
    { state: 'start', selector: '#ob-lang', also: '#ob-start .ob-brand .logo[role="img"]', absent: '#m-brand:not([hidden])' },
    { state: 'login', selector: '#ob-loginview #ob-email', act: () => showOnboardingView('login'), also: '#ob-login-send, #ob-login-heading, .ob-language #ob-lang' },
    // Imprint and privacy before any profile exists (#1378): the last line under each view's buttons, so every step shows them at one place (#2317).
    { state: 'start', selector: '#ob-start .actions > #ob-legal a[target="_blank"]', role: 'link', act: () => showOnboardingView('start') },
    { state: 'login', selector: '#ob-loginview > .actions > #ob-login-legal a[target="_blank"]', role: 'link', act: () => showOnboardingView('login') },
    { state: 'mail-sent', selector: '#ob-mail #ob-mail-text', text: 'a@b.test', act: sendOnboardingMail, also: '#ob-code, #ob-mail-heading, .ob-language #ob-lang' },
    // After a sent mail the resend waits out its cooldown, counted in seconds; the address can be changed (#2312).
    { state: 'mail-sent', selector: '#ob-loginview > .actions > #ob-resend:disabled', text: () => t('screens.onboard.resendIn', { seconds: 60 }) },
    { state: 'mail-sent', selector: '#ob-loginview > .actions > #ob-mail-change:not(:disabled)', text: () => t('screens.onboard.changeEmail') },
    { state: 'code-wrong', selector: '#ob-mail:not([hidden]) #ob-code:not(:disabled)', act: async () => { await enterOnboardingCode('111111'); }, also: '#ob-login-status' },
    { state: 'code-expired', selector: '#ob-login-form:not([hidden]) #ob-login-send', act: async () => { await enterOnboardingCode('222222'); }, also: '#ob-login-status' },
    { state: 'default', selector: '#m-onboard #ob-go.primary', act: () => showOnboardingView('profile'), also: '#ob-profile-heading, .ob-language #ob-lang' },
    { state: 'default', selector: '#ob-profile > .actions > #ob-profile-legal a[target="_blank"]', role: 'link' },
    // The new wobble stands beside the form (above it on phones), takes a picked colour at once and hops for a colour and a rolled name (#2811).
    { state: 'default', selector: '#ob-profile .ob-stage #ob-wobble', act: () => showOnboardingView('profile') },
    { state: 'color-picked', selector: '#ob-color .chip.on:nth-child(2)', act: () => { showOnboardingView('profile'); (document.querySelector('#ob-color .chip:nth-child(2)') as HTMLButtonElement).click(); }, also: '#ob-wobble.hop' },
    { state: 'name-rolled', selector: '#ob-name', act: () => { showOnboardingView('profile'); (document.getElementById('ob-rnd') as HTMLButtonElement).click(); }, also: '#ob-wobble.hop' },
    { state: 'editing-draft', selector: '#ob-name', value: 'Ada', act: () => { showOnboardingView('profile'); const input = document.getElementById('ob-name') as HTMLInputElement; input.value = 'Ada'; input.dispatchEvent(new Event('input', { bubbles: true })); } },
    { state: 'tilt-pending', selector: '#ob-dev button:last-child[aria-pressed="false"]', act: () => { showOnboardingView('profile'); (document.querySelector('#ob-dev button:last-child') as HTMLButtonElement).click(); } },
    { state: 'tilt-denied', selector: '#ob-dev button:last-child[aria-pressed="false"]', act: () => { showOnboardingView('profile'); const api = setupApi(); mutableQuery(api).tiltDenied = true; api.render(); } },
    // Change address: back to the e-mail field with the typed address kept (#2312).
    { state: 'email-change', selector: '#ob-login-form:not([hidden]) #ob-email', value: 'a@b.test', act: async () => {
      await sendOnboardingMail();
      (document.getElementById('ob-mail-change') as HTMLButtonElement).click();
    }, also: '#ob-login-send' },
    // The cooldown is over: the frame clock moves 61 s on for one render (the fixture does not wait a minute), which ends the
    // wait; the clock is restored after it, as the news clock is, and the resend stays enabled.
    { state: 'resend-ready', selector: '#ob-loginview > .actions > #ob-resend:not(:disabled)', text: () => t('account.resend'), act: async () => {
      await sendOnboardingMail();
      endOnboardingWait();
    }, also: '#ob-mail-text' },
    // A refused resend: the server names a 30 s wait; the resend counts it down disabled and the status line says how long (#2312).
    { state: 'resend-refused', selector: '#ob-loginview > .actions > #ob-resend:disabled', text: () => t('screens.onboard.resendIn', { seconds: 30 }), act: async () => {
      await sendOnboardingMail();
      endOnboardingWait();
      const account = setupApi().ctx.cloud!.account;
      account.actions.requestLink = async () => { Object.assign(account.view, { status: 'rate-limited', retryAfterMs: 30_000 }); };
      (document.getElementById('ob-resend') as HTMLButtonElement).click();
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    } },
    { state: 'resend-refused', selector: '#ob-login-status', text: () => t('screens.onboard.waitSeconds', { seconds: 30 }) },
    ...(['error', 'unavailable'] as const).map(status => ({
      state: `request-${status}`, selector: '#ob-login-status', text: () => `${t(`account.status.${status}`)} ${t(`account.status.${status}.hint`)}`,
      also: '#ob-login-form:not([hidden]) #ob-login-send:not(:disabled)',
      act: async () => {
        endOnboardingWait();
        const account = setupApi().ctx.cloud!.account;
        account.actions.requestLink = async () => { Object.assign(account.view, { status }); };
        await sendOnboardingMail();
      },
    })),
    // The shared address rule refuses an address the browser's own check lets through (#2780).
    { state: 'email-invalid', selector: '#ob-login-status', text: () => `${t('account.status.email')} ${t('account.status.email.hint')}`, also: '#ob-login-form:not([hidden]) #ob-login-send:not(:disabled)', act: () => {
      endOnboardingWait();
      showOnboardingView('login');
      (document.getElementById('ob-email') as HTMLInputElement).value = 'player@localhost';
      (document.getElementById('ob-login-form') as HTMLFormElement).requestSubmit();
    } },
    // Last, as its request stays open: the send button reads "Sending…" and is disabled while the request runs (#2312).
    { state: 'mail-sending', selector: '#ob-login-send:disabled', text: () => t('account.sending'), act: () => {
      endOnboardingWait();   // the address of the states before still waits; this one sends
      showOnboardingView('login');
      setupApi().ctx.cloud!.account.actions.requestLink = () => new Promise<void>(() => {});
      (document.getElementById('ob-email') as HTMLInputElement).value = 'a@b.test';
      (document.getElementById('ob-login-form') as HTMLFormElement).requestSubmit();
    } },
  ],
  async mount(fixture) {
    const [{ mountOnboarding }, { createMenuBrand }, model] = await Promise.all([
      import('../../../src/ui/screens/onboarding'),
      import('../../../src/ui/components/menu-brand'), screenModel(fixture, { tilt: true, account: 'signed-out' }),
    ]);
    const home = mountHomeMenu(model.ctx, menuRoot());
    home.render();
    // Permission stays pending until the denied step; the draft selection must not change meanwhile.
    model.ctx.actions.requestTilt = () => { fixture.emit({ name: 'onboarding.requestTilt' }); return new Promise<boolean>(() => {}); };
    // The fixture port reports the mail as sent, the status the service sets after a 202.
    const account = model.ctx.cloud!.account, requested = account.actions.requestLink;
    account.actions.requestLink = async email => { await requested(email); (account.view as { status: string }).status = 'sent'; };
    const submitted = account.actions.submitCode;
    account.actions.submitCode = async code => { await submitted(code); (account.view as { status: string }).status = code === '222222' ? 'code-expired' : 'wrong-code'; };
    const onboarding = mountOnboarding(cardRoot(), model.ctx);
    model.ctx.router.register(onboarding.def, onboarding.el);
    const brand = createMenuBrand(document.getElementById('m-brand')!, menuRoot());
    model.ctx.router.onShow = id => brand.show(id);
    model.rerender(() => onboarding.render());
    model.ctx.router.show('m-onboard');
    onboarding.render();
    window.__wbSetup = { ctx: model.ctx, render: () => onboarding.render() };
  },
};

// ---------------------------------------------------------------- Credits
const creditsCase: LibraryCase = {
  ...decl('credits'), title: 'Credits · native anchors', group: 'Screens', description: `The real Credits screen with its shared title, external anchors and branded background (navigation is denied by the frame). ${FIXTURE_NOTE}`,
  sources: [src('credits.ts', 'mountCredits', '#m-credits'), { file: 'src/ui/components/link-icon.ts', symbol: 'linkIcon' }, src('main-menu.ts', 'mountMainMenu', '#m-brand'),
    { file: 'src/ui/components/menu-brand.ts', symbol: 'createMenuBrand' }], owners: ['m-credits'], obligations: ['This case opens Credits from home; pause and direct-entry brand behavior is covered by the menu-brand unit tests.'],
  capabilities: 'Real credits and main-menu factories with the production brand controller.',
  expectations: [
    { state: 'default', selector: '#m-credits a[href]', role: 'link' },
    { state: 'default', selector: '#m-credits a.link-icon[href="https://dos.zone/arcade-volleyball-1987/"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits a.link-icon[href="https://blobbyvolley.de/"]', role: 'link', attribute: ['rel', 'noopener noreferrer'] },
    // Development and music credits (#2315, #2405): bold names, each followed by the Homage link icon.
    { state: 'default', selector: '#m-credits #m-credits-dev', text: () => t('screens.credits.dev').replace('{volker}', 'Volker').replace('{rota}', 'rota') },
    { state: 'default', selector: '#m-credits #m-credits-music', text: () => t('screens.credits.music').replace('{author}', 'Marco Conti').replace('{source}', 'Pixabay') },
    { state: 'default', selector: '#m-credits #m-credits-sounds', text: () => t('screens.credits.sounds').replace('{work}', 'Football Austria vs. Sweden').replace('{author}', 'Work With Sounds / Torsten Nilsson').replace('{licence}', 'CC BY 4.0') },
    { state: 'default', selector: '#m-credits #m-credits-sounds b + a.link-icon[href="https://creativecommons.org/licenses/by/4.0/"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits #m-credits-dev b + a.link-icon[href="https://volkerotto.net"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits #m-credits-dev b + a.link-icon[href="https://github.com/l4ci/rota"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits #m-credits-music b + a.link-icon[href="https://pixabay.com/users/velariomusic-54515099/"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits #m-credits-music b + a.link-icon[href="https://pixabay.com/music/"]', role: 'link', attribute: ['target', '_blank'] },
    { state: 'default', selector: '#m-credits-back', text: () => t('screens.common.close') },
    { state: 'default', selector: '#m-brand:not([hidden])[inert] .logo', attribute: ['aria-label', 'Wobble Beach'] },
    { state: 'default', selector: '#m-brand .logo[role="img"]' },
  ],
  async mount(fixture) {
    const [{ mountCredits }, { createMenuBrand }, model] = await Promise.all([
      import('../../../src/ui/screens/credits'),
      import('../../../src/ui/components/menu-brand'), screenModel(fixture, {}),
    ]);
    const home = mountHomeMenu(model.ctx, menuRoot());
    const credits = mountCredits(cardRoot(), model.ctx);
    model.ctx.router.register(credits.def, credits.el);
    const brand = createMenuBrand(document.getElementById('m-brand')!, menuRoot());
    model.ctx.router.onShow = id => brand.show(id);
    model.ctx.router.show('m-step1');
    home.render();
    credits.open();
  },
};

// ---------------------------------------------------------------- 404
const notFoundCase: LibraryCase = {
  ...decl('not-found'), title: '404 · page not found', group: 'Screens', description: `The real in-game 404 screen: the logo ball as the 0 and the way back home. ${FIXTURE_NOTE}`,
  sources: [src('not-found.ts', 'mountNotFound', '#m-notfound')], owners: ['m-notfound'], obligations: [],
  capabilities: 'Real not-found factory.', expectations: [{ state: 'default', selector: '#m-notfound-back', text: () => t('screens.notFound.back') }],
  async mount(fixture) {
    const [{ mountNotFound }, model] = await Promise.all([import('../../../src/ui/screens/not-found'), screenModel(fixture, {})]);
    const notFound = mountNotFound(cardRoot(), model.ctx);
    model.ctx.router.register(notFound.def, notFound.el);
    model.ctx.router.show('m-notfound');
    notFound.render();
  },
};

// ---------------------------------------------------------------- News
/** One News overlay on a chosen post. The board has one height for every post, so the cases differ only in the post and in which footer button is disabled. */
function newsPostCase(id: string, title: string, description: string, post: () => NewsEntry, expectations: StateExpectation[], obligations: string[] = []): LibraryCase {
  const { states } = decl(id);
  return {
    ...decl(id), title, group: 'Screens', description: `${description} ${FIXTURE_NOTE}`,
    sources: [src('news.ts', 'mountNews', '#m-news')], owners: ['m-news'], obligations,
    capabilities: 'Real news factory.',
    expectations: [
      { state: states[0], selector: '#m-news-back.pclose', role: 'button' },
      { state: states[0], selector: '#cardwrap > .ptitle #m-title', text: () => t('menu.news.title') },
      { state: states[0], selector: '.news-nav #m-news-prev', role: 'button' },
      { state: states[0], selector: '.news-nav #m-news-next', role: 'button' },
      ...expectations,
    ],
    async mount(fixture) {
      const [{ mountNews }, model] = await Promise.all([import('../../../src/ui/screens/news'), screenModel(fixture, {})]);
      const entry = post();
      if (!NEWS.includes(entry)) (NEWS as NewsEntry[]).push(entry);   // a synthetic post of this frame only; each case runs in its own page
      model.ctx.session.newsRead.push(...NEWS.map(e => e.id));   // already read: opening would otherwise re-render the home badge through a port this frame does not mount
      const news = mountNews(cardRoot(), model.ctx, catalogNewsTexts(SYNTHETIC_TEXTS));
      model.ctx.router.register(news.def, news.el);
      news.open(entry.id);
    },
  };
}
const SYNTHETIC_DATE = '2026-01-01';   // older than every real post, so it never changes which post is newest
/** Texts of the synthetic posts, keyed `<id>.<lang>` as the screen asks for them. */
const SYNTHETIC_TEXTS = new Map<string, NewsText>();
const synthetic = (id: string, body: string): NewsEntry => {
  const text = { headline: `Synthetic post ${id}`, extract: 'Synthetic.', body };
  for (const lang of ['de', 'en']) SYNTHETIC_TEXTS.set(`${id}.${lang}`, text);
  return { id, date: SYNTHETIC_DATE, langs: ['de', 'en'] };
};

const newsCase = newsPostCase('news', 'News · oldest post', 'The real News overlay on the oldest post: Older is disabled, Newer is enabled, there is no Close button in the footer.',
  () => OLDEST_NEWS, [
    { state: 'default', selector: '#m-news-article a[href]', role: 'link' },
    { state: 'oldest-post', selector: '#m-news-headline', text: () => shownNewsText(OLDEST_NEWS, getLang()).headline },
    { state: 'oldest-post', selector: `#m-news-date[datetime="${OLDEST_NEWS.date}"]` },
    { state: 'prev-disabled', selector: '#m-news-prev:disabled .news-label', text: () => t('menu.news.prev') },
  ], ['Stepping is covered by the data helper tests and by tests/visual/news.spec.ts, not shown here.']);
const newsNewestCase = newsPostCase('news-newest', 'News · newest post', 'The real News overlay on the newest post: Newer is disabled, Older is enabled.',
  () => NEWEST_NEWS, [
    { state: 'newest-post', selector: '#m-news-headline', text: () => shownNewsText(NEWEST_NEWS, getLang()).headline },
    { state: 'next-disabled', selector: '#m-news-next:disabled .news-label', text: () => t('menu.news.next') },
    { state: 'next-disabled', selector: '#m-news-prev:not(:disabled) .news-label', text: () => t('menu.news.prev') },
  ]);
// A middle post: both steps enabled, at desktop and phone width through the viewport control.
const newsStepsCase = newsPostCase('news-steps', 'News · both steps', 'The real News overlay on a middle post: Older and Newer are both enabled.',
  () => MIDDLE_NEWS, [
    { state: 'default', selector: '#m-news-prev:not(:disabled)', role: 'button' },
    { state: 'default', selector: '#m-news-next:not(:disabled)', role: 'button' },
  ]);
const newsLongCase = newsPostCase('news-long', 'News · long post', 'A post longer than the board: the board keeps its height, the post scrolls inside it and the fade shows where it continues.',
  () => synthetic('library-long', Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of a long post.`).join('\n\n')), [
    { state: 'long-post', selector: '.cardwrap > .cv[data-fade~="b"]' },
  ]);
const newsShortCase = newsPostCase('news-short', 'News · short post', 'A one-line post: the board still has the same height as for a long post.',
  () => synthetic('library-short', 'One line.'), [
    { state: 'short-post', selector: '#m-news-body', text: 'One line.' },
  ]);

// ---------------------------------------------------------------- Panel frame (#1112)
// The shared card panel with a short body, a long body and no title. Each case mounts a real production screen; only the expectations differ.
const panelNote = 'The panel is the shared card frame: sand board, ribbon title on the top edge, close X at the corner, body scrolling inside. Pick the short landscape viewport (844×400) to see the long body scroll.';
const panelShortCase: LibraryCase = {
  ...notFoundCase, ...decl('panel-short'), title: 'Panel · short body', description: `The 404 card: a short body makes the panel as high as its content. ${panelNote}`,
   obligations: [],
  expectations: [{ state: 'short-body', selector: '#cardwrap > .ptitle #m-title', text: '404' }, { state: 'short-body', selector: '.cv:not([hidden]) > .pclose', role: 'button' }],
};
const panelLongCase: LibraryCase = {
  ...creditsCase, ...decl('panel-long'), title: 'Panel · long body', description: `The Credits card: its body scrolls inside the panel while ribbon and X stay put at short viewports. ${panelNote}`,
   obligations: [],
  expectations: [{ state: 'long-body', selector: '#cardwrap > .ptitle #m-title', text: () => t('screens.title.credits') }, { state: 'long-body', selector: '.cv:not([hidden]) > .pclose', role: 'button' }],
};
const panelNoTitleCase: LibraryCase = {
  ...newsCase, ...decl('panel-no-title'), title: 'Panel · no title', description: `A card with an empty title (the News card, title cleared) shows no ribbon. ${panelNote}`,
  async mount(fixture) { await newsCase.mount(fixture); document.getElementById('m-title')!.textContent = ''; },
   obligations: [],
  expectations: [{ state: 'no-title', selector: '#m-title:empty' }, { state: 'no-title', selector: '.cv:not([hidden]) > .pclose', role: 'button' }],
};

// ---------------------------------------------------------------- Panel transition (#1116)
// Open in 200 ms (14 px lift, 4% scale); close in 150 ms (6 px drop, 2% scale, ease-out); fade only with reduced motion. It runs on the production panel and router hook.
// States run in this order in one frame: `open` is the settled panel, `opening` closes and reopens it and reads the live animation,
// `closing` clicks the X and reads the closing panel, `dim-in` and `dim-out` reopen and close again and read the dim animation, `reduced-motion` only labels the browser mode like foundation-motion; the behaviour is proved by the emulated-media test in tests/ui-library/panel-transition.spec.ts.
const closeX = '.cv:not([hidden]) > .pclose';
const panelTransitionCase: LibraryCase = {
  ...notFoundCase, ...decl('panel-transition'), title: 'Panel · open and close transition',
  description: `The panel fades in with a 14 px lift and 4% scale in 200 ms (--motion-panel). The frame loads with the panel settled. The corner X closes the real panel with a quieter 6 px drop and 2% scale in 150 ms, using ease-out and "Open again" replays the opening; the screen behind takes input at once. With prefers-reduced-motion: reduce the panel only cross-fades (switch it in the browser's rendering settings; the frame records the active mode). ${FIXTURE_NOTE}`,
   obligations: ['The opening, closing and reduced-motion states are reached by acts in one frame (close, reopen, close); read them in the catalog list rather than as separate frames.'],
  expectations: [
    { state: 'open', selector: '#cardwrap > .ptitle #m-title', text: '404' },
    { state: 'open', selector: closeX, role: 'button' },
    { state: 'opening', selector: '#cardwrap[data-panel-motion="opening"]', act: async () => { click(closeX); await wait(300); delete document.getElementById('cardwrap')!.dataset.panelMotion; click('#lib-panel-reopen'); await until('#cardwrap[data-panel-motion="opening"]'); } },
    { state: 'closing', selector: '#cardwrap.is-closing[aria-hidden="true"]', absent: '.cv:not([hidden])', act: async () => { await wait(300); click(closeX); } },
    // The dim behind the panel fades with it (decision on #1116): the marker names the dim animation the browser started.
    { state: 'dim-in', selector: 'html[data-panel-dim="dim-in"]', act: async () => { await wait(300); delete document.documentElement.dataset.panelDim; click('#lib-panel-reopen'); await until('html[data-panel-dim="dim-in"]'); } },
    { state: 'dim-out', selector: 'html[data-panel-dim="dim-out"]', act: async () => { await wait(300); delete document.documentElement.dataset.panelDim; click(closeX); await until('html[data-panel-dim="dim-out"]'); } },
    { state: 'reduced-motion', selector: 'html[data-motion]', attribute: ['data-motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'animated'], act: async () => { await wait(300); } },
  ],
  async mount(fixture) {
    const [{ mountNotFound }, { withPanelClose }, model] = await Promise.all([import('../../../src/ui/screens/not-found'), import('../../../src/ui/panel-close'), screenModel(fixture, {})]);
    const notFound = mountNotFound(cardRoot(), model.ctx);
    model.ctx.router.register(notFound.def, notFound.el);
    // The card's way back goes home; an empty stand-in screen takes the place of the home screen here.
    const home = document.createElement('div');
    home.id = 'm-step1'; home.hidden = true;
    document.body.appendChild(home);
    model.ctx.router.register({ id: 'm-step1', group: 'menu' }, home);
    model.ctx.router.transition = withPanelClose;
    model.ctx.router.show('m-notfound');
    notFound.render();
    document.documentElement.dataset.motion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'animated';
    // The marker states what the browser started: the panel's own fade or lift, not a child animation.
    document.addEventListener('animationstart', e => { if (/^dim-(in|out)(-op)?$/.test(e.animationName)) document.documentElement.dataset.panelDim = e.animationName.replace('-op', ''); });
    document.addEventListener('animationstart', e => { if (e.target instanceof HTMLElement && e.target.id === 'cardwrap' && /^panel-(fade|lift)$/.test(e.animationName)) e.target.dataset.panelMotion = 'opening'; });
    const again = document.createElement('button');
    again.id = 'lib-panel-reopen'; again.type = 'button'; again.textContent = 'Open again';
    again.style.cssText = 'position:fixed;left:8px;top:8px;z-index:40';
    again.addEventListener('click', () => { model.ctx.router.show('m-notfound'); notFound.render(); });
    document.body.appendChild(again);
  },
};

// #1113: a scrolling body fades where content continues. The panel is capped so the long body overflows at every viewport.
const scrollCv = (where: 'top' | 'mid' | 'end') => async () => {
  const cv = document.querySelector<HTMLElement>('.cardwrap > .cv:not([hidden])')!;
  cv.scrollTop = where === 'top' ? 0 : where === 'end' ? cv.scrollHeight : (cv.scrollHeight - cv.clientHeight) / 2;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));   // the scroll event is async
};
const panelFadeCase: LibraryCase = {
  ...creditsCase, ...decl('panel-fade'), title: 'Panel · scroll fade', description: `The Credits body in a panel capped at 320px: at the top it fades only at the bottom, in the middle at both edges, at the end only at the top (22px fade, 0.15s). A body that fits shows no fade (panel-short). ${panelNote}`,
   obligations: [],
  expectations: [
    { state: 'fade-top', selector: '.cardwrap > .cv[data-fade="b"]' },
    { state: 'fade-mid', selector: '.cardwrap > .cv[data-fade="t b"]', act: scrollCv('mid') },
    { state: 'fade-end', selector: '.cardwrap > .cv[data-fade="t"]', act: scrollCv('end') },
  ],
  async mount(fixture) {
    await creditsCase.mount(fixture);
    document.getElementById('cardwrap')!.style.maxHeight = '320px';
  },
};

const panelOutsideTapCase: LibraryCase = {
  ...creditsCase, ...decl('panel-outside-tap'), title: 'Panel · outside tap', description: `A tap on the dim overlay outside the board closes the panel like its X; a drag that starts inside the board does not (#1142). The production binding sends the same Back click as the X. ${panelNote}`,
   obligations: [],
  expectations: [
    { state: 'open', selector: '#m-credits:not([hidden])' },
    { state: 'drag-from-board', selector: '#m-credits:not([hidden])', act: () => tapOverlay('#cardwrap') },
    { state: 'outside-tap', selector: '#m-step1:not([hidden])', absent: '#m-credits:not([hidden])', act: () => tapOverlay('#menu') },
  ],
  async mount(fixture) {
    await creditsCase.mount(fixture);
    const { bindOutsideTap } = await import('../../../src/ui/menu-nav');
    bindOutsideTap(menuRoot(), { router: { visible: () => (document.querySelector('.cv:not([hidden])')?.id ?? null) as ScreenId | null }, tourDone: () => false, tourOpen: () => false });
  },
};
/** Presses on `from`, then clicks the overlay: the click a drag from the board to the outside produces. */
function tapOverlay(from: string): void {
  document.querySelector(from)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  menuRoot().click();
}

export const screens: LibraryCase[] = [...homeCases, ...modeCases, ...setupCases, ...tournamentCases, onboardingCase, creditsCase, notFoundCase, newsCase, newsNewestCase, newsStepsCase, newsLongCase, newsShortCase, panelShortCase, panelLongCase, panelNoTitleCase, panelFadeCase, panelOutsideTapCase, panelTransitionCase];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = screens;

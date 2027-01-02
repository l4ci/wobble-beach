/** Screen registry: one row per view; all lookup tables (route, Esc, mark, zoom, ...) derive from it. */
export type DynamicScreenRoute = 'mode' | 'pause' | 'missing' | 'news' | 'player' | 'cup';
export type PrimaryResolver = 'mode-select' | 'onboarding' | 'career' | 'online-lobby';

export interface ScreenMeta {
  readonly group: 'menu' | 'overlay';
  /** Element id, a reference to backButton, a UI resolver, or null when the screen manages its own focus. */
  readonly primary: string | { readonly back: true } | { readonly resolve: PrimaryResolver } | null;
  /** The inner view chooses its Back; the UI layer supplies the named resolver. */
  readonly backResolver?: 'onboarding';
  /** Static hash route (`''` = start). Without it, `route()` computes the address (mode, tab, match) or the view has no address. */
  readonly path?: string;
  /** App-owned route strategy when the address depends on current screen state. */
  readonly route?: DynamicScreenRoute;
  /** Button that Esc clicks in this view. */
  readonly backButton?: string;
  /** The Back button uses its own return target, without a history entry: URL navigation does not intercept its click. */
  readonly directBack?: true;
  /** The screen this one stands on (#3084): it stays in view below. `ScreenRouter.visible()` names the one on top. */
  readonly over?: 'm-step1';
  /** Card over the start screen: the logo stays visible behind the scrim (#454). */
  readonly brand?: true;
  /** Selects the home camera in menus; the wardrobe keeps its own target. */
  readonly zoom?: true;
  /** Only the beach shows behind the panel: no wobble, ball, net or court bounds (#2800). */
  readonly emptyBeach?: true;
  /** Settings gear visible, and an origin that Settings returns to. */
  readonly toolbar?: true;
  /** Menu ball: `home` lies at the main-menu spot, `wardrobe` rests beside the wardrobe and shows the preview. */
  readonly ball?: 'home' | 'wardrobe';
  /** Redraws on device changes (gamepad, pointer, tilt denied). */
  readonly deviceBound?: true;
  /** Shows the two-player lock of a phone, which the first key of a keyboard opens (#3349). */
  readonly keyboardBound?: true;
  /** Redraws on language and account change when visible. */
  readonly rerender?: true;
  /** The account session decides whether the address opens: a first load waits until the account is known (#2521). */
  readonly session?: true;
}

const SCREEN_META = {
  'm-step1': { group: 'menu', primary: 'm-playbig', path: '', zoom: true, toolbar: true, ball: 'home', deviceBound: true, keyboardBound: true },
  'm-sub': { group: 'menu', primary: { resolve: 'mode-select' }, path: '/play', backButton: 'm-sub-back', over: 'm-step1', zoom: true, toolbar: true, deviceBound: true, keyboardBound: true },
  'm-step2': { route: 'mode', group: 'menu', primary: 'm-play', backButton: 'm-back', zoom: true, emptyBeach: true, toolbar: true, deviceBound: true },
  'm-tour': { group: 'menu', primary: 't-start', path: '/play/tournament', backButton: 't-back', zoom: true, emptyBeach: true, toolbar: true, deviceBound: true },
  'm-online': { group: 'menu', primary: { resolve: 'online-lobby' }, path: '/play/online', backButton: 'ol-back', toolbar: true },
  'm-online-status': { group: 'menu', primary: { back: true }, path: '/play/online/status', backButton: 'os-back', toolbar: true },
  'm-settings': { group: 'menu', primary: { back: true }, path: '/settings', backButton: 'm-settings-back', brand: true, zoom: true, deviceBound: true, rerender: true },
  'm-admin': { group: 'menu', primary: { back: true }, path: '/admin', backButton: 'admin-back', rerender: true, session: true },
  'm-leaderboard': { group: 'menu', primary: { back: true }, path: '/leaderboard', backButton: 'lb-back', rerender: true },
  // Public player profile (#2325): `route()` writes `/p/<publicId>`; opened from a leaderboard name or a shared link.
  'm-player': { route: 'player', group: 'menu', primary: { back: true }, backButton: 'pl-back', rerender: true },
  // The friends list (#2326), opened by the home Friends tile; signed-in players only.
  'm-friends': { group: 'menu', primary: { back: true }, path: '/friends', backButton: 'fr-back', rerender: true, session: true },
  'm-onboard': { group: 'menu', primary: { resolve: 'onboarding' }, backResolver: 'onboarding', path: '/onboarding', zoom: true, emptyBeach: true, deviceBound: true, rerender: true },
  'm-inventory': { group: 'menu', primary: { back: true }, path: '/inventory', backButton: 'inv-back', zoom: true, ball: 'wardrobe', rerender: true },
  'm-credits': { group: 'menu', primary: { back: true }, path: '/credits', backButton: 'm-credits-back', brand: true, rerender: true },
  // Ratings, feedback and bug reports (#3096), opened from Settings.
  'm-feedback': { group: 'menu', primary: { back: true }, path: '/feedback', backButton: 'm-feedback-back', brand: true, rerender: true },
  // Opened from the play screen (#1725), like the leaderboard: no logo behind it.
  'm-career': { group: 'menu', primary: { resolve: 'career' }, path: '/career', backButton: 'career-back', zoom: true, emptyBeach: true, rerender: true },
  // Watch (#3081): the running matches of others, then the player's replays. `/replays` was its address before.
  'm-replays': { group: 'menu', primary: { back: true }, path: '/watch', backButton: 'm-replays-back', brand: true, zoom: true, rerender: true },
  'm-replay-viewer': { group: 'menu', primary: 'replay-toggle', path: '/replays/view', backButton: 'replay-close', rerender: true },
  // The running match of others on show (#2895); its court is the background.
  'm-watch-view': { group: 'menu', primary: { back: true }, path: '/watch/match', backButton: 'wv-back', emptyBeach: true, rerender: true },
  // Classic or Turbo before a ranked search (#2926), opened by the Ranked tile while the server has both modes.
  'm-ranked': { group: 'menu', primary: { resolve: 'mode-select' }, path: '/play/ranked', backButton: 'rk-back', zoom: true, emptyBeach: true, rerender: true },
  'm-playtest': { group: 'menu', primary: 'pt-bot', path: '/play/playtest', backButton: 'pt-back', zoom: true, emptyBeach: true, rerender: true },
  // Two against two on one device (#3000): only in a build with the debug hook until it is finished.
  'm-team': { group: 'menu', primary: 'tm-go', path: '/play/2v2', backButton: 'tm-back', zoom: true, emptyBeach: true, rerender: true },
  // The solo run with bonuses (#2976): by its address only until it is finished.
  'm-bonus-run': { group: 'menu', primary: 'br-go', path: '/play/bonus-run', backButton: 'br-back', zoom: true, emptyBeach: true, rerender: true },
  // Tournaments between devices (#2892): `route()` writes `/t`, or `/t/<token>` in a room; that address is the link friends get.
  'm-cup': { route: 'cup', group: 'menu', primary: { back: true }, backButton: 'cup-back', zoom: true, emptyBeach: true, rerender: true },
  // Zoom bar over the court (#1559): Escape and pad B cancel; it returns to Settings, no history step.
  'm-zoom': { group: 'menu', primary: 'zoom-slider', backButton: 'zoom-cancel', directBack: true, rerender: true },
  // My profile with the statistics (#3076), opened from the menu under the home profile button (#2888) or the pause list; Edit and the public profile step on from it.
  'm-touch': { group: 'menu', primary: 'te-done', backButton: 'te-cancel', directBack: true, rerender: true },
  'm-me': { group: 'menu', primary: 'me-edit', path: '/me', backButton: 'me-back', brand: true, zoom: true, rerender: true },
  // Name, country and delete of the active profile, a new profile, and the account (#2888): three windows, no tabs.
  'm-newprofile': { group: 'menu', primary: 'np-create', path: '/profile/new', backButton: 'np-back', brand: true, zoom: true, rerender: true },
  'm-account': { group: 'menu', primary: { back: true }, path: '/profile/account', backButton: 'ac-back', brand: true, zoom: true, rerender: true },
  'm-profile': { group: 'menu', primary: { back: true }, path: '/profile', backButton: 'pf-back', brand: true, zoom: true, rerender: true },
  'm-quests-screen': { group: 'menu', primary: { back: true }, path: '/quests', backButton: 'quest-close', brand: true, zoom: true, rerender: true },
  // The pause board's X resumes (#1204); Escape and pad B click it. Resuming is no history step.
  'm-pause': { route: 'pause', group: 'menu', primary: 'p-resume', backButton: 'p-close', directBack: true },
  'm-news': { route: 'news', group: 'menu', primary: { back: true }, backButton: 'm-news-back', brand: true, zoom: true, rerender: true },
  'm-notfound': { route: 'missing', group: 'menu', primary: { back: true }, backButton: 'm-notfound-back', directBack: true, rerender: true },
  'gameover': { group: 'overlay', primary: null },
  'online-end': { group: 'overlay', primary: null },
  'online-pause': { group: 'overlay', primary: null },
  'online-quick-bar': { group: 'overlay', primary: null },
  'tour': { backButton: 't-abort', directBack: true, group: 'overlay', primary: 't-go', path: '/tournament', deviceBound: true, rerender: true },
} as const satisfies Record<string, ScreenMeta>;

export type ScreenId = keyof typeof SCREEN_META;
type StaticScreenId = { [K in ScreenId]: (typeof SCREEN_META)[K] extends { path: string } ? K : never }[ScreenId];
/** The canonical static address; dynamic addresses stay in the route handlers. */
export const screenPath = (id: StaticScreenId): string => SCREEN_META[id].path;
/** Views with the gear: also the origins that Settings returns to. */
export type ToolbarScreenId = { [K in ScreenId]: (typeof SCREEN_META)[K] extends { toolbar: true } ? K : never }[ScreenId];
export const SCREEN_IDS = Object.keys(SCREEN_META) as readonly ScreenId[];

/** Lookup with the wide type: `SCREEN_META[id]` knows only each entry's own fields. */
export const screenMeta = (id: ScreenId): ScreenMeta => SCREEN_META[id];
export const isScreenId = (id: string | null | undefined): id is ScreenId => !!id && Object.hasOwn(SCREEN_META, id);
/** All views (in registration order) that carry a flag. */
export const screensWhere = (flag: 'brand' | 'zoom' | 'toolbar' | 'deviceBound' | 'keyboardBound' | 'rerender' | 'session'): ScreenId[] => SCREEN_IDS.filter(id => screenMeta(id)[flag]);
/** The address of the former invite tab (#1703), which messages and bookmarks still carry: it opens Friends. */
export const FORMER_INVITE_PATH = '/profile/invite';
/** The former address of the statistics, which are on My profile (#3076). */
export const FORMER_STATS_PATH = '/profile/stats';
/** The former address of the achievements, which are a tab of Goals (#3085). */
export const FORMER_ACHIEVEMENTS_PATH = '/profile/achievements';
/** Whether the session decides this static address (`session`): a first load holds it until the account is known. */
export const sessionGatedPath = (path: string): boolean => path === FORMER_INVITE_PATH || screensWhere('session').some(id => screenMeta(id).path === path);

/** CSS selector of the Back buttons whose click goes through history (`navigation.back`): all with `backButton`, except `directBack`. */
export const historyBackSelector = (): string => SCREEN_IDS.flatMap(id => { const m = screenMeta(id); return m.backButton && !m.directBack ? [`#${m.backButton}`] : []; }).join(', ');

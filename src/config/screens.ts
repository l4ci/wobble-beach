/** Screen registry: one row per view; all lookup tables (route, Esc, mark, zoom, ...) derive from it. */
export interface ScreenMeta {
  /** Static hash route (`''` = start). Without it, `route()` computes the address (mode, tab, match) or the view has no address. */
  readonly path?: string;
  /** Button that Esc clicks in this view. */
  readonly backButton?: string;
  /** The Back button uses its own return target, without a history entry: URL navigation does not intercept its click. */
  readonly directBack?: true;
  /** Card over the start screen: the logo stays visible behind the scrim (#454). */
  readonly brand?: true;
  /** Selects the home camera in menus; the wardrobe keeps its own target. */
  readonly zoom?: true;
  /** Settings gear visible, and an origin that Settings returns to. */
  readonly toolbar?: true;
  /** Menu ball: `home` lies at the main-menu spot, `wardrobe` rests beside the wardrobe and shows the preview. */
  readonly ball?: 'home' | 'wardrobe';
  /** Redraws on device changes (gamepad, pointer, tilt denied). */
  readonly deviceBound?: true;
  /** Redraws on language and account change when visible. */
  readonly rerender?: true;
}

const SCREEN_META = {
  'm-step1': { path: '', zoom: true, toolbar: true, ball: 'home' },
  'm-sub': { path: '/play', backButton: 'm-sub-back', toolbar: true },
  'm-step2': { backButton: 'm-back', toolbar: true, deviceBound: true },
  'm-tour': { path: '/play/tournament', backButton: 't-back', toolbar: true, deviceBound: true },
  'm-online': { path: '/play/online', backButton: 'ol-back', toolbar: true },
  'm-online-status': { path: '/play/online/status', backButton: 'os-back', toolbar: true },
  'm-settings': { path: '/settings', backButton: 'm-settings-back', brand: true, zoom: true, deviceBound: true, rerender: true },
  'm-admin': { path: '/admin', backButton: 'admin-back', rerender: true },
  'm-leaderboard': { path: '/leaderboard', backButton: 'lb-back', rerender: true },
  // Public player profile (#2325): `route()` writes `/p/<publicId>`; opened from a leaderboard name or a shared link.
  'm-player': { backButton: 'pl-back', rerender: true },
  'm-onboard': { path: '/onboarding', deviceBound: true, rerender: true },
  'm-inventory': { path: '/inventory', backButton: 'inv-back', zoom: true, ball: 'wardrobe', rerender: true },
  'm-credits': { path: '/credits', backButton: 'm-credits-back', brand: true, rerender: true },
  // Opened from the play screen (#1725), like the leaderboard: no logo behind it.
  'm-career': { path: '/career', backButton: 'career-back', rerender: true },
  'm-replays': { path: '/replays', backButton: 'm-replays-back', brand: true, zoom: true, rerender: true },
  'm-replay-viewer': { path: '/replays/view', backButton: 'replay-close', rerender: true },
  // Zoom bar over the court (#1559): Escape and pad B cancel; it returns to Settings, no history step.
  'm-zoom': { backButton: 'zoom-cancel', directBack: true, rerender: true },
  // The own profile card (#2325 T4), opened by the home profile pill; Edit and All my statistics step on from it.
  'm-me': { path: '/me', backButton: 'me-back', brand: true, zoom: true, rerender: true },
  'm-profile': { backButton: 'pf-back', brand: true, zoom: true, rerender: true },
  'm-quests-screen': { path: '/quests', backButton: 'quest-close', brand: true, zoom: true, rerender: true },
  'm-stats': { backButton: 'st-back', brand: true, zoom: true, rerender: true },
  // The pause board's X resumes (#1204); Escape and pad B click it. Resuming is no history step.
  'm-pause': { backButton: 'p-close', directBack: true },
  'm-news': { backButton: 'm-news-back', brand: true, zoom: true, rerender: true },
  'm-notfound': { backButton: 'm-notfound-back', directBack: true, rerender: true },
  'gameover': {},
  'online-end': {},
  'online-pause': {},
  'online-quick-bar': {},
  'tour': { path: '/tournament', deviceBound: true, rerender: true },
} as const satisfies Record<string, ScreenMeta>;

export type ScreenId = keyof typeof SCREEN_META;
/** Views with the gear: also the origins that Settings returns to. */
export type ToolbarScreenId = { [K in ScreenId]: (typeof SCREEN_META)[K] extends { toolbar: true } ? K : never }[ScreenId];
export const SCREEN_IDS = Object.keys(SCREEN_META) as readonly ScreenId[];

/** Lookup with the wide type: `SCREEN_META[id]` knows only each entry's own fields. */
export const screenMeta = (id: ScreenId): ScreenMeta => SCREEN_META[id];
export const isScreenId = (id: string | null | undefined): id is ScreenId => !!id && Object.hasOwn(SCREEN_META, id);
/** All views (in registration order) that carry a flag. */
export const screensWhere = (flag: 'brand' | 'zoom' | 'toolbar' | 'deviceBound' | 'rerender'): ScreenId[] => SCREEN_IDS.filter(id => screenMeta(id)[flag]);

/** CSS selector of the Back buttons whose click goes through history (`navigation.back`): all with `backButton`, except `directBack`. */
export const historyBackSelector = (): string => SCREEN_IDS.flatMap(id => { const m = screenMeta(id); return m.backButton && !m.directBack ? [`#${m.backButton}`] : []; }).join(', ');

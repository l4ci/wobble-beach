import { FORMER_STATS_PATH, screenPath, type ScreenId } from '../../config/screens';

/** My profile, by its address or by the former one of the statistics (#3076). */
export const ownProfilePath = (path: string): boolean => path === screenPath('m-me') || path === FORMER_STATS_PATH;
/** The editors of the Settings transaction over a paused match: Settings, the profile editor and the Account window (`/account` is its alias). */
export const editorPath = (path: string): boolean => path === screenPath('m-settings') || path === screenPath('m-profile') || path === screenPath('m-account') || path === '/account';

export interface ScreenLeaveDeps {
  /** `close` is the viewer's own close step (player, loading state), without its return to the library. */
  replay: { open(): boolean; close(): void };
  /** The watched match of others (#2895): `close` ends its connection too. */
  watch: { open(): boolean; close(): void };
  quests: { hidden(): boolean; leave(): void };
  stats: { leave(): void };
  ownProfile: { leave(): void };
  profile: { leave(): void };
  inventory: { close(): void };
  settings: { target(): unknown; close(): void };
}

/**
 * One row per screen with leave work. Every way a screen can change answers each row: a new entry path
 * (a screen fetched on first open, #2088) adds a required predicate, so no row can miss it.
 */
interface LeaveRow {
  screen: ScreenId;
  /** Route intake: `previous` is the visible screen before the URL is applied, `path` the target address. */
  route(previous: ScreenId | null, path: string): boolean;
  /** A direct `router.show(next)`, called after the visibility switched. */
  show(next: ScreenId): boolean;
  /** Tears the screen down; `true` when its own transaction already returned to where it came from. */
  leave(): boolean | void;
}

export interface ScreenLeave {
  /** Leaves every screen the URL change departs from; `true` when a left screen's transaction already returned (Settings). */
  route(previous: ScreenId | null, path: string): boolean;
  /** Leaves every screen a direct show departs from. */
  show(next: ScreenId): void;
}

export function createScreenLeave(d: ScreenLeaveDeps): ScreenLeave {
  // Route order is the order route intake has always run them: Settings last, because closing it may return a transaction.
  const rows: LeaveRow[] = [
    {
      // A player name in the viewer opens that public profile over the paused replay (#2373): it stays until the way leads elsewhere.
      screen: 'm-replay-viewer',
      route: (previous, path) => (previous === 'm-replay-viewer' || (previous === 'm-player' && d.replay.open())) && path !== screenPath('m-replay-viewer') && !path.startsWith('/p/'),
      show: next => next !== 'm-replay-viewer' && next !== 'm-player' && d.replay.open(),
      leave: () => d.replay.close(),
    },
    {
      screen: 'm-watch-view',
      route: (previous, path) => previous === 'm-watch-view' && path !== screenPath('m-watch-view'),
      show: next => next !== 'm-watch-view' && d.watch.open(),
      leave: () => d.watch.close(),
    },
    {
      screen: 'm-quests-screen',
      route: previous => previous === 'm-quests-screen',
      // A show into another group leaves the card visible: it stays open.
      show: next => next !== 'm-quests-screen' && d.quests.hidden(),
      leave: () => d.quests.leave(),
    },
    {
      screen: 'm-stats',
      route: (previous, path) => previous === 'm-stats' && path !== screenPath('m-stats'),
      show: () => false,
      leave: () => d.stats.leave(),
    },
    {
      screen: 'm-me',
      route: (previous, path) => previous === 'm-me' && !ownProfilePath(path),
      show: () => false,
      leave: () => d.ownProfile.leave(),
    },
    {
      screen: 'm-profile',
      route: (previous, path) => previous === 'm-profile' && path !== screenPath('m-profile'),
      show: () => false,
      leave: () => d.profile.leave(),
    },
    {
      screen: 'm-inventory',
      route: (previous, path) => previous === 'm-inventory' && path !== screenPath('m-inventory') && path !== '/shop',
      show: () => false,
      leave: () => d.inventory.close(),
    },
    {
      // Settings (or the profile editor or the Account window over it) closes its transaction; pause, result and tournament return through it.
      screen: 'm-settings',
      route: (previous, path) => (previous === 'm-settings' || previous === 'm-profile' || previous === 'm-account') && !editorPath(path) && !!d.settings.target(),
      show: () => false,
      leave: () => { d.settings.close(); return true; },
    },
  ];
  return {
    route(previous, path) {
      let returned = false;
      for (const row of rows) if (row.route(previous, path) && row.leave() === true) returned = true;
      return returned;
    },
    show(next) {
      for (const row of rows) if (row.show(next)) row.leave();
    },
  };
}

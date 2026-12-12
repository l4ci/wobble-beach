import type { ScreenDef } from '../router';

/**
 * Router entries of the screens fetched when first opened (#1878): the wiring registers them at boot, in precedence
 * order, without loading their modules. Each screen module re-exports its own.
 */
export const INVENTORY_DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };
export const ADMIN_DEF: ScreenDef = { id: 'm-admin', group: 'menu', primary: 'admin-back' };
export const LEADERBOARD_DEF: ScreenDef = { id: 'm-leaderboard', group: 'menu', primary: 'lb-back' };
export const STATS_DEF: ScreenDef = { id: 'm-stats', group: 'menu', primary: 'st-back' };
export const REPLAYS_DEF: ScreenDef = { id: 'm-replays', group: 'menu', primary: 'm-replays-back' };
export const REPLAY_VIEWER_DEF: ScreenDef = { id: 'm-replay-viewer', group: 'menu', primary: 'replay-toggle' };
export const CREDITS_DEF: ScreenDef = { id: 'm-credits', group: 'menu', primary: 'm-credits-back' };
export const QUESTS_DEF: ScreenDef = { id: 'm-quests-screen', group: 'menu', primary: 'quest-close' };
export const CAREER_DEF: ScreenDef = { id: 'm-career', group: 'menu', primary: root => root.querySelector<HTMLElement>('[data-state="next"] button[data-career]') ?? root.querySelector<HTMLElement>('#career-back') };
export const PLAYER_DEF: ScreenDef = { id: 'm-player', group: 'menu', primary: 'pl-back' };
export const NEWS_DEF: ScreenDef = { id: 'm-news', group: 'menu', primary: 'm-news-back' };
export const OWN_PROFILE_DEF: ScreenDef = { id: 'm-me', group: 'menu', primary: 'me-edit' };

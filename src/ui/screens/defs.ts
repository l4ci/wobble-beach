import type { ScreenDef } from '../router';
import { screenMeta, type PrimaryResolver, type ScreenId } from '../../config/screens';

const primaryResolvers: Record<PrimaryResolver, (root: HTMLElement) => HTMLElement | null> = {
  // One-shot focus on return to Play or the ranked choice; consume it before falling back to the yellow mode of the open tab, then to its first enabled tile, and to Try again while the server cannot be reached.
  'mode-select': root => {
    const id = root.dataset.returnFocus;
    delete root.dataset.returnFocus;
    const tiles = [...root.querySelectorAll<HTMLButtonElement>('.modebtn')].filter(tile => !tile.hidden && !tile.disabled && !tile.parentElement?.hidden);
    const back = id ? root.querySelector<HTMLElement>(`#${id}`) : null;
    // The Local tab with its message (#3329) has no tile: its own tab takes the focus.
    const own = root.querySelector('#mg-local:not([hidden]) > #play-two-empty:not([hidden])') ? root.querySelector<HTMLElement>('#play-tab-two') : root.querySelector<HTMLElement>('#oc-retry');
    return (back && !back.hidden ? back : null) ?? tiles.find(tile => tile.classList.contains('on')) ?? tiles[0] ?? own;
  },
  // The main button of the open tab (#3257); on "Enter code" the field until the code is complete.
  'online-lobby': root => root.querySelector<HTMLElement>('#ol-go:not([hidden]) #ol-create') ?? root.querySelector<HTMLElement>('#ol-join:not(:disabled)') ?? root.querySelector<HTMLElement>('#ol-code'),
  onboarding: root => root.querySelector<HTMLElement>('#ob-start:not([hidden]) #ob-new, #ob-profile:not([hidden]) #ob-go'),
  career: root => root.querySelector<HTMLElement>('[data-state="next"] button[data-career]') ?? root.querySelector<HTMLElement>(`#${screenMeta('m-career').backButton}`),
};

/** Adapt the browser-free identity record to the router without loading a screen module. */
export function screenDef(id: ScreenId): ScreenDef {
  const meta = screenMeta(id), target = meta.primary;
  let primary: ScreenDef['primary'];
  if (typeof target === 'string') primary = target;
  else if (target) primary = 'back' in target ? meta.backButton : primaryResolvers[target.resolve];
  return {
    id, group: meta.group,
    ...(primary ? { primary } : {}),
    ...(meta.over ? { over: meta.over } : {}),
    ...(meta.backResolver ? { back: (root: HTMLElement) => root.querySelector<HTMLElement>('#ob-profile:not([hidden]) #ob-back, #ob-loginview:not([hidden]) #ob-login-back') } : {}),
  };
}

/**
 * Router entries of the screens fetched when first opened (#1878): the wiring registers them at boot, in precedence
 * order, without loading their modules. Each screen module re-exports its own.
 */
export const MATCH_SETUP_DEF: ScreenDef = screenDef('m-step2');
export const TOURNAMENT_SETUP_DEF: ScreenDef = screenDef('m-tour');
export const TOURNAMENT_OVERLAY_DEF: ScreenDef = screenDef('tour');
export const SETTINGS_DEF: ScreenDef = screenDef('m-settings');
export const ACCOUNT_DEF: ScreenDef = screenDef('m-account');
export const INVENTORY_DEF: ScreenDef = screenDef('m-inventory');
export const ADMIN_DEF: ScreenDef = screenDef('m-admin');
export const LEADERBOARD_DEF: ScreenDef = screenDef('m-leaderboard');
export const REPLAYS_DEF: ScreenDef = screenDef('m-replays');
export const REPLAY_VIEWER_DEF: ScreenDef = screenDef('m-replay-viewer');
export const WATCH_VIEW_DEF: ScreenDef = screenDef('m-watch-view');
export const RANKED_DEF: ScreenDef = screenDef('m-ranked');
export const PLAYTEST_DEF: ScreenDef = screenDef('m-playtest');
export const TEAM_DEF: ScreenDef = screenDef('m-team');
export const BONUS_RUN_DEF: ScreenDef = screenDef('m-bonus-run');
export const ONLINE_END_DEF: ScreenDef = screenDef('online-end');
export const CUP_DEF: ScreenDef = screenDef('m-cup');
export const CREDITS_DEF: ScreenDef = screenDef('m-credits');
export const FEEDBACK_DEF: ScreenDef = screenDef('m-feedback');
export const QUESTS_DEF: ScreenDef = screenDef('m-quests-screen');
export const TOUCH_EDITOR_DEF: ScreenDef = screenDef('m-touch');
export const CAREER_DEF: ScreenDef = screenDef('m-career');
export const PLAYER_DEF: ScreenDef = screenDef('m-player');
export const FRIENDS_DEF: ScreenDef = screenDef('m-friends');
export const NEWS_DEF: ScreenDef = screenDef('m-news');
export const OWN_PROFILE_DEF: ScreenDef = screenDef('m-me');
export const NEW_PROFILE_DEF: ScreenDef = screenDef('m-newprofile');

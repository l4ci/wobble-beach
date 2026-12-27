/**
 * The game-view chunk (#2088): code only a running match or a replay needs, loaded through one dynamic import
 * (`game-view-load.ts`). The menu home scene and the attract match draw without it. `GAME_VIEW_MODULES` in
 * `vite.config.ts` names this module, so the size check counts the chunk as stage S2.
 */
import { createLockstep } from '../net/lockstep';
import { createRunner } from '../net/runner';
import { switchChannel } from '../net/switch-channel';
import { createPauseControl } from '../game/online-control';
import { sendHistory } from '../game/online-history';
import type { OnlineKit } from '../game/online-match';

export { drawHudLayer, hudLabels, scoreBlockBox, scoreBlockRows } from '../render/hud';

/** The online match factories; the loader installs them into `game/online-match`. */
export const onlineKit: OnlineKit = { createLockstep, createRunner, createPauseControl, switchChannel, sendHistory };

/**
 * The game-view chunk (#2088): code only a running match or a replay needs, loaded through one dynamic import
 * (`game-view-load.ts`). The menu home scene and the attract match draw without it. `GAME_VIEW_MODULES` in
 * `vite.config.ts` names this module, so the size check counts the chunk as stage S2.
 */
export { drawHudLayer, hudLabels, scoreBlockBox, scoreBlockRows } from '../render/hud';

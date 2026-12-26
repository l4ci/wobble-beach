import type { ScreenId } from '../config/screens';

/** Screens inside the menu container that may show the FPS counter; every other one has a back button in the corner. */
const FPS_SCREENS: readonly (ScreenId | null)[] = ['m-step1', 'm-pause', 'm-replay-viewer', 'm-watch-view'] as const;

/** The counter belongs to a running match (menu closed) and to the main menu, pause card and replay viewer. */
export function fpsOverlayVisible(menuOpen: boolean, screen: ScreenId | null): boolean {
  return !menuOpen || FPS_SCREENS.includes(screen);
}

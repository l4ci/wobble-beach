import { isScreenId, screenMeta } from '../config/screens';
/** The menu scene shows its idle ball only in the menu phase on the main menu card. */
export const menuBallVisible = (phase: string, screen: string | null | undefined): boolean => phase === 'menu' && screen === 'm-step1';

/** A language change redraws the game-over card only while the match is over. */
export const rendersGameOver = (phase: string): boolean => phase === 'over';

/**
 * What stands on the beach behind a screen (#2800). Panels and the tournament board show the beach alone; the wardrobe keeps its
 * wobble and ball. `bounds`: the flag poles and the darker strips beside the court. `net`: home and its cards (`home`) have none.
 */
export function shownSet(phase: string, screen: string | null | undefined, home = false): { figures: boolean; bounds: boolean; net: boolean } {
  const menu = phase === 'menu' && isScreenId(screen) ? screen : null;
  const figures = phase !== 'tourney' && !(menu && screenMeta(menu).emptyBeach);
  const bounds = figures && menu !== 'm-inventory';
  return { figures, bounds, net: bounds && !home };
}

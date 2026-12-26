import type { Arena } from '../../config/arenas';

/** How high the sky is painted above y = 0 for the tallest screens, and where it starts to fade out into the page. */
export const SKY_TOP = 800;
export const SKY_FADE = 620;
/** How high the trees and roofs of an arena reach above y = 0. The passes in front of the sky are kept only up to there. */
export const RISE: Partial<Record<Arena, number>> = { beach: 80, stadium: 150, jungle: 200, snow: 80, lake: 140, moon: 100, cove: 80 };
/** How much sky a view needs above y = 0, in steps, so that the browser bar of a phone does not repaint the art while it slides. */
export const artTop = (y0: number): number => (y0 < -0.5 ? Math.min(SKY_TOP, 100 * Math.ceil(-y0 / 100)) : 0);

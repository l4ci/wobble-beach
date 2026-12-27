import type { Arena } from '../../config/arenas';

/** How high the sky is painted above y = 0 for the tallest screens, and where it starts to fade out into the page. */
export const SKY_TOP = 800;
export const SKY_FADE = 620;
/**
 * How high the trees and roofs of an arena reach above y = 0: `front` in the foreground pass, `mid` in the pass behind the gimmicks.
 * Only that part of a pass is kept and painted. The water and the basin never reach above y = 0.
 */
export const RISE: Partial<Record<Arena, { front?: number; mid?: number }>> = {
  beach: { front: 70 }, stadium: { mid: 110 }, jungle: { front: 206 }, snow: { front: 4, mid: 60 }, lake: { front: 116 }, moon: { mid: 90 }, cove: { front: 134 },
};
/** How much sky a view needs above y = 0, in steps, so that the browser bar of a phone does not repaint the art while it slides. */
export const artTop = (y0: number): number => (y0 < -0.5 ? Math.min(SKY_TOP, 100 * Math.ceil(-y0 / 100)) : 0);

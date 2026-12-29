import type { Daytime } from '../data/daytime';
import { GROUND } from '../config/constants';
import { daytimeLook } from './daytime';
import { homeBallSpot, type HomeView, type Rect } from './menu-ball';

/** The wood of the signpost's boards (#3083) at noon: orange for the weekly event, plain for the others. */
export const SIGN_WOOD = { event: '#ffb066', plain: '#eec88b' } as const;
/** The boards take this share of the sand's tint: they darken with the beach, and the ink text keeps 4.5:1. The share is in main-menu.css too. */
export const SIGN_LIGHT_SHARE = 0.6;
/** The light of the hour on the wood, as a CSS colour. */
export const signTint = (daytime: Daytime): string => daytimeLook(daytime).sandTint ?? 'transparent';

const GAP = 8;
/** Beside the ball the wobble reaches this far to the left, in world units. */
const FIGURE_HALF = 54;

/**
 * The umbrella with its boards at the left edge (`summerUmbrella` in arenas/illustration.ts): the canopy, and what stands below it.
 * The scenery is 1000 units wide on every window; its heights are world units.
 */
export function umbrellaRects(width: number, { s, oy }: HomeView): Rect[] {
  const part = (right: number, top: number, bottom: number): Rect => ({ left: 0, right: right / 1000 * width, top: oy + top * s, bottom: oy + bottom * s });
  return [part(118, 318, 420), part(62, 420, 508)];
}

/** The box of the signpost in CSS pixels, and its factor: how much larger than its stylesheet size it is drawn. */
export interface SignpostPlacement extends Rect { scale: number }
const SCALE_STEP = 0.05;

/**
 * The place of the signpost: its foot on the ground line, between the umbrella and the ball, as near to the middle of that beach as the
 * chrome allows. It grows with the menu (`max`, the home's factor) as far as the beach is wide enough, and never gets smaller than its
 * stylesheet `size`: null when even that has no free place.
 */
export function signpostPlacement(width: number, view: HomeView, blobX: number, size: { width: number; height: number }, max: number, obstacles: readonly Rect[]): SignpostPlacement | null {
  if (!(size.width > 0)) return null;
  const ball = homeBallSpot(view, blobX), umbrella = umbrellaRects(width, view), bottom = view.oy + GROUND * view.s;
  const end = Math.min(ball.left, view.ox + (blobX - FIGURE_HALF) * view.s) - GAP;
  for (let scale = Math.max(1, max); ; scale = Math.max(1, scale - SCALE_STEP)) {
    const w = size.width * scale, top = bottom - size.height * scale, last = end - w;
    const blocked = [...umbrella, ...obstacles].filter(r => r.bottom + GAP > top && r.top - GAP < bottom);
    const wanted = Math.min(last, Math.max(GAP, (umbrella[0].right + ball.left - w) / 2));
    // The place is free, or that changes only at the edge of an obstacle.
    const lefts = top < GAP ? [] : [wanted, ...blocked.flatMap(r => [r.right + GAP, r.left - GAP - w])]
      .filter(x => x >= GAP && x <= last && blocked.every(r => x + w + GAP <= r.left || x >= r.right + GAP));
    if (lefts.length) {
      const left = lefts.reduce((a, b) => Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a);
      return { left, top, right: left + w, bottom, scale };
    }
    if (scale === 1) return null;
  }
}

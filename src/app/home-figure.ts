import { cameraTransform, homeTarget, HOME_BLOB_X, HOME_FIGURE, type HomeViewport } from '../game/camera';
import { GROUND } from '../config/constants';

/** The pencil's drawn size (ui: `.home-figure>span`, its left edge at 80 % of the button and its foot at 88 % of the height). */
const PENCIL = 34;
/** The weekend medal's box, and the least size at which its ribbon still reads on an upright phone. */
const MEDAL = { width: 100, height: 108, least: .88 } as const;
type Row = { left: number; top: number; right: number };

/**
 * Where the weekend medal stands (#3308), told in `--wk-edge` (its left edge less 10 px, from the middle of `row`, the row with
 * Again where it hangs), `--wk-max` (its largest scale) and `--wk-bottom` (its foot above the row). All in inner px.
 * It stands beside the wobble and its pencil while that fits the window. An upright phone has no such room without a tiny
 * medal: there it goes to the right edge, over the pencil and if possible over the tallest hat. A window too low for that
 * narrows the gap beside the wobble, and the lowest ones keep the medal at the right edge, where the overlap is least.
 */
function placeMedal(free: HomeViewport, root: HTMLElement, k: number, row: Row | null | undefined): void {
  const { s, ox, oy } = cameraTransform(free.width, free.height, homeTarget(HOME_BLOB_X, free));
  const { halfWidth, reach, hatTop, body, below } = HOME_FIGURE;
  const boxed = row && row.right > row.left ? row : null;
  // Off the window's middle beside a one-sided safe area; the room ends as far right of the row as it starts left of it.
  const middle = boxed ? (boxed.left + boxed.right) / 2 : free.width / 2, wide = Math.min(free.width, 2 * middle) / k;
  const edge = (ox + HOME_BLOB_X * s + Math.max(reach * s, .6 * halfWidth * s + (PENCIL + 4) * k)) / k;
  let left = edge + 10, scale = (wide - left - 8) / MEDAL.width, bottom: number | null = null;
  if (scale < MEDAL.least && free.height > free.width && free.width <= 600) {
    const rowTop = boxed ? boxed.top : free.stage.bottom + 8;
    const pencil = oy + (GROUND - body) * s + .12 * (body + below) * s - (PENCIL + 6) * k;
    const over = Math.min(1, (pencil - free.stage.top) / (MEDAL.height * k));
    // Too little sky: a narrower gap beside the wobble can still be enough; else the right edge.
    const tight = (wide - edge - 4 - 8) / MEDAL.width;
    if (over >= MEDAL.least) {
      scale = over;
      left = wide - 20 - MEDAL.width * over;
      bottom = (rowTop - Math.min(pencil, Math.max(oy + (GROUND - hatTop) * s, free.stage.top + MEDAL.height * k * over))) / k;
    } else if (tight >= MEDAL.least) [left, scale] = [edge + 4, Math.min(1, tight)];
    else [left, scale] = [wide - 20 - MEDAL.width, 1];
  }
  root.style.setProperty('--wk-edge', `${left - 10 - middle / k}px`);
  root.style.setProperty('--wk-max', String(scale));
  if (bottom === null) root.style.removeProperty('--wk-bottom'); else root.style.setProperty('--wk-bottom', `${bottom}px`);
}

/** Lays the button of the home's wobble (#3262) over the figure of the canvas. Not through `element`: its size must not wake the observer. */
export function placeFigure(el: HTMLElement, free: HomeViewport, root: HTMLElement, menuScale: number, row?: Row | null): void {
  const { s, ox, oy } = cameraTransform(free.width, free.height, homeTarget(HOME_BLOB_X, free));
  const k = Number.parseFloat(root.style.getPropertyValue('--home-k')) || menuScale, px = (v: number): string => `${v / k}px`;
  const { halfWidth, body, below } = HOME_FIGURE;
  placeMedal(free, root, k, row);
  Object.assign(el.style, { left: px(ox + (HOME_BLOB_X - halfWidth) * s), top: px(oy + (GROUND - body) * s), width: px(2 * halfWidth * s), height: px((body + below) * s), bottom: 'auto' });
}

import { cameraTransform, homeTarget, HOME_BLOB_X, HOME_FIGURE, type HomeViewport } from '../game/camera';
import { GROUND } from '../config/constants';

/** The pencil's drawn width (ui: `.home-figure>span`) and the air beside it; its left edge is at 80 % of the button. */
const PENCIL = 38;

/**
 * Lays the button of the home's wobble (#3262) over the figure of the canvas. Not through `element`: its size must not wake the observer.
 * Tells the weekend medal where the wobble ends (#3308): `--wk-edge`, from the middle of `row` (the row with Again, where the
 * medal hangs; off the window's middle beside a one-sided safe area), and `--wk-max`, the largest scale at which the medal
 * (100 px wide, its ribbon ends inside the margin) still ends 8 px short of the room, which ends as far right of `row` as it starts left of it.
 */
export function placeFigure(el: HTMLElement, free: HomeViewport, root: HTMLElement, menuScale: number, row?: { left: number; right: number } | null): void {
  const { s, ox, oy } = cameraTransform(free.width, free.height, homeTarget(HOME_BLOB_X, free));
  const k = Number.parseFloat(root.style.getPropertyValue('--home-k')) || menuScale, px = (v: number): string => `${v / k}px`;
  const { halfWidth, reach, body, below } = HOME_FIGURE;
  const edge = (ox + HOME_BLOB_X * s + Math.max(reach * s, 0.6 * halfWidth * s + PENCIL * k)) / k;
  const middle = row && row.right > row.left ? (row.left + row.right) / 2 : free.width / 2;
  root.style.setProperty('--wk-edge', `${edge - middle / k}px`);
  root.style.setProperty('--wk-max', String((Math.min(free.width, 2 * middle) / k - edge - 18) / 100));
  Object.assign(el.style, { left: px(ox + (HOME_BLOB_X - halfWidth) * s), top: px(oy + (GROUND - body) * s), width: px(2 * halfWidth * s), height: px((body + below) * s), bottom: 'auto' });
}

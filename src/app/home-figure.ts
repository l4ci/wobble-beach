import { cameraTransform, homeTarget, HOME_BLOB_X, HOME_FIGURE, type HomeViewport } from '../game/camera';
import { GROUND } from '../config/constants';

/** Lays the button of the home's wobble (#3262) over the figure of the canvas. Not through `element`: its size must not wake the observer. */
export function placeFigure(free: HomeViewport, root: HTMLElement, menuScale: number): void {
  const el = document.querySelector<HTMLElement>('#m-figure');
  if (!el) return;
  const { s, ox, oy } = cameraTransform(free.width, free.height, homeTarget(HOME_BLOB_X, free));
  const k = Number.parseFloat(root.style.getPropertyValue('--home-k')) || menuScale, px = (v: number): string => `${v / k}px`;
  const { halfWidth, body, below } = HOME_FIGURE;
  Object.assign(el.style, { left: px(ox + (HOME_BLOB_X - halfWidth) * s), top: px(oy + (GROUND - body) * s), width: px(2 * halfWidth * s), height: px((body + below) * s), bottom: 'auto' });
}

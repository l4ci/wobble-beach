import { drawResultWobble, type ResultFigure } from '../../render/skins/item-image';
import { loadSkinParts, skinPartsLoaded } from '../../render/skins/registry';

/**
 * Draws dressed wobbles (the podium #2817, the career list #2821), `figures[i]` in `canvases[i]`. Size and place are CSS, so nothing
 * moves when a drawing arrives; each canvas is drawn when its laid-out size is known and again when that changes. An outfit whose
 * parts are missing shows as the default look until its own part files are there. Disconnect the returned observer before a new list.
 */
export function drawFigures(canvases: readonly HTMLCanvasElement[], figures: readonly ResultFigure[]): ResizeObserver {
  const draw = (i: number): void => {
    const canvas = canvases[i], figure = figures[i], height = Math.round(canvas.offsetHeight * Math.min(2, window.devicePixelRatio || 1));
    if (!height) return;
    drawResultWobble(canvas, figure, height);
    if (skinPartsLoaded([figure.skin])) canvas.dataset.ready = '';
    else loadSkinParts([figure.skin]).then(() => draw(i), () => {});
  };
  const sizes = new ResizeObserver(() => canvases.forEach((_canvas, i) => draw(i)));
  canvases.forEach(canvas => sizes.observe(canvas));
  return sizes;
}

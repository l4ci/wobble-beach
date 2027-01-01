import type { FaceKind } from '../../config/face-kind';
import { drawResultWobble } from '../../render/skins/item-image';
import { loadSkinParts, skinPartsLoaded } from '../../render/skins/registry';
import type { BeachSky } from '../../render/beach';
import { paintBeachPictures } from './beach-picture';
import type { MatchOverview } from '../context';

export type FigurePlace = 'winner' | 'loser' | 'even';

/** Where each side stands: the winner large, the loser small; both alike when nobody won (two players ended early #2410, an online end that counts for nobody). */
export function figurePlaces(winner: 0 | 1 | null): [FigurePlace, FigurePlace] {
  if (winner === null) return ['even', 'even'];
  return winner === 0 ? ['winner', 'loser'] : ['loser', 'winner'];
}

/** The faces the court shows at the end of a match. */
const FACES: Record<FigurePlace, FaceKind> = { winner: 'cheer', loser: 'lost', even: 'neutral' };

/**
 * The two wobbles on the beach of a result board (#2809, #3259), in the markup of `resultBodyHtml`: side 0 left and side 1
 * right, as in the score line. Call it per frame while the board shows; it draws again only when a look, its loaded parts,
 * the winner or the laid-out size changes. A side whose parts are missing stands in the default look until they are there,
 * from the load started here or from the court's retries. Size, place and motion are CSS (screens/pause.css, `data-place`).
 * `sky`: the kind of match, as in the Play menu; the beach is painted again when it changes.
 */
export function createResultFigures(host: HTMLElement): (overview: MatchOverview, winner: 0 | 1 | null, colorEffects: boolean, sky?: BeachSky) => void {
  const canvases = [...host.querySelector('.board-figures')?.querySelectorAll('canvas') ?? []];
  const stage = host.querySelector<HTMLElement>('.go-stage'), back = host.querySelector<HTMLElement>('.beach-back');
  let shown = '', painted = '';
  const render = (overview: MatchOverview, winner: 0 | 1 | null, colorEffects: boolean, sky: BeachSky = 'local'): void => {
    if (!canvases.length) return;
    if (stage && back && painted !== sky) { painted = back.dataset.sky = sky; paintBeachPictures(stage, []); }
    const places = figurePlaces(winner);
    canvases.forEach((canvas, i) => { canvas.dataset.place = places[i]; });
    const dpr = Math.min(2, window.devicePixelRatio || 1), heights = canvases.map(canvas => Math.round(canvas.offsetHeight * dpr));
    const loaded = overview.participants.map(p => skinPartsLoaded([p.skin]));
    const key = JSON.stringify([overview.participants.map(p => [p.color, p.skin]), loaded, places, colorEffects, heights]);
    if (key === shown) return;
    shown = key;
    canvases.forEach((canvas, i) => {
      const side = i as 0 | 1, { color, skin } = overview.participants[side];
      delete canvas.dataset.ready;
      if (!heights[i]) return;
      drawResultWobble(canvas, { skin, fill: color, face: FACES[places[side]], side, colorEffects }, heights[i]);
      if (loaded[i]) canvas.dataset.ready = '';
      else loadSkinParts([skin]).then(() => { if (shown === key) render(overview, winner, colorEffects, sky); }, () => {});
    });
  };
  return render;
}

import type { FaceKind } from '../../config/face-kind';
import { drawResultWobble } from '../../render/skins/item-image';
import type { MatchOverview, MatchScore } from '../context';

export type FigurePlace = 'winner' | 'loser' | 'even';

/** Where each side stands: the winner large, the loser small; both alike when nobody won (two players ended early, #2410). */
export function figurePlaces(score: MatchScore): [FigurePlace, FigurePlace] {
  const { winner } = score.result;
  if (winner === null) return ['even', 'even'];
  return winner === 0 ? ['winner', 'loser'] : ['loser', 'winner'];
}

/** The faces the court shows at the end of a match. */
const FACES: Record<FigurePlace, FaceKind> = { winner: 'cheer', loser: 'lost', even: 'neutral' };

/**
 * The two wobbles on a result board's top edge (#2809), in the markup `boardHtml({ figures: true })` puts there: side 0 left and
 * side 1 right, as in the score line. Call it per frame while the board shows; it draws again only when a look, the result or
 * the laid-out size changes. Size, place and motion are CSS (screens/pause.css, `data-place`).
 */
export function createResultFigures(host: HTMLElement): (overview: MatchOverview, score: MatchScore, colorEffects: boolean) => void {
  const canvases = [...host.querySelector('.board-figures')?.querySelectorAll('canvas') ?? []];
  let shown = '';
  return (overview, score, colorEffects) => {
    if (!canvases.length) return;
    const places = figurePlaces(score);
    canvases.forEach((canvas, i) => { canvas.dataset.place = places[i]; });
    const dpr = Math.min(2, window.devicePixelRatio || 1), heights = canvases.map(canvas => Math.round(canvas.offsetHeight * dpr));
    const key = JSON.stringify([overview.participants.map(p => [p.color, p.skin]), places, colorEffects, heights]);
    if (key === shown) return;
    shown = key;
    canvases.forEach((canvas, i) => {
      const side = i as 0 | 1, { color, skin } = overview.participants[side];
      delete canvas.dataset.ready;
      if (!heights[i]) return;
      drawResultWobble(canvas, { skin, fill: color, face: FACES[places[side]], side, colorEffects }, heights[i])
        .then(() => { canvas.dataset.ready = ''; }, () => {});
    });
  };
}

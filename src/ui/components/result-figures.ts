import type { FaceKind } from '../../config/face-kind';
import { drawResultWobble } from '../../render/skins/item-image';
import { loadSkinParts, skinPartsLoaded } from '../../render/skins/registry';
import type { MatchOverview } from '../context';

export type FigurePlace = 'winner' | 'loser' | 'even';

/** Where each side stands: the winner large, the loser small; both alike when nobody won (two players ended early #2410, an online end that counts for nobody). */
export function figurePlaces(winner: 0 | 1 | null): [FigurePlace, FigurePlace] {
  if (winner === null) return ['even', 'even'];
  return winner === 0 ? ['winner', 'loser'] : ['loser', 'winner'];
}

/** The faces the court shows at the end of a match. */
const FACES: Record<FigurePlace, FaceKind> = { winner: 'cheer', loser: 'lost', even: 'neutral' };

/** The winner's share of the window height on a phone (screens/pause.css caps it); a larger window has its own fixed size. */
const PHONE_SHARE = .17;
/**
 * Height kept free for one notice (a 66px row, #2647), twice: the board grows upward from its centred place with the bottom edge
 * fixed, so only half of the height around it is above it. Without it a notice would make the body scroll because of the figures.
 */
const NOTICE_ROOM = 2 * 66;

/**
 * The two wobbles on a result board's top edge (#2809), in the markup `boardHtml({ figures: true })` puts there: side 0 left and
 * side 1 right, as in the score line. Call it per frame while the board shows, before the score floor measures the board; it
 * draws again only when a look, its loaded parts, the winner or the laid-out size changes. A side whose parts are missing stands
 * in the default look until they are there, from the load started here or from the court's retries. Size, place and motion are CSS (screens/pause.css,
 * `data-place`); this publishes only the height the board leaves free (`--figure-free`) and a share of the window (`--figure-share`), so the figures never cost the body room.
 */
export function createResultFigures(host: HTMLElement): (overview: MatchOverview, winner: 0 | 1 | null, colorEffects: boolean) => void {
  const board = host.querySelector<HTMLElement>('.board'), body = host.querySelector<HTMLElement>('.board-body');
  const notice = host.querySelector<HTMLElement>('.go-notice');
  const canvases = [...host.querySelector('.board-figures')?.querySelectorAll('canvas') ?? []];
  let shown = '', free = '', share = '';
  /** Even whole pixels: the centred board moves by half of the figures' room and must stay on the pixel grid. */
  const even = (value: number): number => Math.max(0, 2 * Math.floor(value / 2));
  const publishFree = (): void => {
    if (!board || !body) return;
    const { paddingTop, paddingBottom } = getComputedStyle(host);
    // The board's full height: what it takes now plus what its body scrolls, without an open notice row, so a notice resizes nothing.
    const full = board.offsetHeight + body.scrollHeight - body.clientHeight - (notice && !notice.hidden ? notice.offsetHeight : 0);
    const next = `${even(host.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) - full - NOTICE_ROOM)}px`;
    if (next !== free) { free = next; host.style.setProperty('--figure-free', next); }
    const portion = `${even(host.clientHeight * PHONE_SHARE)}px`;
    if (portion !== share) { share = portion; host.style.setProperty('--figure-share', portion); }
  };
  const render = (overview: MatchOverview, winner: 0 | 1 | null, colorEffects: boolean): void => {
    if (!canvases.length) return;
    publishFree();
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
      else loadSkinParts([skin]).then(() => { if (shown === key) render(overview, winner, colorEffects); }, () => {});
    });
  };
  return render;
}

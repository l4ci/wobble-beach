import '../../styles/components/player-tiles.css';
import type { ResultFigure } from '../../render/skins/item-image';
import { esc } from '../dom';
import { drawFigures } from './figure-canvases';

export interface PlayerTile {
  name: string;
  /** Second line, as HTML. */
  note: string;
  figure: ResultFigure;
  /** Accessible name: what a tap does. */
  label: string;
}

export interface PlayerTiles {
  draw(tiles: readonly PlayerTile[], add: string): void;
  /** The tile of a player, or the add tile when there is no such player. */
  at(index: number): HTMLElement;
  /** A typed name shows at once, without a redraw. */
  rename(index: number, name: string): void;
}

/**
 * One tile per player with the figure, and a dashed tile that adds one (#3257). A tile opens a dialog, so the owner passes what a tap
 * does; the ids `t-tile-<i>` and `t-add` stay across redraws, which keeps keyboard and pad focus.
 */
export function mountPlayerTiles(host: HTMLElement, on: { pick(index: number, tile: HTMLElement): void; add(): void }): PlayerTiles {
  let figures: ResizeObserver | null = null;
  host.addEventListener('click', e => {
    const tile = (e.target as Element).closest<HTMLElement>('button.ptile');
    if (!tile) return;
    if (tile.dataset.player === undefined) on.add(); else on.pick(Number(tile.dataset.player), tile);
  });
  const at = (index: number): HTMLElement => host.querySelector<HTMLElement>(`#t-tile-${index}`) ?? host.querySelector<HTMLElement>('#t-add')!;
  return {
    at,
    rename(index, name) { at(index).querySelector('b')!.textContent = name; },
    draw(tiles, add) {
      figures?.disconnect();
      host.innerHTML = tiles.map((tile, i) => `<button type="button" class="ptile" id="t-tile-${i}" data-player="${i}" aria-haspopup="dialog" aria-label="${esc(tile.label)}"><span class="ptile-fig"><canvas aria-hidden="true"></canvas></span><b>${esc(tile.name)}</b><small>${tile.note}</small></button>`).join('')
        + `<button type="button" class="ptile add" id="t-add"><b>${esc(add)}</b></button>`;
      figures = drawFigures([...host.querySelectorAll('canvas')], tiles.map(tile => tile.figure));
    },
  };
}

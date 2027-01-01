import type { ResultFigure } from '../../render/skins/item-image';
import { drawFigures } from './figure-canvases';
import { rowFigure } from './player-row';

/** Both players of a short match row (#3261): two round slots, the second over the first. `lazyRowLooks` draws into them. */
export const rowLooks = (winner: 0 | 1 | null = null): string => `<span class="rp-two${winner === null ? '' : ` won-${winner}`}" aria-hidden="true">${rowFigure(true)}${rowFigure(true)}</span>`;

/** Draws the two figures of each row once the row comes into view; `looks[i]` belongs to the i-th row under `root`. Returns the stop. */
export function lazyRowLooks(root: ParentNode, looks: readonly (readonly ResultFigure[])[]): () => void {
  const slots = [...root.querySelectorAll<HTMLElement>('.rp-two')];
  const drawn: ResizeObserver[] = [];
  const draw = (slot: Element): void => { drawn.push(drawFigures([...slot.querySelectorAll('canvas')], looks[slots.indexOf(slot as HTMLElement)]!)); };
  const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) { seen!.unobserve(target); draw(target); }
  }, { rootMargin: '80px' });
  for (const slot of slots) if (seen) seen.observe(slot); else draw(slot);
  return () => { seen?.disconnect(); drawn.forEach(o => o.disconnect()); };
}

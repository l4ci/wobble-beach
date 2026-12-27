// A bottom sheet with two heights (#2934): the arrow on its upper edge switches between them, and a drag of that edge follows the finger.
// The caller owns the state and the stylesheet owns both heights; during a drag the sheet reads `--pull-h`.
import { menuZoom } from '../zoom';

export interface PullSheetOptions {
  /** The upper edge: a drag starts here. It holds the arrow and may hold other controls, which keep their taps. */
  edge: HTMLElement;
  button: HTMLElement;
  sheet: HTMLElement;
  /** Whether the sheet has two heights now (upright screens). */
  enabled(): boolean;
  tall(): boolean;
  set(tall: boolean): void;
}

/** A shorter movement is a tap. */
const DRAG_SLACK = 6;
/** A drag this long changes the height; a shorter one falls back. */
const DRAG_COMMIT = 40;
/** How long after a drag's release a pointer click still belongs to that drag. */
const DRAG_CLICK_MS = 500;

export function bindPullSheet(o: PullSheetOptions): void {
  let drag: { id: number; y: number; height: number; zoom: number; moved: boolean } | null = null, draggedAt = -Infinity;
  const move = (e: PointerEvent): void => {
    if (drag?.id !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) <= DRAG_SLACK) return;
    drag.moved = true;
    o.sheet.classList.add('pulling');
    o.sheet.style.setProperty('--pull-h', `${(drag.height - dy) / drag.zoom}px`);
  };
  const end = (e: PointerEvent): void => {
    if (drag?.id !== e.pointerId) return;
    const { moved, y } = drag, dy = e.clientY - y;
    drag = null;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    if (!moved) return;
    draggedAt = e.timeStamp;
    o.sheet.classList.remove('pulling');
    o.sheet.style.removeProperty('--pull-h');
    if (e.type !== 'pointercancel' && Math.abs(dy) >= DRAG_COMMIT) o.set(dy < 0);
  };
  o.edge.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary || e.button !== 0 || !o.enabled()) return;
    if ((e.target as Element).closest('.helppanel')) return;   // the panel of a control on the edge hangs below it and scrolls by itself
    drag = { id: e.pointerId, y: e.clientY, height: o.sheet.getBoundingClientRect().height, zoom: menuZoom(o.sheet), moved: false };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  });
  // Only a pointer click right after the release is dropped: Enter and the pad (detail 0) and any later tap go through.
  o.edge.addEventListener('click', e => {
    if (e.detail > 0 && e.timeStamp - draggedAt < DRAG_CLICK_MS) { draggedAt = -Infinity; e.stopPropagation(); e.preventDefault(); }
  }, true);
  o.button.addEventListener('click', () => { o.set(!o.tall()); });
}

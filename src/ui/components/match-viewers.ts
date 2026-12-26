import { liveCount, setLiveCount } from './live-count';

/** App-local CSS pixels. */
export interface Box { left: number; right: number; top: number; bottom: number }
/** The menu button as the toolbar reports it, with its shadow. */
interface Controls { x: number; y: number; right: number; bottom: number }

/** The eye with three digits (a match takes 100 spectators) and the menu button, both before the menu's factor; the shadow under the button does not grow. */
const WIDEST = 84, BUTTON = 32, SHADOW = 4;
const GAP = 8;

/** Null: beside the menu button. Where the widest eye would touch the score there, on narrow phones held upright, the top under the score block. */
export function viewersTop(controls: Controls, width: number, score: readonly Box[]): number | null {
  const right = controls.x - GAP, left = right - width;
  const free = score.every(row => row.right <= left || row.left >= right || row.bottom <= controls.y || row.top >= controls.bottom);
  return free ? null : Math.max(...score.map(row => row.bottom)) + GAP;
}

/**
 * The number of spectators for the two players of an online match (#2895), as an eye beside the menu button; nothing while nobody watches.
 * It has its own layer and takes no taps, so nothing else moves when it comes or goes. Its place follows the window, never the number.
 */
export function mountMatchViewers(root: HTMLElement, ports: { controls(): Controls | undefined; score(): readonly Box[] | null }): { el: HTMLElement; render(viewers: number): void } {
  root.insertAdjacentHTML('beforeend', `<div id="match-viewers" hidden>${liveCount(0)}</div>`);
  const el = root.lastElementChild as HTMLElement, count = el.querySelector<HTMLElement>('.live-count')!;
  let place = '';
  return {
    el,
    render(viewers) {
      if (el.hidden !== viewers <= 0) el.hidden = viewers <= 0;
      if (viewers <= 0) return;
      setLiveCount(count, viewers);
      const controls = ports.controls();
      const top = controls ? viewersTop(controls, WIDEST * (controls.bottom - controls.y - SHADOW) / BUTTON, ports.score() ?? []) : null;
      const next = top === null ? '' : `${Math.round(top)}px`;
      if (next === place) return;
      place = next;
      el.classList.toggle('under', next !== '');
      if (next) el.style.setProperty('--mv-top', next); else el.style.removeProperty('--mv-top');
    },
  };
}

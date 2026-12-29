import { getLang, type Lang } from '../../i18n';
import { liveCount, setLiveCount } from './live-count';

/** App-local CSS pixels. */
export interface Box { left: number; right: number; top: number; bottom: number }
/** The toolbar with the menu button, and the gear while that shows, with the shadow. */
interface Controls { x: number; y: number; right: number; bottom: number }

/** The eye with three digits (a match takes 100 spectators) and the menu button, both before the menu's factor; the shadow under the button does not grow. */
const WIDEST = 84, BUTTON = 32, SHADOW = 4;
const GAP = 8;
/** From the toolbar's bottom to that of the reaction button under it (`.reactbtn` in reactions.css); kept free with every kind of input, so the eye has one place. */
const REACTION = 56;

/** Null: beside the menu button. Where the widest eye would touch the score there, on narrow phones held upright, the top under the score block and the reaction button. */
export function viewersTop(controls: Controls, width: number, score: readonly Box[]): number | null {
  const right = controls.x - GAP, left = right - width;
  const free = score.every(row => row.right <= left || row.left >= right || row.bottom <= controls.y || row.top >= controls.bottom);
  return free ? null : Math.max(controls.bottom + REACTION, ...score.map(row => row.bottom)) + GAP;
}

/**
 * The number of spectators for the two players of an online match (#2895), as an eye beside the toolbar; nothing while nobody watches.
 * It has its own layer and takes no taps, so nothing else moves when it comes or goes. Its place follows the window, never the number.
 */
export function mountMatchViewers(root: HTMLElement, ports: { controls(): Controls | undefined; score(): readonly Box[] | null; /** Lower edge of the performance overlay's line, which moves the score (#3068). */ line?(): number }): { el: HTMLElement; render(viewers: number): void; /** Left edge of the eye while it is beside the toolbar. */ left(): number | null } {
  root.insertAdjacentHTML('beforeend', `<div id="match-viewers" hidden>${liveCount(0)}</div>`);
  const el = root.lastElementChild as HTMLElement, count = el.querySelector<HTMLElement>('.live-count')!;
  /** What the eye was last drawn for. The toolbar hands out a new object when it or the window changed; without the HUD's code there is no score yet. */
  let shown: { viewers: number; controls: Controls; lang: Lang; score: boolean; line: number } | null = null, beside: number | null = null;
  return {
    el,
    render(viewers) {
      const controls = viewers > 0 ? ports.controls() : undefined;
      if (el.hidden !== !controls) el.hidden = !controls;
      if (!controls) { shown = null; beside = null; return; }
      const lang = getLang(), line = ports.line?.() ?? 0;
      if (shown?.score && shown.viewers === viewers && shown.controls === controls && shown.lang === lang && shown.line === line) return;
      const score = ports.score(), width = WIDEST * (controls.bottom - controls.y - SHADOW) / BUTTON, top = viewersTop(controls, width, score ?? []);
      shown = { viewers, controls, lang, score: score !== null, line };
      beside = top === null ? controls.x - GAP - width : null;
      setLiveCount(count, viewers);
      el.style.setProperty('--mv-right', `${top === null ? controls.x - GAP : controls.right}px`);
      el.style.setProperty('--mv-top', `${Math.round(top ?? controls.y)}px`);
    },
    left: () => beside,
  };
}

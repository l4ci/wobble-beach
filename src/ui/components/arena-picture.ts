import { ARENAS, type Arena } from '../../config/arenas';
import { arenaCode } from '../late-code';
import { DAYTIMES, type Daytime } from '../../config/sky';
import { registry as marks } from '../../render/icons/mark-registry';
import { icon } from './icon';

/**
 * Small pictures of the arenas in the Custom rules (#2815), painted by the arena painter of the game. Its code is the lazy chunk
 * the match and the home scene use. Each picture takes one frame of its own, so the tab and the list open first; until then the
 * frame is empty, and it stays empty when the chunk cannot load. Decorative: the controls carry the names.
 */
const PREVIEW_W = 480, THUMB_W = 160;
/** The list shows every arena in the same light, so the player compares places. */
const THUMB_LIGHT: Daytime = 'noon';
/** Random light has no picture of its own: half day, half night. */
const RANDOM_LIGHT: readonly Daytime[] = ['noon', 'night'];

const canvasOf = (width: number): HTMLCanvasElement => {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = width * .6;
  return canvas;
};

let queue: Promise<void> = Promise.resolve();
/** Paints after the next frame is on screen, one picture at a time; `wanted` drops a picture that is out of date by then. */
function enqueue(id: Arena, daytime: Daytime, width: number, wanted: () => boolean, done: (picture: HTMLCanvasElement) => void): void {
  queue = queue.then(async () => {
    if (!wanted()) return;
    const { paintArenaPicture } = await arenaCode.load();
    await new Promise<void>(resolve => { requestAnimationFrame(() => setTimeout(resolve)); });
    if (!wanted()) return;
    const canvas = canvasOf(width);
    paintArenaPicture(canvas, id, daytime);
    done(canvas);
  }).catch(() => {});   // no chunk (offline): the frame stays empty and the next request tries again
}

const thumbs = new Map<Arena, HTMLCanvasElement>();
/** Fills the picture slot of one row in the arena list; `choice` is the rule's index, past the last arena is Random. */
export function arenaThumb(slot: HTMLElement, choice: number): void {
  const id = ARENAS[choice];
  if (!id) { slot.classList.add('is-random'); slot.innerHTML = icon('mark:dice', marks); return; }
  const ready = thumbs.get(id);
  if (ready) { slot.replaceChildren(ready); return; }
  enqueue(id, THUMB_LIGHT, THUMB_W, () => slot.isConnected, picture => { thumbs.set(id, picture); slot.replaceChildren(picture); });
}

/** Shows the chosen arena in the chosen light. The last picture stays until the new one is painted. */
export function arenaPreview(host: HTMLElement, arena: number, daytime: number): void {
  const key = `${arena}/${daytime}`;
  if (host.dataset.picture === key) return;
  host.dataset.picture = key;
  const id = ARENAS[arena], light = DAYTIMES[daytime - 1];
  host.classList.toggle('is-random', !id);
  if (!id) { host.innerHTML = icon('mark:dice', marks); return; }
  if (!host.querySelector('canvas')) host.replaceChildren();
  const wanted = (): boolean => host.dataset.picture === key;
  const show = (picture: HTMLCanvasElement): void => { picture.dataset.shows = key; host.replaceChildren(picture); };
  if (light) { enqueue(id, light, PREVIEW_W, wanted, show); return; }
  let day: HTMLCanvasElement | undefined;
  enqueue(id, RANDOM_LIGHT[0], PREVIEW_W, wanted, picture => { day = picture; });
  enqueue(id, RANDOM_LIGHT[1], PREVIEW_W, wanted, night => { if (day) show(halves(day, night)); });
}

/** The right half of `night` over `day`, cut on a slant with an ink line. */
function halves(day: HTMLCanvasElement, night: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = day, ctx = day.getContext('2d')!, top = w * .56, foot = w * .44;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(top, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h); ctx.lineTo(foot, h); ctx.closePath(); ctx.clip();
  ctx.drawImage(night, 0, 0);
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(top, 0); ctx.lineTo(foot, h); ctx.lineWidth = 6; ctx.strokeStyle = '#1d2340'; ctx.stroke();
  return day;
}

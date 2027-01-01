// Scroll fade (#1113): at an edge of a scrolling area where content continues, an overlay fades from the panel colour
// to transparent. The overlays are drawn, not masked: a mask clips the panel's close X, which overhangs the card body,
// and WebKit ignores `mask-clip: no-clip`. Each scrolling area gets four absolutely positioned, pointer-less siblings
// (`.scroll-fade-edge`, one per edge, in the order t b l r right behind the area); `data-fade` ("t", "b", "l", "r", space separated, or "") on the area records which show.
// Size, colour and timing live in CSS (`--fade-size`, `--fade-duration`). On scroll only the edges are toggled; geometry
// is placed when the area is resized or its screen changes.
// The play screen never scrolls and is not covered: only the selectors below are bound.
import { menuZoom } from '../zoom';

/** The scrolling areas of the menu: the body of the board on both hosts (card, game overlay #1204), the wardrobe's category list and grid, the colour strip of the selected-item bar (#1556, #1683), and the sideways chip rows. */
const SCROLL_FADE_SELECTOR = '.cardwrap > .cv:not(#m-inventory), .board > .board-body, .inv-cats, .inv-grid, .item-bar-strip, .chip-row, .bracket';
/** The tab bar that stays at the top of the area (`tabHead`, setting-card.ts): the top fade starts below it. */
const HEAD_SELECTOR = ':scope > .tab-head';
/** The card's own sticky footer stays opaque; the bottom fade ends above it. */
const FOOTER_SELECTOR = ':scope > .actions, :scope > .ob-body > .actions';
type Edge = 't' | 'b' | 'l' | 'r';
const EDGES: readonly Edge[] = ['t', 'b', 'l', 'r'];

/** Sub-pixel scroll positions count as the edge. */
export const SCROLL_FADE_SLACK = 1;

/**
 * `scrollHeight` and `clientHeight` are whole numbers in the menu's own lengths while `scrollTop` is not, and in a zoomed menu (#2584)
 * the last scroll position falls short of their difference by more than 1 (measured 255.83 of 257 at zoom 1.2). Above zoom 1 the edge is 2.
 */
export const SCROLL_FADE_SLACK_ZOOMED = 2;

/** Whether content continues before and after the viewport along one axis. Pure, so it is unit-testable. */
export function fadeEdges(scrollPos: number, scrollSize: number, clientSize: number, slack = SCROLL_FADE_SLACK): { start: boolean; end: boolean } {
  const max = scrollSize - clientSize;
  return { start: max > slack && scrollPos > slack, end: max > slack && scrollPos < max - slack };
}

const overlays = new WeakMap<HTMLElement, Record<Edge, HTMLElement>>();

// Only called after a non-null offsetParent proves the area is attached.
function overlaysOf(el: HTMLElement): Record<Edge, HTMLElement> {
  let set = overlays.get(el);
  if (!set) {
    const make = (edge: Edge) => { const d = document.createElement('div'); d.className = 'scroll-fade-edge'; d.dataset.edge = edge; d.setAttribute('aria-hidden', 'true'); return d; };
    set = { t: make('t'), b: make('b'), l: make('l'), r: make('r') };
    overlays.set(el, set);
  }
  if (set.t.previousElementSibling !== el) el.after(...EDGES.map(e => set[e]));   // right behind the area, so each area owns its four
  return set;
}

function removeScrollFadeEdges(el: HTMLElement): void {
  const set = overlays.get(el);
  if (set) { for (const e of EDGES) set[e].remove(); overlays.delete(el); }
}

/** Slack per area, read when the area is placed: a scroll changes no zoom, and reading it walks the ancestors (ui/zoom.ts). */
const slacks = new WeakMap<HTMLElement, number>();
const readSlack = (el: HTMLElement): number => { const slack = menuZoom(el) > 1 ? SCROLL_FADE_SLACK_ZOOMED : SCROLL_FADE_SLACK; slacks.set(el, slack); return slack; };

/** Which edges show, and which overlays are on. Cheap: reads scroll metrics only. */
function updateScrollFadeEdges(el: HTMLElement): void {
  const slack = slacks.get(el) ?? readSlack(el);
  const v = fadeEdges(el.scrollTop, el.scrollHeight, el.clientHeight, slack), h = fadeEdges(el.scrollLeft, el.scrollWidth, el.clientWidth, slack);
  const on: Record<Edge, boolean> = { t: v.start, b: v.end, l: h.start, r: h.end };
  const value = EDGES.filter(e => on[e]).join(' ');
  if (el.dataset.fade !== value) el.dataset.fade = value;
  const set = overlays.get(el);
  if (!set) return;
  const shown = el.offsetParent !== null;   // a hidden screen shows no fade
  for (const e of EDGES) set[e].toggleAttribute('data-on', shown && on[e]);
}

/** Places the overlays on the area's edges. Runs when the area is resized or its screen changes, not on scroll. */
function placeScrollFade(el: HTMLElement): void {
  readSlack(el);
  if (el.offsetParent === null) { updateScrollFadeEdges(el); return; }   // hidden screen
  const set = overlaysOf(el);
  // The overlays are absolutely positioned, so their containing block is the area's offsetParent (the panel frame for the card body,
  // also for the wardrobe lists whose own parent is not positioned). All four edges are measured against that one box.
  const box = el.offsetParent;
  if (!(box instanceof HTMLElement)) return;
  const footer = el.querySelector<HTMLElement>(FOOTER_SELECTOR);
  // A footer that scrolls with the content (a low sideways window, #3254) covers nothing: the fade stays on the area's edge.
  const foot = footer && getComputedStyle(footer).position !== 'static' ? footer.offsetHeight : 0;
  const head = el.querySelector<HTMLElement>(HEAD_SELECTOR)?.offsetHeight ?? 0;
  const left = el.offsetLeft, top = el.offsetTop, width = el.clientWidth, height = el.clientHeight;
  const right = box.clientWidth - (left + width), bottom = box.clientHeight - (top + height - foot);
  const px = (n: number) => `${n}px`;
  Object.assign(set.t.style, { left: px(left), top: px(top + head), width: px(width) });
  Object.assign(set.b.style, { left: px(left), bottom: px(bottom), width: px(width) });
  Object.assign(set.l.style, { left: px(left), top: px(top), height: px(height) });
  Object.assign(set.r.style, { right: px(right), top: px(top), height: px(height) });
  // An overlay that reaches the panel's rounded inner corner follows the curve, else its square corner covers the border.
  const css = getComputedStyle(box);
  const inner = (corner: string, side: string) => Math.max(0, parseFloat(css.getPropertyValue(`border-${corner}-radius`)) - parseFloat(css.getPropertyValue(`border-${side}-width`)) || 0);
  const flushTop = top + head === 0, flushBottom = foot === 0 && bottom === 0, flushLeft = left === 0, flushRight = right === 0;
  const radius = (flush: boolean, corner: string, side: string) => (flush ? `${inner(corner, side)}px` : '0');
  set.t.style.borderRadius = `${radius(flushTop && flushLeft, 'top-left', 'left')} ${radius(flushTop && flushRight, 'top-right', 'right')} 0 0`;
  set.b.style.borderRadius = `0 0 ${radius(flushBottom && flushRight, 'bottom-right', 'right')} ${radius(flushBottom && flushLeft, 'bottom-left', 'left')}`;
  el.style.setProperty('--fade-foot', px(foot));
  // The bar paints the piece of the panel's gradient behind it, so rows vanish under it and the bar itself shows no edge.
  if (head) set.t.style.setProperty('--fade-top-color', `color-mix(in srgb,var(--panel-shade) ${100 * (top + head) / box.clientHeight}%,var(--panel-fill))`);
  if (head) for (const [name, value] of [['--fade-head', head], ['--panel-h', box.clientHeight], ['--head-y', top]] as const) el.style.setProperty(name, px(value));
  updateScrollFadeEdges(el);
}

/** Keeps every scrolling area under `root` faded where content continues, including areas a screen renders later. Returns a disposer. */
export function installScrollFade(root: HTMLElement): () => void {
  const bound = new Set<HTMLElement>();
  const resize = new ResizeObserver(entries => entries.forEach(e => { if (bound.has(e.target as HTMLElement)) placeScrollFade(e.target as HTMLElement); }));
  const refresh = () => {
    if (root.getClientRects().length === 0) return;   // the menu is hidden: nothing to place
    for (const el of root.querySelectorAll<HTMLElement>(SCROLL_FADE_SELECTOR)) {
      if (!bound.has(el)) { bound.add(el); resize.observe(el); }
      placeScrollFade(el);
    }
    for (const el of bound) if (!el.isConnected) { bound.delete(el); resize.unobserve(el); removeScrollFadeEdges(el); }
  };
  let queued = 0;
  const schedule = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; refresh(); }); };
  // `scroll` does not bubble, but it can be captured at the root.
  const onScroll = (e: Event) => { if (e.target instanceof HTMLElement && bound.has(e.target)) updateScrollFadeEdges(e.target); };
  root.addEventListener('scroll', onScroll, true);
  // A screen change or a re-render alters the content size without a scroll event.
  const mutations = new MutationObserver(schedule);
  mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  // The menu factor (app/viewport.ts writes `--ui-scale` on body) changes the zoom, and with it the slack, without resizing every area.
  const body = root.ownerDocument.body;
  let factor = body.style.getPropertyValue('--ui-scale');
  const factors = new MutationObserver(() => { const next = body.style.getPropertyValue('--ui-scale'); if (next !== factor) { factor = next; schedule(); } });
  factors.observe(body, { attributes: true, attributeFilter: ['style'] });
  refresh();
  return () => {
    root.removeEventListener('scroll', onScroll, true);
    mutations.disconnect(); factors.disconnect(); resize.disconnect(); cancelAnimationFrame(queued);
  };
}

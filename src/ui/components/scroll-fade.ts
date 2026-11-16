// Scroll fade (#1113): at an edge of a scrolling area where content continues, a 22px overlay fades from the panel colour
// to transparent. The overlays are drawn, not masked: a mask clips the panel's close X, which overhangs the card body,
// and WebKit ignores `mask-clip: no-clip`. Each scrolling area gets two absolutely positioned, pointer-less siblings
// (`.scroll-fade-edge`); `data-fade` ("t", "b", "t b" or "") on the area records which edges show.
// The play screen never scrolls and is not covered: only the selectors below are bound.

/** The scrolling areas of the menu: the card body of the shared panel and the wardrobe's category list and grid. */
export const SCROLL_FADE_SELECTOR = '.cardwrap > .cv:not(#m-inventory), .inv-cats, .inv-grid';
/** The card's own sticky footer stays opaque; the bottom fade ends above it. */
const FOOTER_SELECTOR = ':scope > .actions, :scope > .ob-body > .actions';

/** Sub-pixel scroll positions count as the edge. */
const SLACK = 1;

/** Which edges of `el` have more content behind them. Pure, so it is unit-testable. */
export function fadeEdges(scrollTop: number, scrollHeight: number, clientHeight: number): { top: boolean; bottom: boolean } {
  const max = scrollHeight - clientHeight;
  return { top: max > SLACK && scrollTop > SLACK, bottom: max > SLACK && scrollTop < max - SLACK };
}

interface Edges { t: HTMLElement; b: HTMLElement }
const edges = new WeakMap<HTMLElement, Edges>();

function edgesOf(el: HTMLElement): Edges | null {
  const parent = el.parentElement;
  if (!parent) return null;
  let pair = edges.get(el);
  if (!pair) {
    const make = (edge: 't' | 'b') => { const d = document.createElement('div'); d.className = 'scroll-fade-edge'; d.dataset.edge = edge; d.setAttribute('aria-hidden', 'true'); return d; };
    pair = { t: make('t'), b: make('b') };
    edges.set(el, pair);
  }
  if (pair.t.parentElement !== parent) parent.append(pair.t, pair.b);
  return pair;
}

export function removeScrollFadeEdges(el: HTMLElement): void {
  const pair = edges.get(el);
  if (pair) { pair.t.remove(); pair.b.remove(); edges.delete(el); }
}

export function updateScrollFade(el: HTMLElement): void {
  const { top, bottom } = fadeEdges(el.scrollTop, el.scrollHeight, el.clientHeight);
  const value = [top ? 't' : '', bottom ? 'b' : ''].filter(Boolean).join(' ');
  if (el.dataset.fade !== value) el.dataset.fade = value;
  const pair = edgesOf(el);
  if (!pair) return;
  const shown = el.offsetParent !== null;   // a hidden screen shows no fade
  const footer = el.querySelector<HTMLElement>(FOOTER_SELECTOR);
  const foot = footer ? footer.offsetHeight : 0;
  const size = parseFloat(getComputedStyle(el).getPropertyValue('--fade-size')) || 22;
  const place = (d: HTMLElement, y: number) => {
    d.style.left = `${el.offsetLeft}px`; d.style.top = `${y}px`; d.style.width = `${el.clientWidth}px`; d.style.height = `${size}px`;
  };
  if (shown) { place(pair.t, el.offsetTop); place(pair.b, el.offsetTop + el.clientHeight - foot - size); }
  pair.t.toggleAttribute('data-on', shown && top);
  pair.b.toggleAttribute('data-on', shown && bottom);
  if (el.style.getPropertyValue('--fade-foot') !== `${foot}px`) el.style.setProperty('--fade-foot', `${foot}px`);
}

/** Keeps every scrolling area under `root` faded where content continues, including areas a screen renders later. Returns a disposer. */
export function installScrollFade(root: HTMLElement): () => void {
  const bound = new Set<HTMLElement>();
  const resize = new ResizeObserver(entries => entries.forEach(e => updateScrollFade(e.target as HTMLElement)));
  const refresh = () => {
    for (const el of root.querySelectorAll<HTMLElement>(SCROLL_FADE_SELECTOR)) {
      if (!bound.has(el)) { bound.add(el); resize.observe(el); }
      updateScrollFade(el);
    }
    for (const el of bound) if (!el.isConnected) { bound.delete(el); resize.unobserve(el); removeScrollFadeEdges(el); }
  };
  let queued = 0;
  const schedule = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; refresh(); }); };
  // `scroll` does not bubble, but it can be captured at the root.
  const onScroll = (e: Event) => { if (e.target instanceof HTMLElement && bound.has(e.target)) updateScrollFade(e.target); };
  root.addEventListener('scroll', onScroll, true);
  // A screen change or a re-render alters the content height without a scroll event.
  const mutations = new MutationObserver(schedule);
  mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  refresh();
  return () => {
    root.removeEventListener('scroll', onScroll, true);
    mutations.disconnect(); resize.disconnect(); cancelAnimationFrame(queued);
  };
}

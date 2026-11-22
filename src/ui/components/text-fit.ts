/** Opt-in marker for one-line labels capped by `max-width` whose translation may be too long for their box (#1338). The value names the
 *  property to shrink: empty for `font-size`, or a custom property such as `--ctl-font` that the children read. */
export const TEXT_FIT_SELECTOR = '[data-fit]';
const MIN_PX = 9, STEP_PX = 0.5;

/** Layout width in CSS px. The used `width` is exact and ignores transforms: an entrance animation that scales the menu
 *  put 0.02 px of noise into `getBoundingClientRect` (WebKit), and `offsetWidth`/`scrollWidth` round to whole pixels. */
const layoutWidth = (el: HTMLElement): number => parseFloat(getComputedStyle(el).width) || 0;

/** Width the label would take without its `max-width` cap. A label that fits has the same width either way, so comparing
 *  one element under two constraints needs no allowance for text-range noise. */
function naturalWidth(el: HTMLElement): number {
  const cap = el.style.maxWidth;
  el.style.maxWidth = 'none';
  const width = layoutWidth(el);
  el.style.maxWidth = cap;
  return width;
}

/** Shrinks a label capped by `max-width` in half-pixel steps until its content fits the capped box. A label that fits keeps
 *  the stylesheet size untouched. */
export function fitText(el: HTMLElement): void {
  const property = el.dataset.fit || 'font-size';
  el.style.removeProperty(property);
  const box = layoutWidth(el);
  if (box === 0 || naturalWidth(el) <= box + 0.01) return;
  const css = getComputedStyle(el);
  let size = parseFloat(property === 'font-size' ? css.fontSize : css.getPropertyValue(property));
  if (!Number.isFinite(size)) return;
  do {
    size = Math.max(MIN_PX, size - STEP_PX);
    el.style.setProperty(property, `${size}px`);
  } while (naturalWidth(el) > box + 0.01 && size > MIN_PX);
}

/** Keeps every `data-fit` label under `root` fitted when its text, its screen or its box changes. Returns a disposer. */
export function installTextFit(root: HTMLElement): () => void {
  const bound = new Map<HTMLElement, HTMLElement>();   // box (observed) → label
  const resize = new ResizeObserver(entries => entries.forEach(e => { const label = bound.get(e.target as HTMLElement); if (label) fitText(label); }));
  const refresh = () => {
    for (const label of root.querySelectorAll<HTMLElement>(TEXT_FIT_SELECTOR)) {
      // The box is the parent: a fitted label shrinks with its text, so only the parent tells when room grows again.
      const box = label.parentElement;
      // A re-render (innerHTML) puts a new label into the same box: the box then maps to the new label.
      if (box && bound.get(box) !== label) { if (!bound.has(box)) resize.observe(box); bound.set(box, label); }
      fitText(label);
    }
    for (const [box, label] of bound) if (!label.isConnected) { bound.delete(box); resize.unobserve(box); }
  };
  let queued = 0;
  const schedule = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; refresh(); }); };
  // A language switch or a re-render changes the text without resizing anything.
  const mutations = new MutationObserver(schedule);
  mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  // A fit measured with a fallback font is wrong once the web font arrives.
  document.fonts.addEventListener('loadingdone', schedule);
  refresh();
  return () => { mutations.disconnect(); resize.disconnect(); cancelAnimationFrame(queued); document.fonts.removeEventListener('loadingdone', schedule); };
}

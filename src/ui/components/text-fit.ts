/** Opt-in marker for one-line labels whose translation may be too long for their box (#1338). The value names the
 *  property to shrink: empty for `font-size`, or a custom property such as `--ctl-font` that the children read. */
export const TEXT_FIT_SELECTOR = '[data-fit]';
const MIN_PX = 9, STEP_PX = 0.5;

/** Shrinks the label in half-pixel steps until its content fits its box. A label that fits keeps the stylesheet size untouched. */
export function fitText(el: HTMLElement): void {
  const property = el.dataset.fit || 'font-size';
  el.style.removeProperty(property);
  const overflows = () => el.scrollWidth > el.clientWidth + 1;
  if (el.clientWidth === 0 || !overflows()) return;
  const css = getComputedStyle(el);
  let size = parseFloat(property === 'font-size' ? css.fontSize : css.getPropertyValue(property));
  if (!Number.isFinite(size)) return;
  while (overflows() && size > MIN_PX) {
    size = Math.max(MIN_PX, size - STEP_PX);
    el.style.setProperty(property, `${size}px`);
  }
}

/** Keeps every `data-fit` label under `root` fitted when its text, its screen or its box changes. Returns a disposer. */
export function installTextFit(root: HTMLElement): () => void {
  const bound = new Map<HTMLElement, HTMLElement>();   // box (observed) → label
  const resize = new ResizeObserver(entries => entries.forEach(e => { const label = bound.get(e.target as HTMLElement); if (label) fitText(label); }));
  const refresh = () => {
    for (const label of root.querySelectorAll<HTMLElement>(TEXT_FIT_SELECTOR)) {
      // The box is the parent: a fitted label shrinks with its text, so only the parent tells when room grows again.
      const box = label.parentElement;
      if (box && !bound.has(box)) { bound.set(box, label); resize.observe(box); }
      fitText(label);
    }
    for (const [box, label] of bound) if (!label.isConnected) { bound.delete(box); resize.unobserve(box); }
  };
  let queued = 0;
  const schedule = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; refresh(); }); };
  // A language switch or a re-render changes the text without resizing anything.
  const mutations = new MutationObserver(schedule);
  mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  refresh();
  return () => { mutations.disconnect(); resize.disconnect(); cancelAnimationFrame(queued); };
}

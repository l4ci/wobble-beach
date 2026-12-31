/** Opt-in marker for labels whose translation may be too long for their box (#1338): one-line labels capped by `max-width`, and labels
 *  clamped to a number of lines by `-webkit-line-clamp` (#1377). The value names the property to shrink: empty for `font-size`, or a custom
 *  property such as `--ctl-font` that the children read. `data-fit-min` raises the smallest size, in px at a 16px root; like the default
 *  floor it scales with the root font size (#1801), so a larger browser text size keeps fitted labels larger. Below it the label keeps its
 *  ellipsis. */
export const TEXT_FIT_SELECTOR = '[data-fit]';
const MIN_PX = 9, STEP_PX = 0.5;

/** Layout width in CSS px. The used `width` is exact and ignores transforms: an entrance animation that scales the menu
 *  put 0.02 px of noise into `getBoundingClientRect` (WebKit), and `offsetWidth`/`scrollWidth` round to whole pixels. */
const layoutWidth = (el: HTMLElement): number => parseFloat(getComputedStyle(el).width) || 0;

/** Root font size in CSS px: the shared control tokens are rem and the floor scales with it (#1801). */
const rootPx = (): number => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** A computed length in CSS px. An unregistered custom property such as `--ctl-font` keeps its specified unit, so rem is resolved here. */
const toPx = (value: string): number => parseFloat(value) * (value.trim().endsWith('rem') ? rootPx() : 1);

/** Width the label would take without its `max-width` cap. A label that fits has the same width either way, so comparing
 *  one element under two constraints needs no allowance for text-range noise. */
function naturalWidth(el: HTMLElement): number {
  const cap = el.style.maxWidth;
  el.style.maxWidth = 'none';
  const width = layoutWidth(el);
  el.style.maxWidth = cap;
  return width;
}

/** Shrinks a label in half-pixel steps until its content fits: a one-line label its capped box, a line-clamped label its lines.
 *  A label that fits keeps the stylesheet size untouched. */
export function fitText(el: HTMLElement): void {
  const property = el.dataset.fit || 'font-size';
  el.style.removeProperty(property);
  const box = layoutWidth(el);
  if (box === 0) return;
  const css = getComputedStyle(el);
  // A clamped label keeps its width and hides the lines past the clamp, so the overflow shows in its height; one long word runs out at the side.
  const overflows = css.webkitLineClamp !== 'none' ? () => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth : () => naturalWidth(el) > box + 0.01;
  if (!overflows()) return;
  const min = (Number(el.dataset.fitMin) || MIN_PX) * rootPx() / 16;
  let size = property === 'font-size' ? parseFloat(css.fontSize) : toPx(css.getPropertyValue(property));
  // A label whose own size does not follow the root can start at or below the scaled floor: it keeps its size and its ellipsis.
  if (!Number.isFinite(size) || size <= min) return;
  do {
    size = Math.max(min, size - STEP_PX);
    el.style.setProperty(property, `${size}px`);
  } while (overflows() && size > min);
}

/** Class that lets a name break inside a word: set only when the name does not fit its box in two lines. */
const BREAK = 'fit-break';
/** Class beside it when the text marks its own break points with soft hyphens: only those count then, not every syllable (#2866). */
const PARTS = 'fit-parts';
const NAME_LINES = 2;
/** The tile names of a grid have one size and at most two lines (#3078). A name whose longest word is wider than its box, or that would need a
 *  third line, may break inside a word. All labels are read together and written together, so a grid costs two layouts, not some per name. */
export function breakNames(labels: readonly HTMLElement[]): void {
  for (const el of labels) el.classList.remove(BREAK, PARTS);
  const long = labels.filter(el => {
    const css = getComputedStyle(el);
    return el.scrollWidth > el.clientWidth || Math.round(parseFloat(css.height) / parseFloat(css.lineHeight)) > NAME_LINES;
  });
  for (const el of long) { el.classList.add(BREAK); el.classList.toggle(PARTS, !!el.textContent?.includes('\u00ad')); }
}

/** Keeps every `data-fit` label under `root` fitted when its text, its screen or its box changes. Returns a disposer. */
export function installTextFit(root: HTMLElement): () => void {
  const bound = new Map<HTMLElement, Set<HTMLElement>>();   // box (observed) → its labels: a tile has a name and a tag
  const resize = new ResizeObserver(entries => entries.forEach(e => { bound.get(e.target as HTMLElement)?.forEach(fitText); }));
  const refresh = () => {
    if (root.classList.contains('hidden')) return;   // no box to fit; the class change that shows the root brings the next pass (#3160)
    for (const label of root.querySelectorAll<HTMLElement>(TEXT_FIT_SELECTOR)) {
      // The box is the parent: a fitted label shrinks with its text, so only the parent tells when room grows again.
      const box = label.parentElement;
      if (box) { let labels = bound.get(box); if (!labels) { bound.set(box, labels = new Set()); resize.observe(box); } labels.add(label); }
      fitText(label);
    }
    // A re-render (innerHTML) puts a new label into the same box; the old one goes.
    for (const [box, labels] of bound) {
      for (const label of labels) if (!label.isConnected || label.parentElement !== box) labels.delete(label);
      if (!labels.size) { bound.delete(box); resize.unobserve(box); }
    }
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

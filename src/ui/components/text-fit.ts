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
  // A clamped label keeps its width and hides the lines past the clamp, so the overflow shows in its height.
  const overflows = css.webkitLineClamp !== 'none' ? () => el.scrollHeight > el.clientHeight : () => naturalWidth(el) > box + 0.01;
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

/** Class that lets a name break inside a word: set only when a word is wider than its tile at the smallest size. */
const BREAK = 'fit-break';
/** Class beside it when the text marks its own break points with soft hyphens: only those count then, not every syllable (#2866). */
const PARTS = 'fit-parts';
/** Class on the container while each name is as wide as its longest word. */
const MEASURE = 'fit-words';
const NAME_MIN_PX = 12, NAME_LINES = 2;

/** Sizes the tile names of a grid (#2814): each name keeps the stylesheet size while its longest word fits `box(label)` and the name takes
 *  at most two lines; otherwise it shrinks in half-pixel steps, never under 12px (at a 16px root). A name that is still longer takes a third
 *  line, never an ellipsis. All labels are read together and written together, so a grid costs a few layouts, not some per name. */
export function fitNames(container: HTMLElement, labels: readonly HTMLElement[], box: (label: HTMLElement) => HTMLElement): void {
  for (const el of labels) { el.style.removeProperty('font-size'); el.classList.remove(BREAK, PARTS); }
  container.classList.add(MEASURE);
  const names = labels.map(el => {
    const base = parseFloat(getComputedStyle(el).fontSize);
    return { el, size: base, min: Math.min(base, NAME_MIN_PX * rootPx() / 16), ratio: layoutWidth(box(el)) / layoutWidth(el) };
  }).filter(n => n.ratio > 0 && Number.isFinite(n.ratio));   // a hidden tile has no width
  container.classList.remove(MEASURE);
  for (const n of names) {
    if (n.ratio >= 1) continue;
    const fits = Math.floor(n.size * n.ratio / STEP_PX) * STEP_PX;
    n.el.classList.toggle(BREAK, fits < n.min);
    n.el.classList.toggle(PARTS, fits < n.min && !!n.el.textContent?.includes('\u00ad'));
    n.size = Math.max(n.min, fits);
    n.el.style.fontSize = `${n.size}px`;
  }
  const tooLong = (n: typeof names[number]): boolean => {
    const css = getComputedStyle(n.el);
    return n.size > n.min && Math.round(parseFloat(css.height) / parseFloat(css.lineHeight)) > NAME_LINES;
  };
  for (let long = names.filter(tooLong); long.length; long = long.filter(tooLong)) {
    for (const n of long) { n.size = Math.max(n.min, n.size - STEP_PX); n.el.style.fontSize = `${n.size}px`; }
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

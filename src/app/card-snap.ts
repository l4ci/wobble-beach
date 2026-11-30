/**
 * Keeps a centred card on whole CSS pixels (#1762). Flex centring halves the free space, and the card's height follows its
 * content, so every edge inside it would anti-alias differently after each content change. The correction (under half a
 * pixel) goes into custom properties; the stylesheet decides which card applies them.
 */
export function attachCardSnap(menu: HTMLElement, cardwrap: HTMLElement): () => void {
  // From the layout sizes, not the card's own box: that one carries the opening animation and an earlier correction.
  function snap(): void {
    const outer = menu.getBoundingClientRect(), pad = getComputedStyle(menu), size = getComputedStyle(cardwrap);
    // Both engines lay out in steps of 1/64 px and drop the rest; without that the result is off by one step.
    const step = (v: number): number => Math.floor(v * 64) / 64;
    const centre = (start: number, length: number, before: string, after: string, own: string): number => {
      const a = step(parseFloat(before)), b = step(parseFloat(after));
      return start + a + step((step(length) - a - b - step(parseFloat(own))) / 2);
    };
    const x = centre(outer.left, outer.width, pad.paddingLeft, pad.paddingRight, size.width);
    const y = centre(outer.top, outer.height, pad.paddingTop, pad.paddingBottom, size.height);
    if (!Number.isFinite(x + y)) return;   // a card that is not displayed has no size
    cardwrap.style.setProperty('--card-snap-x', `${Math.round(x) - x}px`);
    cardwrap.style.setProperty('--card-snap-y', `${Math.round(y) - y}px`);
  }
  // Runs after layout and before paint, so the card never shows between two positions.
  const observer = new ResizeObserver(snap);
  observer.observe(menu);
  observer.observe(cardwrap, { box: 'border-box' });
  return () => observer.disconnect();
}

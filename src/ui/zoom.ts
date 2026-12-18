/**
 * The menu's CSS zoom at an element (#2584). A length written into `style` is multiplied by it; `getBoundingClientRect`,
 * `innerWidth` and pointer coordinates are in window pixels and are not. Code that places an element from a rect divides by this.
 * Outside `#menu` it is 1.
 */
export function menuZoom(el: Element): number {
  const menu = el.closest('#menu');
  return menu ? Number.parseFloat(getComputedStyle(menu).zoom) || 1 : 1;
}

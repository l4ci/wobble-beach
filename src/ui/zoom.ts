/**
 * The CSS zoom at an element inside `#menu` (#2584): the menu's zoom times every zoom between it and the element, such as the home
 * logo block and bottom rows, which zoom to `--home-k` (#2724). A length written into `style` is multiplied by it; `getBoundingClientRect`,
 * `innerWidth` and pointer coordinates are in window pixels and are not. Code that places an element from a rect divides by this.
 * Outside `#menu` it is 1.
 */
export function menuZoom(el: Element): number {
  let zoom = 1;
  for (let n: Element | null = el; n; n = n.parentElement) {
    zoom *= Number.parseFloat(getComputedStyle(n).zoom) || 1;
    if (n.id === 'menu') return zoom;
  }
  return 1;
}

import { cameraTransform, homeTarget, type HomeViewport, type WardrobeViewport } from '../game/camera';
import { screenMeta, type ScreenId } from '../config/screens';
import { homeBallPlacement, restingMenuBall, type MenuBallPlacement, type Rect } from '../render/menu-ball';

/** DOM boundary for scene geometry; rendering and camera math only receive numbers. */
export function createMenuSceneLayout(canvas: () => HTMLCanvasElement, changed: () => void) {
  let home: { width: number; height: number; x: number; placement: MenuBallPlacement } | undefined;
  let wardrobe: WardrobeViewport | undefined;
  let homeStage: HomeViewport | undefined;
  const observed = new WeakSet<Element>();
  // The canvas rect is read once per layout change; reading it every frame can force layout.
  let canvasRect: { el: HTMLCanvasElement; m: { width: number; height: number; left: number; top: number } } | undefined;
  const invalidate = () => { home = undefined; wardrobe = undefined; homeStage = undefined; canvasRect = undefined; };
  const canvasObserver = new ResizeObserver(() => { canvasRect = undefined; });
  let canvasObserved: HTMLCanvasElement | undefined;
  const observer = new ResizeObserver(() => { invalidate(); changed(); });
  const element = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && !observed.has(el)) { observed.add(el); observer.observe(el); }
    return el;
  };
  const metrics = () => {
    const el = canvas();
    if (canvasRect?.el === el) return canvasRect.m;
    if (canvasObserved !== el) { canvasObserver.disconnect(); canvasObserver.observe(el); canvasObserved = el; }
    const c = el.getBoundingClientRect();
    const m = { width: c.width, height: c.height, left: c.left, top: c.top };
    canvasRect = { el, m };
    return m;
  };
  const rect = (el: Element, origin: { left: number; top: number }): Rect => {
    const r = el.getBoundingClientRect();
    return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
  };
  /** Sample final layout synchronously and restore animation clocks before the browser can paint (enter/return animations must never move the stage). */
  const settled = <T,>(root: Element, read: () => T): T => {
    const animations = root.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().endTime !== Infinity);
    const clocks = animations.map(a => a.currentTime);
    animations.forEach(a => { a.currentTime = Number(a.effect!.getComputedTiming().endTime); });
    try { return read(); } finally { animations.forEach((a, i) => { a.currentTime = clocks[i]; }); }
  };
  /**
   * Cards hide the home chrome: unhide it for one synchronous read, restored before any paint. Every write wakes the
   * `hidden` observers (main-menu render, dialogs), so callers keep a probed read until invalidate(). Unmounted chrome is not probed.
   */
  const withHomeLayout = <T,>(read: () => T): { value: T; probed: boolean } => {
    const hosts = element('#m-step1 .home-nav') ? [element('#m-step1'), element('#m-brand')].filter((el): el is HTMLElement => !!el?.hidden) : [];
    if (!hosts.length) return { value: read(), probed: false };
    hosts.forEach(el => { el.hidden = false; });
    try { return { value: read(), probed: true }; } finally { hosts.forEach(el => { el.hidden = true; }); }
  };
  /** The free stage of the Lobby home: below the logo and the top bar, above the quick-play row (#1126). */
  function homeViewport(): HomeViewport {
    const m = metrics();
    if (homeStage?.width === m.width && homeStage.height === m.height) return homeStage;
    const brand = element('#m-brand .menu-brand'), quick = element('#m-step1 .home-quick'), root = element('#menu')!;
    const { value: rects, probed } = withHomeLayout(() => settled(root, () => ({ brand: brand && rect(brand, m), quick: quick && rect(quick, m) })));
    const top = Math.max(rects.brand && rects.brand.bottom > rects.brand.top ? rects.brand.bottom : 0, 0) + 4;
    const bottom = rects.quick && rects.quick.bottom > rects.quick.top ? rects.quick.top - 8 : m.height * 0.7;
    const stage: HomeViewport = { width: m.width, height: m.height, stage: { left: 0, top: Math.min(top, bottom - 80), right: m.width, bottom } };
    // A home not mounted yet can still lack chrome boxes: use the fallback once, never keep it.
    if (probed || (rects.quick && rects.quick.bottom > rects.quick.top)) homeStage = stage;
    return stage;
  }
  return {
    invalidate,
    home: homeViewport,
    wardrobe(): WardrobeViewport {
      const m = metrics();
      if (wardrobe?.width === m.width && wardrobe.height === m.height) return wardrobe;
      // The wardrobe is a bottom sheet (portrait) or a side panel (landscape) with its ribbon on the top edge (#1122);
      // the scene is the free area beside or above it, so a portrait figure must also clear the ribbon.
      // Gold and the rarity help stand above the figure (#1556): the scene starts below that header.
      const panel = element('#cardwrap')!, ribbon = element('.cardwrap > .ptitle')!, head = element('#m-inventory > .ov-head');
      const p = rect(panel, m), r = rect(ribbon, m), h = head && rect(head, m);
      const portrait = m.height > m.width;
      wardrobe = { width: m.width, height: m.height, scene: { left: 8, top: h && h.bottom > h.top ? h.bottom + 8 : 8,
        right: portrait ? m.width - 8 : p.left - 8, bottom: portrait ? Math.min(p.top, r.top) - 8 : m.height - 8 } };
      return wardrobe;
    },
    ball(screen: ScreenId, blobX: number): MenuBallPlacement {
      if (screenMeta(screen).ball === 'wardrobe') return restingMenuBall(blobX - 94);
      const m = metrics();
      if (home?.width === m.width && home.height === m.height && home.x === blobX) return home.placement;
      const { value, probed } = withHomeLayout(() => {
        const root = element('#menu')!;   // the brand lives outside #m-step1 so it can stay behind home-backed cards
        const obstacles = settled(root, () => ['#m-brand .menu-brand', '#m-step1 .home-top', '#m-step1 .home-rail', '#m-step1 .home-quick', '#m-step1 .home-nav'].flatMap(selector => {
          const el = element(selector);
          const r = el && rect(el, m);
          return r && r.right > r.left && r.bottom > r.top ? [r] : [];
        }));
        // The prop stands in the zoomed home view, next to the large wobble (#1126).
        const view = cameraTransform(m.width, m.height, homeTarget(blobX, homeViewport()));
        const placement = homeBallPlacement(m.width, m.height, blobX, obstacles, view);
        return { placement, complete: !!homeStage && element('#m-step1 .home-nav')!.getBoundingClientRect().height > 0 };
      });
      if (probed || value.complete) home = { width: m.width, height: m.height, x: blobX, placement: value.placement };   // a complete home layout, or the one probe of a hidden home
      return value.placement;
    },
  };
}

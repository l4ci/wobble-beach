import type { WardrobeViewport } from '../game/camera';
import { screenMeta, type ScreenId } from '../config/screens';
import { homeBallPlacement, restingMenuBall, type MenuBallPlacement, type Rect } from '../render/menu-ball';

/** DOM boundary for scene geometry; rendering and camera math only receive numbers. */
export function createMenuSceneLayout(canvas: () => HTMLCanvasElement, changed: () => void) {
  let home: { width: number; height: number; x: number; placement: MenuBallPlacement } | undefined;
  let wardrobe: WardrobeViewport | undefined;
  const observed = new WeakSet<Element>();
  // The canvas rect is read once per layout change; reading it every frame can force layout.
  let canvasRect: { el: HTMLCanvasElement; m: { width: number; height: number; left: number; top: number } } | undefined;
  const invalidate = () => { home = undefined; wardrobe = undefined; canvasRect = undefined; };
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
  return {
    invalidate,
    wardrobe(): WardrobeViewport {
      const m = metrics();
      if (wardrobe?.width === m.width && wardrobe.height === m.height) return wardrobe;
      // The wardrobe is a bottom sheet (portrait) or a side panel (landscape) with its ribbon on the top edge (#1122);
      // the scene is the free area beside or above it, so a portrait figure must also clear the ribbon.
      const panel = element('#cardwrap')!, ribbon = element('.cardwrap > .ptitle')!;
      const p = rect(panel, m), r = rect(ribbon, m);
      const portrait = m.height > m.width;
      wardrobe = { width: m.width, height: m.height, scene: { left: 8, top: 8,
        right: portrait ? m.width - 8 : p.left - 8, bottom: portrait ? Math.min(p.top, r.top) - 8 : m.height - 8 } };
      return wardrobe;
    },
    ball(screen: ScreenId, blobX: number): MenuBallPlacement {
      if (screenMeta(screen).ball === 'wardrobe') return restingMenuBall(blobX - 94);
      const m = metrics();
      if (home?.width === m.width && home.height === m.height && home.x === blobX) return home.placement;
      const root = element('#menu')!;   // the brand lives outside #m-step1 so it can stay behind home-backed cards
      // Sample final layout synchronously and restore animation clocks before the browser can paint.
      // Enter/return animations must never move the resting prop around the sand.
      const animations = root.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().endTime !== Infinity);
      const clocks = animations.map(a => a.currentTime);
      animations.forEach(a => { a.currentTime = Number(a.effect!.getComputedTiming().endTime); });
      const obstacles = ['.menu-brand', '.stack', '.dock', '.credlink', '.news-panel', '.news-icon'].flatMap(selector => {
        const el = element(selector === '.menu-brand' ? '#m-brand .menu-brand' : `#m-step1 ${selector}`);
        const r = el && rect(el, m);
        return r && r.right > r.left && r.bottom > r.top ? [r] : [];   // the panel or the icon is display:none on the other layout
      });
      animations.forEach((a, i) => { a.currentTime = clocks[i]; });
      const placement = homeBallPlacement(m.width, m.height, blobX, obstacles);
      home = { width: m.width, height: m.height, x: blobX, placement };
      return placement;
    },
  };
}

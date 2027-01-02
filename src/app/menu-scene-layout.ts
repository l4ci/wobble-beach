import { cameraTransform, homeTarget, HOME_BLOB_X, type HomeViewport, type WardrobeViewport } from '../game/camera';
import { needsRoomBeside } from '../ui/home-arrangement';
import { createCodeLoader } from '../ui/late-code';
import { screenMeta, type ScreenId } from '../config/screens';
import { signpostPlacement, umbrellaRects, type SignpostPlacement } from '../render/menu-signpost';
import { homeBallPlacement, restingMenuBall, type MenuBallPlacement, type Rect } from '../render/menu-ball';

/** Where the figure button lies on the canvas; `main-menu.ts` loads what the button does. */
const figurePlace = createCodeLoader(() => import('./home-figure'));

/** The wobble keeps at least this share of the size it has at menu factor 1; the logo block and the bottom rows give way before it shrinks more (#2584). */
export const WOBBLE_FLOOR = 0.9;
/**
 * The factor for the home logo block and bottom rows: the menu factor `k`, lowered until the free stage between them keeps the wobble at
 * `WOBBLE_FLOOR` of its size at factor 1. `brandBottom` and `quickBelow` (distance from the window's bottom edge to the quick row) are
 * measured at factor 1; both grow in proportion to the factor.
 */
export function homeScale(k: number, m: { width: number; height: number }, brandBottom: number, quickBelow: number): number {
  const wobble = (f: number): number => {
    const top = brandBottom * f + 4, bottom = m.height - quickBelow * f - 8;
    return homeTarget(HOME_BLOB_X, { width: m.width, height: m.height, stage: { left: 0, top: Math.min(top, bottom - 80), right: m.width, bottom } }).zoom;
  };
  const floor = WOBBLE_FLOOR * wobble(1);
  if (wobble(k) >= floor) return k;
  let lo = 1, hi = k;
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (wobble(mid) >= floor) lo = mid; else hi = mid; }
  return lo;
}

/** In a lower upright window the pulled-up wardrobe leaves 26px of beach (wardrobe-upright.css, `max-height:599px`), no room for a figure (#2934). */
const FIGURE_WINDOW = 600;

/** What the signpost (#3083) keeps clear of, beside the logo's letters. */
const SIGN_OBSTACLES = needsRoomBeside('sign');
interface SignRead { size: { width: number; height: number }; k: number; obstacles: Rect[] }

/** DOM boundary for scene geometry; rendering and camera math only receive numbers. */
/** `menuScale` is the menu's zoom factor (#2584); 1 for a window that keeps the phone-sized menu. */
export function createMenuSceneLayout(canvas: () => HTMLCanvasElement, changed: () => void, menuScale: () => number = () => 1) {
  let homeKPublished = false;
  let home: { width: number; height: number; x: number; open: boolean; placement: MenuBallPlacement } | undefined;
  let wardrobe: WardrobeViewport | undefined;
  let lowered: WardrobeViewport | undefined;   // the upright free area over the lowered sheet
  let homeStage: HomeViewport | undefined;
  let panelStage: HomeViewport | undefined;   // the part of it that the PLAY panel leaves (#3084)
  let sign: SignpostPlacement | null = null, signZoom = 1;
  // The styles hide a board or the event button before this code runs, and the browser then drops its focus: the last focused control is kept.
  let focused: Element | null = null;
  document.addEventListener('focusin', e => { focused = e.target as Element; });
  document.addEventListener('pointerdown', e => { if (!focused?.contains(e.target as Node)) focused = null; });   // a press beside it ends the focus on purpose
  const observed = new WeakSet<Element>();
  // The canvas rect is read once per layout change; reading it every frame can force layout.
  let canvasRect: { el: HTMLCanvasElement; m: { width: number; height: number; left: number; top: number } } | undefined;
  const invalidate = () => { home = undefined; wardrobe = undefined; homeStage = undefined; panelStage = undefined; canvasRect = undefined; };
  const canvasObserver = new ResizeObserver(() => { canvasRect = undefined; });
  let canvasObserved: HTMLCanvasElement | undefined;
  // `changed()` re-reads the home layout (it unhides the home chrome for a probe and may write `--home-k`): inside the callback WebKit reports
  // that as an uncaught "ResizeObserver loop" error (#2584). A task right after it, not a frame later, keeps the camera where the callback put it.
  let notify: number | undefined;
  const observer = new ResizeObserver(() => {
    notify ??= window.setTimeout(() => {
      notify = undefined;
      const before = panel() ? panelStage : homeStage, shown = element('#m-step1');
      invalidate();
      // On the shown home a window resize was already settled in the resize handler and the camera aimed: it moves again only for a layout that
      // really differs (the read needs no probe there). Behind a card, the screen camera decides in `changed()`.
      if (before && shown && !shown.hidden && JSON.stringify(before) === JSON.stringify(stage())) return;
      changed();
    }, 0);
  });
  const element = (selector: string) => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && !observed.has(el)) { observed.add(el); observer.observe(el); }
    return el;
  };
  /** The PLAY panel while it stands on the home screen. */
  const panel = () => element('#m-sub')?.hidden === false ? element('#m-sub .play-board') : null;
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
  /** The inner factor of the home for its own blocks and for the settings cog, which ends the home's icon row outside the menu (#3080). */
  const publishHomeK = (k: number | null): void => {
    for (const el of [document.querySelector<HTMLElement>('#menu'), document.querySelector<HTMLElement>('#app-controls')]) {
      if (k === null) el?.style.removeProperty('--home-k'); else el?.style.setProperty('--home-k', String(Math.round(k * 1000) / 1000));
    }
  };
  const boxed = (r?: Rect | null): r is Rect => !!r && r.right > r.left && r.bottom > r.top;
  /** The signpost's stylesheet size and what stands around it; null without a board or on a small window, where the styles hide it. */
  function readSign(root: HTMLElement, m: { left: number; top: number }): SignRead | null {
    const el = element('#m-sign'), box = el && rect(el, m);
    const others = SIGN_OBSTACLES.map(selector => element(selector));   // observed even while no signpost stands: one that goes can make room
    if (!boxed(box)) return null;
    const k = Number.parseFloat(root.style.getPropertyValue('--home-k')) || menuScale(), drawn = k * signZoom;
    // The logo's own blocks are as wide as the window; their letters are what the signpost must not cover.
    const letters = [...document.querySelectorAll('#m-brand .logo .w, #m-brand .menu-subtitle')].map(line => { const r = document.createRange(); r.selectNodeContents(line); return r.getBoundingClientRect(); })
      .map(r => ({ left: r.left - m.left, top: r.top - m.top, right: r.right - m.left, bottom: r.bottom - m.top }));
    return { size: { width: (box.right - box.left) / drawn, height: (box.bottom - box.top) / drawn }, k, obstacles: [...others.flatMap(o => o ? [rect(o, m)] : []), ...letters].filter(boxed) };
  }
  /** Puts the signpost on the beach, or takes it away and lets the event button show (`has-sign`, ui/home-arrangement.ts). */
  function placeSign(read: SignRead | null, stage: HomeViewport): void {
    const next = read && signpostPlacement(stage.width, cameraTransform(stage.width, stage.height, homeTarget(HOME_BLOB_X, stage)), HOME_BLOB_X, read.size, read.k, read.obstacles);
    const turned = !next !== !sign;
    sign = next;
    if (next && read) {
      const el = element('#m-sign')!;
      signZoom = next.scale / read.k;
      el.style.setProperty('--sign-zoom', String(signZoom));
      el.style.left = `${next.left / next.scale}px`; el.style.top = `${next.top / next.scale}px`;
    }
    if (!turned) return;
    // The event has one button at a time: focus on the one that goes moves to the other.
    const now = document.activeElement, active = !now || now === document.body ? focused : now, home = element('#m-step1')!;
    const moves = next ? active?.id === 'm-event' : !!active?.closest('#m-sign');
    home.classList.toggle('has-sign', !!next);
    if (!moves) return;
    const heir = element(next ? '#m-sign-event' : '#m-event');
    (heir && !heir.hidden ? heir : element('#m-playbig'))?.focus();
  }
  /** The bottom edges of all season flags that stand, also of those that had no room before. */
  function readFlags(m: { left: number; top: number }): number[] {
    const host = element('#m-step1 .week-flags'), room = host?.dataset.room;
    if (!host) return [];
    delete host.dataset.room;
    const bottoms = [...host.children].map(flag => rect(flag, m)).filter(boxed).map(r => r.bottom);
    if (room) host.dataset.room = room;
    return bottoms;
  }
  /** The lower season flags go where they would lie on the umbrella (#3309); the first one always stands. Says whether the number changed. */
  function fitFlags(bottoms: readonly number[], stage: HomeViewport): boolean {
    const host = element('#m-step1 .week-flags');
    if (!host || !bottoms.length) return false;
    const view = cameraTransform(stage.width, stage.height, homeTarget(HOME_BLOB_X, stage)), end = umbrellaRects(stage.width, view)[0].top;
    const fit = Math.max(1, bottoms.filter(bottom => bottom <= end).length), room = fit < bottoms.length ? String(fit) : undefined;
    if (host.dataset.room === room) return false;
    if (room) host.dataset.room = room; else delete host.dataset.room;
    return true;
  }
  /** The free stage of the Lobby home: below the logo and the top bar, above the box of the row with the event and Again, whose height does not depend on its buttons (#1126, #3080). */
  function homeViewport(): HomeViewport {
    const m = metrics();
    if (homeStage?.width === m.width && homeStage.height === m.height) return homeStage;
    const brand = element('#m-brand .menu-brand'), quick = element('#m-step1 .home-quick'), root = element('#menu')!;
    const read = () => withHomeLayout(() => settled(root, () => ({ brand: brand && rect(brand, m), quick: quick && rect(quick, m), flags: readFlags(m), sign: readSign(root, m) })));
    const k = menuScale();   // the rects are in window pixels, laid out `cur` times larger than at factor 1
    // A window back at factor 1 drops the inner factor before the read: the rects below are then the final ones, and the camera aims once.
    if (k <= 1 && homeKPublished) { publishHomeK(null); homeKPublished = false; }
    let { value: rects, probed } = read();
    if (k > 1 && boxed(rects.brand) && boxed(rects.quick)) {
      const cur = Number.parseFloat(root.style.getPropertyValue('--home-k')) || k;
      const fit = homeScale(k, m, rects.brand.bottom / cur, (m.height - rects.quick.top) / cur);
      if (Math.abs(fit - cur) > .005) {   // a settled factor changes nothing: no resize, no second read
        if (fit < k) { publishHomeK(fit); homeKPublished = true; }
        else { publishHomeK(null); homeKPublished = false; }
        ({ value: rects, probed } = read());
      }
    } else if (homeKPublished) { publishHomeK(null); homeKPublished = false; }
    const top = Math.max(boxed(rects.brand) ? rects.brand.bottom : 0, 0) + 4;
    const bottom = boxed(rects.quick) ? rects.quick.top - 8 : m.height * 0.7;
    const free: HomeViewport = { width: m.width, height: m.height, stage: { left: 0, top: Math.min(top, bottom - 80), right: m.width, bottom } };
    if (fitFlags(rects.flags, free)) ({ value: rects, probed } = read());   // the signpost may use the room of a flag that went
    placeSign(rects.sign, free);
    const figure = document.querySelector<HTMLElement>('#m-figure');
    if (figure) void figurePlace.use(m => m.placeFigure(figure, free, root, menuScale(), rects.quick));
    // A home not mounted yet can still lack chrome boxes: use the fallback once, never keep it.
    if (probed || (rects.quick && rects.quick.bottom > rects.quick.top)) homeStage = free;
    return free;
  }
  /**
   * The home stage, or what the open PLAY panel leaves of it (#3084): it ends at the panel's top edge, so the camera moves the wobble up. The
   * logo is hidden then. The stage is never higher than the home's own, so the wobble does not grow; in a low window it uses the height beside
   * the top row, whose controls stand at the sides.
   */
  function stage(): HomeViewport {
    const full = homeViewport(), board = panel();
    if (!board) return full;
    if (panelStage?.width === full.width && panelStage.height === full.height) return panelStage;
    const m = metrics(), row = element('#m-step1 .home-top');
    const { bottom, clear } = settled(element('#menu')!, () => ({ bottom: rect(board, m).top, clear: m.height > m.width && row ? rect(row, m).bottom + 4 : 4 }));
    const top = Math.max(clear, bottom - (full.stage.bottom - full.stage.top));
    return panelStage = { ...full, stage: { ...full.stage, top: Math.min(top, bottom - 80), bottom } };
  }
  function wardrobeViewport(): WardrobeViewport {
    const m = metrics();
    if (wardrobe?.width === m.width && wardrobe.height === m.height) return wardrobe;
    // The wardrobe is a bottom sheet (portrait) or a side panel (landscape) with its ribbon on the top edge (#1122);
    // the scene is the free area beside or above it.
    const panel = element('#cardwrap')!, p = rect(panel, m);
    // A square window is upright, as for `orientation:portrait` in the styles (#2934). The camera keeps 8px of its own at each side.
    if (m.height < m.width) return wardrobe = { width: m.width, height: m.height, scene: { left: 0, top: 8, right: p.left, bottom: m.height - 8 } };
    // Upright (#2934) the arrow stands on the sheet's edge, so the figure stands above the arrow. The camera keeps 8px of its own at each side,
    // which this free area does not need. A short phone's pulled-up sheet leaves no room for a figure: it covers the figure where it stood.
    const tall = !!element('#m-inventory')?.classList.contains('inv-tall'), pull = element('#inv-pull');
    if (tall && m.height < FIGURE_WINDOW && lowered?.width === m.width && lowered.height === m.height) return wardrobe = lowered;
    wardrobe = { width: m.width, height: m.height, scene: { left: -2, top: -4, right: m.width + 2, bottom: Math.max(pull ? rect(pull, m).top : p.top, 60) + 2 } };
    if (!tall && !panel.classList.contains('pulling')) lowered = wardrobe;
    return wardrobe;
  }
  return {
    invalidate,
    /**
     * Re-reads the home layout now and publishes `--home-k` for the new window. The resize handler calls it, outside any observer:
     * left to the ResizeObserver below, the same writes resize the observed boxes inside the callback, which WebKit reports as an uncaught
     * "ResizeObserver loop" error when the window shrinks with a card open (#2584).
     */
    settle(): void { invalidate(); homeViewport(); },
    home: stage,
    wardrobe: wardrobeViewport,
    ball(screen: ScreenId, blobX: number): MenuBallPlacement {
      if (screenMeta(screen).ball === 'wardrobe') return restingMenuBall(blobX - 94);
      const m = metrics(), open = panel() !== null;
      if (home?.width === m.width && home.height === m.height && home.x === blobX && home.open === open) return home.placement;
      // Under the open panel the home is in view without its logo: nothing to unhide.
      const probe = open ? <T,>(read: () => T) => ({ value: read(), probed: false }) : withHomeLayout;
      const { value, probed } = probe(() => {
        const free = stage();   // places the signpost, which the ball keeps clear of
        const root = element('#menu')!;   // the brand lives outside #m-step1 so it can stay behind home-backed cards
        const obstacles = settled(root, () => [open ? '#m-sub .play-board' : '#m-brand .menu-brand', '#m-step1 .home-top', '#m-step1 .home-rail', '#m-step1 .home-quick', '#m-step1 .home-nav'].flatMap(selector => {
          const el = element(selector);
          const r = el && rect(el, m);
          return boxed(r) ? [r] : [];
        }));
        if (sign && !open) obstacles.push(sign);   // hidden under the panel
        // The prop stands in the zoomed home view, next to the large wobble (#1126).
        const view = cameraTransform(m.width, m.height, homeTarget(blobX, free));
        const placement = homeBallPlacement(m.width, m.height, blobX, obstacles, view);
        return { placement, complete: !!homeStage && element('#m-step1 .home-nav')!.getBoundingClientRect().height > 0 };
      });
      if (probed || value.complete) home = { width: m.width, height: m.height, x: blobX, open, placement: value.placement };   // a complete home layout, or the one probe of a hidden home
      return value.placement;
    },
  };
}

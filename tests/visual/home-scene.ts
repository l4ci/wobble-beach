import type { Page } from '@playwright/test';
import { cameraTransform, homeTarget, HOME_BLOB_X } from '../../src/game/camera';
import { homeBallPlacement } from '../../src/render/menu-ball';

/** Mirrors `createMenuSceneLayout` in src/app/menu-scene-layout.ts: obstacle list, free home stage, home camera view and ball placement. */
export const HOME_OBSTACLES = ['#m-brand .menu-brand', '#m-step1 .home-top', '#m-step1 .home-rail', '#m-step1 .home-quick', '#m-step1 .home-nav', '#m-step1.has-sign #m-sign'];

export async function homeLayout(page: Page) {
  const dom = await page.evaluate(selectors => {
    const c = document.querySelector('#c')!.getBoundingClientRect();
    const rel = (el: Element | null) => {
      if (!el) return undefined;
      const r = el.getBoundingClientRect();
      return { left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top };
    };
    const rects = selectors.map(s => rel(document.querySelector(s)));
    return { width: c.width, height: c.height, rects };
  }, HOME_OBSTACLES);
  const obstacles = dom.rects.flatMap(r => r && r.right > r.left && r.bottom > r.top ? [r] : []);
  const brand = dom.rects[0], quick = dom.rects[3];
  const top = Math.max(brand && brand.bottom > brand.top ? brand.bottom : 0, 0) + 4;
  const bottom = quick && quick.bottom > quick.top ? quick.top - 8 : dom.height * 0.7;
  const viewport = { width: dom.width, height: dom.height, stage: { left: 0, top: Math.min(top, bottom - 80), right: dom.width, bottom } };
  const view = cameraTransform(dom.width, dom.height, homeTarget(HOME_BLOB_X, viewport));
  const placement = homeBallPlacement(dom.width, dom.height, HOME_BLOB_X, obstacles, view);
  return { width: dom.width, height: dom.height, obstacles, placement, view };
}

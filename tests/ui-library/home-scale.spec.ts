import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { uiScale } from '../../src/config/ui-scale';
import { COMPLETE_LANGS } from '../../src/i18n/registry';
import { homeTarget, HOME_BLOB_X } from '../../src/game/camera';
import { WOBBLE_FLOOR } from '../../src/app/menu-scene-layout';

// #2584 / #2613: on large windows the logo block (version line, logo, tagline) grows with the home factor of the game (`--home-k`, the menu factor
// lowered until the wobble keeps WOBBLE_FLOOR of its size), stays in the window and keeps clear of the home's controls. Runs in the ui-library config's chromium project: it reads layout from the frame.
const SIZES = [['large-1280', 1280, 800], ['large-1920', 1920, 1080], ['large-2560', 2560, 1440], ['large-3840', 3840, 2160]] as const;

async function brandFacts(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish();
    const union = (rects: DOMRect[]) => ({ x: Math.min(...rects.map(r => r.x)), y: Math.min(...rects.map(r => r.y)), r: Math.max(...rects.map(r => r.right)), b: Math.max(...rects.map(r => r.bottom)) });
    const text = (el: Element) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
    const glyphs = [...document.querySelectorAll('#m-brand .logo .L, #m-brand .logo-ball')].map(el => el.getBoundingClientRect());
    const logo = union(glyphs);
    const block = union([...glyphs, text(document.getElementById('m-version')!), text(document.getElementById('m-main-tagline')!)]);
    const controls = [...document.querySelectorAll('#m-step1 button, #m-step1 .pfpill-wrap, #m-step1 .event-chip')].map(el => el.getBoundingClientRect()).filter(r => r.width > 0);
    const clear = controls.every(r => r.x >= block.r || r.right <= block.x || r.y >= block.b || r.bottom <= block.y);
    const menu = document.getElementById('menu')!;
    return { zoom: parseFloat(getComputedStyle(menu).zoom), homeK: parseFloat(menu.style.getPropertyValue('--home-k')) || 0, logoWidth: logo.r - logo.x, logoHeight: logo.b - logo.y, block, clear, vw: innerWidth, vh: innerHeight };
  });
}

/** The home stage the camera aims at: below the logo block, above the quick row (the rule of menu-scene-layout.ts), in window pixels. */
const stageZoom = (rects: { brandBottom: number; quickTop: number }, width: number, height: number): number => {
  const top = rects.brandBottom + 4, bottom = rects.quickTop - 8;
  return homeTarget(HOME_BLOB_X, { width, height, stage: { left: 0, top: Math.min(top, bottom - 80), right: width, bottom } }).zoom;
};
const readRects = (page: import('@playwright/test').Page, homeK?: number) => page.evaluate(k => {
  const menu = document.getElementById('menu')!, before = menu.style.getPropertyValue('--home-k');
  if (k !== undefined) menu.style.setProperty('--home-k', String(k));
  const out = { brandBottom: document.querySelector('#m-brand .menu-brand')!.getBoundingClientRect().bottom, quickTop: document.querySelector('#m-step1 .home-quick')!.getBoundingClientRect().top };
  if (k !== undefined) { if (before) menu.style.setProperty('--home-k', before); else menu.style.removeProperty('--home-k'); }
  return out;
}, homeK);

test('the logo block grows with the home factor and stays clear on large windows', async ({ page }) => {
  let base: { logoWidth: number; logoHeight: number } | null = null;
  let previous = 0, previousK = 1;
  for (const [state, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'home-large', state);
    const facts = await brandFacts(page);
    const k = uiScale(width, height);
    expect(facts.zoom, `${state} factor`).toBeCloseTo(k, 2);
    // The frame settles the layout like the game: the inner factor is the menu factor, or lower where the wobble would shrink.
    const hk = facts.homeK || k;
    expect(hk, `${state} home factor`).toBeLessThanOrEqual(k + 1e-6);
    expect(hk, `${state} home factor`).toBeGreaterThanOrEqual(1);
    base ??= { logoWidth: facts.logoWidth / hk, logoHeight: facts.logoHeight / hk };
    // The wordmark keeps its proportions: its size divided by the home factor is the same at every window size.
    expect(facts.logoWidth / hk, `${state} logo width`).toBeCloseTo(base.logoWidth, -1);
    expect(facts.logoHeight / hk, `${state} logo height`).toBeCloseTo(base.logoHeight, -1);
    if (hk > previousK + 1e-6) expect(facts.logoWidth, `${state} logo grows`).toBeGreaterThan(previous);
    previous = facts.logoWidth; previousK = hk;
    expect(facts.block.x, state).toBeGreaterThanOrEqual(0);
    expect(facts.block.y, state).toBeGreaterThanOrEqual(0);
    expect(facts.block.r, state).toBeLessThanOrEqual(width);
    expect(facts.block.b, state).toBeLessThanOrEqual(height);
    expect(facts.clear, `${state} clear of the home controls`).toBe(true);
  }
});

test('the wobble keeps its share of the factor 1 size at every large window, and one resize settles once', async ({ page }) => {
  for (const [state, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'home-large', state);
    await brandFacts(page);   // finishes the entrance animations
    const k = uiScale(width, height);
    // The factor 1 layout is measured, not derived: the home factor is set to 1 for one read.
    const reference = stageZoom(await readRects(page, 1), width, height);
    const share = stageZoom(await readRects(page), width, height) / reference;
    test.info().annotations.push({ type: 'wobble share', description: `${state}: k ${k}, home ${(await brandFacts(page)).homeK || k}, share ${share.toFixed(4)}` });
    expect(share, `${state} wobble share`).toBeGreaterThanOrEqual(WOBBLE_FLOOR - 0.005);
    // A resize event settles the layout again: it keeps the factor it had.
    const before = (await brandFacts(page)).homeK;
    await page.evaluate(() => dispatchEvent(new Event('resize')));
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect((await brandFacts(page)).homeK, `${state} home factor after a second settle`).toBeCloseTo(before, 2);
  }
});

// #2613 AC-6: the tagline in each complete language fits the window and wraps no more than at factor 1 (960x600, today's layout) at three large sizes.
test('the tagline of every language fits and wraps as at factor 1', async ({ page }) => {
  const taglineFacts = () => page.evaluate(async () => {
    await document.fonts.ready;
    const el = document.getElementById('m-main-tagline')!, range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter(r => r.width > 0);
    const lines = new Set(rects.map(r => Math.round(r.top))).size;
    const box = range.getBoundingClientRect();
    return { lines, left: box.left, right: box.right, vw: innerWidth };
  });
  for (const lang of COMPLETE_LANGS) {
    await page.setViewportSize({ width: 960, height: 600 });
    await openVerifiedFrame(page, 'home-large', 'large-1280', 'noon', { locale: lang });
    const today = await taglineFacts();
    for (const [state, width, height] of SIZES.slice(0, 3)) {
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, 'home-large', state, 'noon', { locale: lang });
      const facts = await taglineFacts();
      expect(facts.left, `${lang} ${state} tagline left`).toBeGreaterThanOrEqual(0);
      expect(facts.right, `${lang} ${state} tagline right`).toBeLessThanOrEqual(width);
      expect(facts.lines, `${lang} ${state} tagline lines (factor 1: ${today.lines})`).toBeLessThanOrEqual(today.lines);
    }
  }
});

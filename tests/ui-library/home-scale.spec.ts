import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { uiScale } from '../../src/config/ui-scale';

// #2584 / #2613: on large windows the logo block (version line, logo, tagline) grows with the menu factor, stays in the window
// and keeps clear of the home's controls. Runs in the ui-library config's chromium project: it reads layout from the frame.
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
    return { zoom: parseFloat(getComputedStyle(document.getElementById('menu')!).zoom), logoWidth: logo.r - logo.x, logoHeight: logo.b - logo.y, block, clear, vw: innerWidth, vh: innerHeight };
  });
}

test('the logo block grows with the menu factor and stays clear on large windows', async ({ page }) => {
  let base: { logoWidth: number; logoHeight: number } | null = null;
  let previous = 0, previousK = 1;
  for (const [state, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'home-large', state);
    const facts = await brandFacts(page);
    const k = uiScale(width, height);
    expect(facts.zoom, `${state} factor`).toBeCloseTo(k, 2);
    base ??= { logoWidth: facts.logoWidth / k, logoHeight: facts.logoHeight / k };
    // The wordmark keeps its proportions: unzoomed size is the same at every window size.
    expect(facts.logoWidth / k, `${state} logo width`).toBeCloseTo(base.logoWidth, -1);
    expect(facts.logoHeight / k, `${state} logo height`).toBeCloseTo(base.logoHeight, -1);
    // The factor stops at its cap from 2560x1440 up, so there the block stays as it is.
    if (k > previousK) expect(facts.logoWidth, `${state} logo grows`).toBeGreaterThan(previous);
    else expect(facts.logoWidth, `${state} logo keeps its size at the capped factor`).toBeGreaterThanOrEqual(previous - 1);
    previous = facts.logoWidth; previousK = k;
    expect(facts.block.x, state).toBeGreaterThanOrEqual(0);
    expect(facts.block.y, state).toBeGreaterThanOrEqual(0);
    expect(facts.block.r, state).toBeLessThanOrEqual(width);
    expect(facts.block.b, state).toBeLessThanOrEqual(height);
    expect(facts.clear, `${state} clear of the home controls`).toBe(true);
  }
});

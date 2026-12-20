import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { menuScale } from './scale';

// Overlay shell polish (#1234): the close X, the default bottom padding, the footer divider spacing and the help tooltip.
// Geometry read from the production CSS in the library frame; chromium only (pixel parity across engines is the compare scenarios' job).
async function open(page: Page, id: string, viewport: string): Promise<FrameLocator> {
  return navigateCase(page, id, { query: `&verify=off&viewport=${viewport}` });
}

// The X is drawn in ink inside a white disc with an ink ring. Its optical centre is the centroid of the ink pixels inside the ring.
for (const id of ['credits', 'profile-settings', 'news']) {
  test(`${id}: the close X glyph sits centred in its circle`, async ({ page }) => {
    const frame = await open(page, id, '1280x800');
    const x = frame.locator('#cardwrap .cv:not([hidden]) > .pclose');
    await x.evaluate(el => { el.style.transition = 'none'; });
    const png = PNG.sync.read(await x.screenshot());
    const cx = png.width / 2, cy = png.height / 2;
    let n = 0, sx = 0, sy = 0;
    for (let py = 0; py < png.height; py++) for (let px = 0; px < png.width; px++) {
      if (Math.hypot(px + 0.5 - cx, py + 0.5 - cy) > 11) continue;   // inside the 3px ring of the 32px disc
      const i = (py * png.width + px) * 4, ink = 1 - (png.data[i]! + png.data[i + 1]! + png.data[i + 2]!) / 765;
      n += ink; sx += ink * (px + 0.5); sy += ink * (py + 0.5);
    }
    expect(n, 'the X is drawn').toBeGreaterThan(20);
    const offset = [Math.round((sx / n - cx) * 10) / 10, Math.round((sy / n - cy) * 10) / 10];
    expect(Math.abs(offset[0]!), `horizontal offset ${offset[0]}px`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(offset[1]!), `vertical offset ${offset[1]}px`).toBeLessThanOrEqual(0.5);
  });
}

/** Gap between the lowest visible control or text of the open card and the bottom of its body, scrolled to the end. */
async function bottomGap(frame: FrameLocator): Promise<number> {
  return frame.locator('#cardwrap .cv:not([hidden])').evaluate(async cv => {
    cv.scrollTop = cv.scrollHeight; await new Promise(requestAnimationFrame);
    const skip = '.pclose, .scroll-fade-edge, .helppanel, [hidden]';
    const parts = [...cv.querySelectorAll<HTMLElement>('*')].filter(el => !el.closest(skip)
      && (el.children.length === 0 || el.matches('button, input, select, [role=combobox]')) && el.getClientRects().length > 0);
    const lowest = Math.max(...parts.map(el => el.getBoundingClientRect().bottom));
    return Math.round(cv.getBoundingClientRect().bottom - lowest);
  });
}

// Seen in the maintainer's screenshots: the Sound tab, the quest footnote and the onboarding login button touched the bottom edge.
const PADDED: Array<[string, string, string | null]> = [
  ['settings-default', '1280x800', '#settings-tab-sound'], ['quests-countdown-daily', '1280x800', null], ['onboarding', '1280x800', null],
  ['credits', '844x400', null], ['news', '1280x800', null], ['profile-settings', '1280x800', null],
];
for (const [id, viewport, tab] of PADDED) {
  test(`${id}${tab ? ` ${tab}` : ''}: the last row keeps the default bottom padding at ${viewport}`, async ({ page }) => {
    const frame = await open(page, id, viewport);
    if (tab) await frame.locator(tab).click();
    expect(await bottomGap(frame)).toBeGreaterThanOrEqual(16);
  });
}

test('news: Older and Newer keep their distance from the dashed divider above them', async ({ page }) => {
  const frame = await open(page, 'news', '1280x800');
  const gap = await frame.locator('#m-news > .actions').evaluate(footer => {
    const top = footer.getBoundingClientRect().top + parseFloat(getComputedStyle(footer).borderTopWidth);
    return Math.round(Math.min(...[...footer.querySelectorAll('button')].map(b => b.getBoundingClientRect().top)) - top);
  });
  expect(gap).toBeGreaterThanOrEqual(10);
});

// Settings → General → Purist mode: the tooltip opened below the "?" inside the scrolling card, was cut off and gave the card a scrollbar.
for (const viewport of ['1280x800', '844x390']) {
  test(`settings: the Purist help tooltip is not clipped and adds no scrollbar at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'settings-default', viewport);
    const k = await menuScale(frame);
    const facts = await frame.locator('#m-settings').evaluate(async (cv, k) => {
      const before = cv.scrollHeight - cv.clientHeight;
      cv.querySelector<HTMLButtonElement>('#h-purist .helpbtn')!.click();
      await new Promise(requestAnimationFrame);
      const panel = cv.querySelector<HTMLElement>('#h-purist .helppanel')!, r = panel.getBoundingClientRect();
      // Every corner of the panel is the topmost element there: nothing clips or covers it. The probe sits 4 menu px inside
      // the corner (window px: 4 * k), as the 12 menu px corner radius scales with the menu too (at k 1.2 a fixed 4 px lands outside the arc).
      const d = 4 * k;
      const corners = [[r.left + d, r.top + d], [r.right - d, r.top + d], [r.left + d, r.bottom - d], [r.right - d, r.bottom - d]] as const;
      const shown = corners.every(([x, y]) => panel.contains(document.elementFromPoint(x, y)));
      return { open: !panel.hidden, shown, inView: r.top >= 0 && r.bottom <= innerHeight, overflowGrew: cv.scrollHeight - cv.clientHeight > before };
    }, k);
    expect(facts.open).toBe(true);
    expect(facts.inView, 'inside the viewport').toBe(true);
    expect(facts.shown, 'not clipped by the card').toBe(true);
    expect(facts.overflowGrew, 'opening the tooltip adds no scroll range').toBe(false);
  });
}

// The wardrobe header stays outside its scrolling item grid at every viewport.
for (const viewport of ['500x900', '844x390']) test(`wardrobe rarity help stays attached while the grid scrolls at ${viewport}`, async ({ page }) => {
  const frame = await open(page, 'wardrobe-rarity-help', viewport);
  const facts = await frame.locator('#inv-grid').evaluate(async grid => {
    const panel = document.querySelector<HTMLElement>('#inv-rarity-help .helppanel')!;
    const button = document.querySelector<HTMLElement>('#inv-rarity-help .helpbtn')!;
    const before = button.getBoundingClientRect().top;
    grid.scrollTop = grid.scrollHeight;
    await new Promise(requestAnimationFrame);
    return { scrolled: grid.scrollTop > 0, open: !panel.hidden, before, after: button.getBoundingClientRect().top };
  });
  expect(facts.scrolled).toBe(true);
  expect(facts.open).toBe(true);
  expect(facts.after).toBe(facts.before);
});

import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

// Overlay shell polish (#1234): the close X, the default bottom padding, the footer divider spacing and the help tooltip.
// Geometry read from the production CSS in the library frame; chromium only (pixel parity across engines is the compare scenarios' job).
async function open(page: Page, id: string, viewport: string): Promise<FrameLocator> {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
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
    const facts = await frame.locator('#m-settings').evaluate(async cv => {
      const before = cv.scrollHeight - cv.clientHeight;
      cv.querySelector<HTMLButtonElement>('#h-purist .helpbtn')!.click();
      await new Promise(requestAnimationFrame);
      const panel = cv.querySelector<HTMLElement>('#h-purist .helppanel')!, r = panel.getBoundingClientRect();
      // Every corner of the panel is the topmost element there: nothing clips or covers it.
      const corners = [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]] as const;
      const shown = corners.every(([x, y]) => panel.contains(document.elementFromPoint(x, y)));
      return { open: !panel.hidden, shown, inView: r.top >= 0 && r.bottom <= innerHeight, overflowGrew: cv.scrollHeight - cv.clientHeight > before };
    });
    expect(facts.open).toBe(true);
    expect(facts.inView, 'inside the viewport').toBe(true);
    expect(facts.shown, 'not clipped by the card').toBe(true);
    expect(facts.overflowGrew, 'opening the tooltip adds no scroll range').toBe(false);
  });
}

// The floating tooltip is not inside the scrolling card any more, so it follows its row on scroll and closes once the row has left the card.
// Up to 560px the shop's header row (#1238) is the card's first line and scrolls with it; wider, it sits on the ribbon (next test).
test('shop: the open rarity help follows the card scroll and closes when its row leaves the card', async ({ page }) => {
  const frame = await open(page, 'shop-rarity-help', '500x900');
  const facts = await frame.locator('#m-shop').evaluate(async cv => {
    const panel = cv.querySelector<HTMLElement>('#shop-rarity-help .helppanel')!, btn = cv.querySelector<HTMLButtonElement>('#shop-rarity-help .helpbtn')!;
    const frame = async (top: number) => { cv.scrollTop = top; await new Promise(requestAnimationFrame); return panel.getBoundingClientRect().top; };
    await frame(0);
    if (panel.hidden) btn.click();   // the case scrolls to the selected tile after opening it
    const top0 = await frame(0), top1 = await frame(20), openAfterSmall = !panel.hidden;
    await frame(cv.scrollHeight);
    const rowGone = btn.getBoundingClientRect().bottom <= cv.getBoundingClientRect().top;
    return { moved: top0 - top1, openAfterSmall, rowGone, openAtEnd: !panel.hidden };
  });
  expect(facts.openAfterSmall).toBe(true);
  expect(Math.round(facts.moved), 'the tooltip moves with its row').toBe(20);
  expect(facts.rowGone, 'the card scrolls far enough to hide the help row').toBe(true);
  expect(facts.openAtEnd, 'closed once the row left the card').toBe(false);
});

// Wider than 560px the header row sits on the ribbon, outside the scrolling card (#1238): scrolling the grid neither moves nor closes the open help.
test('shop: the open rarity help on the ribbon stays open and attached while the grid scrolls', async ({ page }) => {
  const frame = await open(page, 'shop-rarity-help', '844x390');
  const facts = await frame.locator('#m-shop').evaluate(async cv => {
    const panel = cv.querySelector<HTMLElement>('#shop-rarity-help .helppanel')!, btn = cv.querySelector<HTMLButtonElement>('#shop-rarity-help .helpbtn')!;
    const at = async (top: number) => {
      cv.scrollTop = top; await new Promise(requestAnimationFrame);
      return { open: !panel.hidden, gap: Math.round(panel.getBoundingClientRect().top - btn.getBoundingClientRect().bottom), btn: btn.getBoundingClientRect().top };
    };
    await at(0);
    if (panel.hidden) btn.click();   // the case scrolls to the selected tile after opening it
    const start = await at(0), small = await at(20), end = await at(cv.scrollHeight);
    return { start, small, end, scrolled: cv.scrollTop > 20, outside: btn.getBoundingClientRect().bottom <= cv.getBoundingClientRect().top };
  });
  expect(facts.outside, 'the help row sits above the scrolling card').toBe(true);
  expect(facts.scrolled, 'the grid scrolls').toBe(true);
  for (const k of ['start', 'small', 'end'] as const) {
    expect(facts[k].open, `open at ${k}`).toBe(true);
    expect(facts[k].btn, `the trigger does not move at ${k}`).toBe(facts.start.btn);
    expect(facts[k].gap, `the panel stays under its trigger at ${k}`).toBeGreaterThanOrEqual(0);
    expect(facts[k].gap, `the panel stays under its trigger at ${k}`).toBeLessThanOrEqual(12);
  }
});

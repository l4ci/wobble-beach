import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2586: the QR code of the room link and of the invite link sits next to the code, the link, Copy and Share on a small phone in
 * landscape, is drawn with modules a camera reads, keeps its colours, and the link goes nowhere.
 */
const PHONES = [{ width: 568, height: 320 }, { width: 667, height: 375 }, { width: 390, height: 844 }] as const;
/** Smallest drawn module a phone camera reads at arm's length (CSS px). */
const MIN_MODULE_PX = 3;

type Box = { id: string; left: number; top: number; right: number; bottom: number };

/** Scrolls each control into view; its centre must then be the control itself (not covered by the sticky foot or another element). */
async function reachable(page: Page, ids: string[]): Promise<void> {
  for (const id of ids) {
    await page.locator(id).scrollIntoViewIfNeeded();
    const hit = await page.locator(id).evaluate(el => {
      const r = el.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { inViewport: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, topmost: !!top && (top === el || el.contains(top)) };
    });
    expect(hit, `${id} is in view and not covered`).toEqual({ inViewport: true, topmost: true });
  }
}

const boxes = (page: Page, ids: string[]): Promise<Box[]> => page.evaluate(list => list.map(id => {
  const r = document.querySelector(id)!.getBoundingClientRect();
  return { id, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}), ids);

function expectNoOverlap(list: Box[]): void {
  for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) {
    const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    expect(overlap, `${a.id} and ${b.id} do not overlap`).toBe(false);
  }
}

/** Drawn pixels per module of the symbol, from the live box (its 3 px border is not part of the modules). */
const modulePx = (page: Page, svg: string): Promise<number> => page.locator(svg).evaluate(el => {
  const n = Number(el.getAttribute('viewBox')!.split(' ')[2]);
  return (el.getBoundingClientRect().width - 6) / n;
});

for (const phone of PHONES) {
  test(`2586 room board ${phone.width}x${phone.height}: code, link, Copy, Share and the QR code are all in reach, side by side or stacked without overlap`, async ({ page }) => {
    await page.setViewportSize(phone);
    await openVerifiedFrame(page, 'online-status-views', 'host-waiting');
    const list = await boxes(page, ['#os-code', '#os-url-box', '#os-copy', '#os-qr svg']);
    expectNoOverlap(list);
    await reachable(page, ['#os-code', '#os-url-box', '#os-copy', '#os-share', '#os-qr']);
    expect(await modulePx(page, '#os-qr svg')).toBeGreaterThanOrEqual(MIN_MODULE_PX);
    // A phone in landscape puts the QR code beside the code and the link; the stacked layout is for the tall screen.
    if (phone.height < 500) expect(list[3].left).toBeGreaterThanOrEqual(Math.max(list[0].right, list[1].right) - 1);
  });
}

for (const phone of PHONES) {
  test(`2586 3180 invite tab ${phone.width}x${phone.height}: link, Copy and the QR code button are in reach, the code opens in a popup`, async ({ page }) => {
    await page.setViewportSize(phone);
    await openVerifiedFrame(page, 'friends', 'invite-phone');
    await expect(page.locator('#fr-ref-qr svg')).toBeHidden();
    expectNoOverlap(await boxes(page, ['#fr-ref-url-box', '#fr-ref-copy', '#fr-ref-qr-open']));
    await reachable(page, ['#fr-ref-url-box', '#fr-ref-copy', '#fr-ref-qr-open']);
    await page.locator('#fr-ref-qr-open').click();
    await reachable(page, ['#fr-ref-qr', '#fr-ref-pop-close']);
    expect(await modulePx(page, '#fr-ref-qr svg')).toBeGreaterThanOrEqual(MIN_MODULE_PX);
  });
}

test('2586 the QR code is black on white with a quiet zone, whatever the daytime', async ({ page }) => {
  for (const daytime of ['noon', 'night'] as const) {
    await openVerifiedFrame(page, 'qr-code', 'short-link', daytime);
    const look = await page.locator('.qr svg').evaluate(svg => {
      const quiet = 4, n = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
      const dark = [...svg.querySelectorAll('path')].map(p => getComputedStyle(p).fill);
      const field = getComputedStyle(svg.querySelector('rect')!).fill;
      // Every drawn module (path run) starts inside the symbol, never in the quiet zone.
      const runs = [...svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)].map(m => [Number(m[1]), Number(m[2]), Number(m[3])]);
      return { dark, field, inside: runs.every(([x, y, w]) => x >= quiet && y >= quiet && x + w <= n - quiet && y < n - quiet), label: svg.getAttribute('aria-label') };
    });
    expect(look).toMatchObject({ dark: ['rgb(0, 0, 0)'], field: 'rgb(255, 255, 255)', inside: true });
    expect(look.label).toBeTruthy();
  }
});

test('2586 the long link draws a bigger symbol that still has whole modules of at least 3 px', async ({ page }) => {
  await openVerifiedFrame(page, 'qr-code', 'long-link');
  // Version 6 (41 modules) plus the quiet zone; the room link of the game is version 3 (29 + 8).
  expect(await page.locator('.qr svg').getAttribute('viewBox')).toBe('0 0 49 49');
  expect(await modulePx(page, '.qr svg')).toBeGreaterThanOrEqual(MIN_MODULE_PX);
});

test('2586 showing the QR code sends no request to another origin', async ({ page }) => {
  const origins = new Set<string>();
  page.on('request', request => { if (!/^(data|blob):/.test(request.url())) origins.add(new URL(request.url()).origin); });
  await openVerifiedFrame(page, 'online-status-views', 'host-waiting');
  await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
  await openVerifiedFrame(page, 'qr-code', 'long-link');
  expect([...origins]).toEqual([new URL(page.url()).origin]);
});

import { expectPx } from './menu-scale';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { focusMark } from '../support/focus-mark';

/**
 * #1126 / #1096: the Lobby home fits every size without scrolling, cut-off entries or overlap.
 * 844x390 and 740x360 are phones in landscape (the main-menu line of #1096); 320x568 has no mockup, so the
 * layout is only held to the same rules there: every control inside the screen, none over another.
 */
const SIZES = [
  { name: 'portrait 390x844', width: 390, height: 844 },
  { name: 'landscape 844x390', width: 844, height: 390 },
  { name: 'landscape 740x360', width: 740, height: 360 },
  { name: 'landscape 640x360', width: 640, height: 360 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
  { name: 'narrow 320x568', width: 320, height: 568 },
];
/** Every control of the home, in reading order. */
/**
 * #1962/#1968: the UTC weekend bonus adds a small badge above the event chip on Saturday and Sunday. Every case pins the clock:
 * a Thursday without the badge, a Sunday of the same event week with it.
 */
const WEEKDAY = Date.parse('2026-11-19T12:00:00Z'), WEEKEND = Date.parse('2026-11-22T12:00:00Z');
const CLOCKS = [{ label: '', weekend: false }, { label: ' with the weekend bonus', weekend: true }];
const CONTROLS = ['#m-profile1', '#m-gold', '#m-news-icon', '#m-replays1', '[data-quick="bot"]', '#m-event', '[data-quick="online"]', '#m-inv1', '#m-playbig', '#m-quests', '#m-ach1', '#settings-button'];

async function openHome(page: Page, width: number, height: number, history: boolean | 'reverse' = false, weekend = false): Promise<void> {
  await page.clock.setFixedTime(weekend ? WEEKEND : WEEKDAY);
  await seedPage(page, { preset: PRESETS.playerGold }, ({ history }) => {
    if (history) {
      const st = JSON.parse(localStorage.getItem('bv.settings')!);
      Object.assign(st, history === 'reverse' ? { lastPlayedMode: 'online', playCounts: { bot: 12, online: 3 } } : { lastPlayedMode: 'tournament', playCounts: { tournament: 5, '2p': 12, online: 3, bots: 2, bot: 1, event: 8 } });
      localStorage.setItem('bv.settings', JSON.stringify(st));
    }
  }, { history });
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#m-playbig')).toBeVisible();
  await expect(page.locator('#m-step1 .weekend-bonus'), 'the pinned clock decides the weekend badge').toHaveCount(weekend ? 1 : 0);
}

test('home #1096: landscape entries shrink from the unchanged portrait sizes @desktop @mobile', async ({ page }) => {
  const selectors = ['#m-inv1', '#m-quests', '#m-ach1', '#m-playbig', '[data-quick="bot"]', '#m-event', '[data-quick="online"]'];
  const measure = () => page.evaluate(selectors => {
    const boxes = selectors.map(selector => document.querySelector(selector)!.getBoundingClientRect());
    const entriesHeight = Math.max(...boxes.map(b => b.bottom)) - Math.min(...boxes.map(b => b.top));
    return { heights: boxes.map(b => b.height), entriesHeight, entriesShare: entriesHeight / innerHeight };
  }, selectors);
  await openHome(page, 390, 844);
  const portrait = await measure();
  expect(portrait.heights, 'portrait retains the Lobby home sizes').toEqual([58, 58, 58, 78, 40, 40, 40]);
  for (const [width, height] of [[844, 390], [740, 360], [640, 360]]) {
    await openHome(page, width, height);
    const landscape = await measure();
    console.log('HOME #1096', JSON.stringify({ width, height, portrait, landscape }));
    for (const [i, selector] of selectors.entries()) {
      expect(landscape.heights[i], `${selector} shrinks at ${width}x${height}`).toBeLessThan(portrait.heights[i]);
      expect(landscape.heights[i], `${selector} retains its minimum`).toBeGreaterThanOrEqual(i < 4 ? 44 : 32);
    }
    expect(landscape.entriesHeight, 'the entries also span fewer pixels vertically').toBeLessThan(portrait.entriesHeight);
  }
});

for (const { name, width, height } of SIZES) for (const { label, weekend } of CLOCKS) {
  test(`home fits ${name}${label}: every control inside the screen and none over another @desktop`, async ({ page }) => {
    await openHome(page, width, height, false, weekend);
    const boxes: { id: string; x: number; y: number; w: number; h: number }[] = [];
    for (const id of CONTROLS) {
      const el = page.locator(id).first();
      if (!(await el.isVisible())) continue;
      const b = (await el.boundingBox())!;
      boxes.push({ id, x: b.x, y: b.y, w: b.width, h: b.height });
    }
    expect(boxes.map(b => b.id), 'the controls a profile sees').toEqual(expect.arrayContaining(['#m-profile1', '#m-playbig', '#m-inv1', '#m-ach1', '#m-news-icon', '#m-replays1', '#settings-button', '[data-quick="bot"]', '[data-quick="online"]']));
    for (const b of boxes) {
      expect(b.x, `${b.id} left`).toBeGreaterThanOrEqual(0);
      expect(b.y, `${b.id} top`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w, `${b.id} right`).toBeLessThanOrEqual(width);
      expect(b.y + b.h, `${b.id} bottom`).toBeLessThanOrEqual(height);
    }
    // The raised Spielen reaches above the bar on purpose; it still must not cover another entry.
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      const overlap = a.x < c.x + c.w - 1 && c.x < a.x + a.w - 1 && a.y < c.y + c.h - 1 && c.y < a.y + a.h - 1;
      expect(overlap, `${a.id} over ${c.id}`).toBe(false);
    }
    const scroll = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight }));
    expect(scroll.w).toBeLessThanOrEqual(scroll.iw); expect(scroll.h).toBeLessThanOrEqual(scroll.ih);
  });

  test(`home ${name}${label}: bottom-bar entries are at least 44px, top icons stay 32px, Spielen is centred @desktop`, async ({ page }) => {
    await openHome(page, width, height, false, weekend);
    for (const id of ['#m-inv1', '#m-quests', '#m-ach1']) {
      const b = await page.locator(id).boundingBox();
      if (!b) continue;
      expect(b.height, `${id} height`).toBeGreaterThanOrEqual(44);
      expect(b.width, `${id} width`).toBeGreaterThanOrEqual(width <= 320 ? 44 : 48);
    }
    for (const id of ['#m-news-icon', '#m-replays1']) {
      const b = (await page.locator(id).boundingBox())!;
      // The icon is 32 px at menu factor 1; above it the menu zooms it (#2584), by the factors of its ancestors.
      const zoom = await page.locator(id).evaluate(el => { let z = 1; for (let n: Element | null = el; n; n = n.parentElement) z *= Number.parseFloat(getComputedStyle(n).zoom) || 1; return z; });
      expectPx(b.width, 32, zoom, `${id} width`); expectPx(b.height, 32, zoom, `${id} height`);   // measured at 1280x800: 38.390625 for 32 x 1.2
    }
    // The quick-play chips are pills of at least 40px, 36px on a phone in landscape (the 32px control rule exempts them, see control-size.spec.ts) and stay below 56px.
    for (const id of ['[data-quick="bot"]', '#m-event', '[data-quick="online"]']) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.height, `${id} height`).toBeGreaterThanOrEqual(height <= 450 ? 36 : 40);   // phones in landscape get the smaller chips (#1096)
      expect(b.height, `${id} height`).toBeLessThanOrEqual(56);
    }
    const go = (await page.locator('#m-playbig').boundingBox())!;
    expect(Math.abs(go.x + go.width / 2 - width / 2), 'Spielen centre').toBeLessThanOrEqual(1);
  });

  test(`home ${name}${label}: the quest entry stays clear of the brand @desktop`, async ({ page }) => {
    await openHome(page, width, height, false, weekend);
    const quest = (await page.locator('#m-quests').boundingBox())!;
    const brand = await page.evaluate(() => {   // the glyphs of the logo words and the tagline, not their full-width blocks
      const ink = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
      const boxes = [...document.querySelectorAll('#m-brand .menu-brand .logo > *, #m-brand .menu-brand .menu-subtitle')].map(ink);
      return { left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)), top: Math.min(...boxes.map(b => b.top)), bottom: Math.max(...boxes.map(b => b.bottom)) };
    });
    const apart = quest.x >= brand.right || quest.x + quest.width <= brand.left || quest.y >= brand.bottom || quest.y + quest.height <= brand.top;
    expect(apart, JSON.stringify({ quest, brand })).toBe(true);
  });
}

/** #1687: 871x553 is the iPhone Duo inner display in landscape with the browser bars shown (34 px bottom safe area, round 28 reading). */
for (const { name, width, height, inset } of [...SIZES.map(s => ({ ...s, inset: 0 })), { name: 'wide low 871x553', width: 871, height: 553, inset: 34 }]) for (const { label, weekend } of CLOCKS) {
  test(`home ${name}${label}: the wobble stands on the line above the quick-play row, below the brand @desktop`, async ({ page, browserName }) => {
    if (inset && browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: inset, left: 0 } });
    }
    await openHome(page, width, height, false, weekend);
    const figure = () => page.evaluate(() => {
      const c = document.querySelector('#c')!.getBoundingClientRect(), v = window.__wbDebug!.sceneView();
      const box = (selector: string) => { const r = document.querySelector(selector)!.getBoundingClientRect(); return { top: r.top - c.top, bottom: r.bottom - c.top }; };
      // World geometry of HOME_FIGURE (src/game/camera.ts): ground y 500, 158 above with headwear, 12 below for the shadow.
      const ink = document.createRange(); ink.selectNodeContents(document.querySelector('#m-brand .menu-subtitle')!);
      return { top: v.oy + 342 * v.s, ground: v.oy + 512 * v.s, brand: box('#m-brand .menu-brand').bottom, tagline: ink.getBoundingClientRect().bottom - c.top, quick: box('#m-step1 .home-quick').top };
    });
    await expect.poll(async () => { const f = await figure(); return Math.round(f.ground - (f.quick - 8)); }, { message: 'camera settles with the ground line on the stage bottom' }).toBe(0);
    const f = await figure();
    expect(f.ground, 'the wobble stands clear of the quick-play row').toBeLessThanOrEqual(f.quick);
    // The stage runs from 4 px below the brand to 8 px above the quick-play row with an 80 px floor (menu-scene-layout);
    // the brand leaves it that much at every size, also on phones in landscape below 701 px width (#1739).
    expect(f.quick - 8 - (f.brand + 4), 'the brand leaves the stage its 80 px floor').toBeGreaterThanOrEqual(80);
    expect(f.tagline, 'the wobble stays below the tagline').toBeLessThanOrEqual(f.top);
    expect(f.top, 'the wobble stays below the brand').toBeGreaterThanOrEqual(f.brand);
  });
}

test('home: a hidden entry closes up and Spielen stays centred; the wobble canvas keeps the stage @desktop', async ({ page }) => {
  await openHome(page, 390, 844);
  await page.evaluate(() => { document.getElementById('m-quests')!.hidden = true; });
  const go = (await page.locator('#m-playbig').boundingBox())!;
  expect(Math.abs(go.x + go.width / 2 - 195)).toBeLessThanOrEqual(1);
  const left = (await page.locator('#m-inv1').boundingBox())!, right = (await page.locator('#m-ach1').boundingBox())!;
  expect(go.x - (left.x + left.width), 'wardrobe hugs Spielen').toBeLessThanOrEqual(8);
  expect(right.x - (go.x + go.width), 'achievements hug Spielen').toBeLessThanOrEqual(8);
});

test('home: Tab reaches every entry and the focus mark shows @desktop', async ({ page, browserName }) => {
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';   // WebKit tabs to buttons only with Alt
  await openHome(page, 844, 390);
  const seen = new Set<string>(), marks = new Map<string, string>();
  await page.keyboard.press(tab);
  for (let i = 0; i < 30; i++) {
    const id = await page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return el ? el.id || el.dataset.quick || '' : ''; });
    if (id) { seen.add(id); marks.set(id, await focusMark(page.locator(':focus'))); }
    await page.keyboard.press(tab);
  }
  for (const id of ['m-profile1', 'm-news-icon', 'm-replays1', 'bot', 'm-event', 'online', 'm-inv1', 'm-playbig', 'm-quests', 'm-ach1']) { expect(seen.has(id), id).toBe(true); expect(marks.get(id), `${id} focus mark`).not.toBe('none'); }
});


for (const { name, width, height } of SIZES) for (const { label, weekend } of CLOCKS) {
  test(`home history fits ${name}${label}: three chips, bounded heights and no overlap @desktop`, async ({ page }) => {
    await openHome(page, width, height, true, weekend);
    await expect(page.locator('.home-quick [data-quick]')).toHaveCount(2);
    const selectors = ['[data-quick="tournament"]', '#m-event', '[data-quick="2p"]'];
    await expect(page.locator('.home-quick button:not(.weekend-bonus)')).toHaveCount(3);
    const boxes = [];
    for (const selector of selectors) {
      const b = (await page.locator(selector).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(height <= 450 ? 36 : 40);
      expect(b.height).toBeLessThanOrEqual(56);
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(height);
      boxes.push(b);
    }
    // #1968: the weekend badge sits on screen and covers no chip.
    if (weekend) {
      const b = (await page.locator('#m-step1 .weekend-bonus').boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
      expect(b.y).toBeGreaterThanOrEqual(0);
      boxes.push(b);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      expect(a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1).toBe(false);
    }
    const nav = (await page.locator('.home-nav').boundingBox())!;
    expect(Math.max(...boxes.map(b => b.y + b.height))).toBeLessThanOrEqual(nav.y);
  });
}


test('home history: Tab follows last, event, most played @desktop', async ({ page, browserName }) => {
  await openHome(page, 844, 390, true);
  await page.locator('[data-quick="tournament"]').focus();
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(tab);
  await expect(page.locator('#m-event')).toBeFocused();
  await page.keyboard.press(tab);
  await expect(page.locator('[data-quick="2p"]')).toBeFocused();
});


for (const { label, weekend } of CLOCKS) test(`home reversed history${label}: Online, event, Bot share visual and Tab order @desktop`, async ({ page, browserName }) => {
  await openHome(page, 844, 390, 'reverse', weekend);
  const selectors = ['[data-quick="online"]', '#m-event', '[data-quick="bot"]'];
  const boxes = await Promise.all(selectors.map(selector => page.locator(selector).boundingBox()));
  expect(boxes[0]!.x + boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x);
  expect(boxes[1]!.x + boxes[1]!.width).toBeLessThanOrEqual(boxes[2]!.x);
  await page.locator(selectors[0]).focus();
  for (const selector of selectors.slice(1)) {
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.locator(selector)).toBeFocused();
  }
});

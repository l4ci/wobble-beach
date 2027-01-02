import { expectPx } from './menu-scale';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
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
const WEEKEND = Date.parse('2026-11-22T12:00:00Z');
const CLOCKS = [{ label: '', weekend: false }, { label: ' with the weekend bonus', weekend: true }];
const CONTROLS = ['#m-sign-event', '#m-sign-career', '#m-sign-quests', '#m-profile1', '#m-gold', '#m-news-icon', '#m-replays1', '#m-event', '#m-again', '#m-inv1', '#m-playbig', '#m-quests', '#settings-button'];

/** A desktop window has the signpost (#3083) in place of the event button. */
const desktop = (width: number, height: number) => width >= 901 && height >= 501;
const BOARDS = ['#m-sign-event', '#m-sign-career', '#m-sign-quests'];
async function openHome(page: Page, width: number, height: number, mode: 'bot' | 'bots' | 'tournament' | null = 'bot', weekend = false, lang?: string): Promise<void> {
  if (weekend) await page.clock.setFixedTime(WEEKEND);
  await seedPage(page, { preset: PRESETS.playerSignpost }, ({ mode, lang }) => {
    const st = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...st, ...(lang && { lang }), lastPlayedMode: mode, playCounts: mode ? { [mode]: 5 } : {} }));
  }, { mode, lang });
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#m-playbig')).toBeVisible();
  await expect(page.locator('#m-step1 .weekend-bonus'), 'the pinned clock decides the weekend badge').toHaveCount(weekend ? 1 : 0);
}

test('home #1096: landscape entries shrink from the unchanged portrait sizes @desktop @mobile', async ({ page }) => {
  const selectors = ['#m-inv1', '#m-quests', '#m-playbig', '#m-event', '#m-again'];
  const measure = () => page.evaluate(selectors => {
    const boxes = selectors.map(selector => document.querySelector(selector)!.getBoundingClientRect());
    const entriesHeight = Math.max(...boxes.map(b => b.bottom)) - Math.min(...boxes.map(b => b.top));
    return { heights: boxes.map(b => b.height), entriesHeight, entriesShare: entriesHeight / innerHeight };
  }, selectors);
  await openHome(page, 390, 844);
  const portrait = await measure();
  expect(portrait.heights, 'portrait retains the Lobby home sizes').toEqual([58, 58, 58, 40, 40]);
  for (const [width, height] of [[844, 390], [740, 360], [640, 360]]) {
    await openHome(page, width, height);
    const landscape = await measure();
    console.log('HOME #1096', JSON.stringify({ width, height, portrait, landscape }));
    for (const [i, selector] of selectors.entries()) {
      expect(landscape.heights[i], `${selector} shrinks at ${width}x${height}`).toBeLessThan(portrait.heights[i]);
      expect(landscape.heights[i], `${selector} retains its minimum`).toBeGreaterThanOrEqual(i < 3 ? 44 : 32);
    }
    expect(landscape.entriesHeight, 'the entries also span fewer pixels vertically').toBeLessThan(portrait.entriesHeight);
  }
});

for (const { name, width, height } of SIZES) for (const { label, weekend } of CLOCKS) {
  test(`home fits ${name}${label}: every control inside the screen and none over another @desktop`, async ({ page }) => {
    await openHome(page, width, height, 'bot', weekend);
    const boxes: { id: string; x: number; y: number; w: number; h: number }[] = [];
    for (const id of CONTROLS) {
      const el = page.locator(id).first();
      if (!(await el.isVisible())) continue;
      const b = (await el.boundingBox())!;
      boxes.push({ id, x: b.x, y: b.y, w: b.width, h: b.height });
    }
    expect(boxes.map(b => b.id), 'the controls a profile sees').toEqual(expect.arrayContaining(['#m-profile1', '#m-playbig', '#m-inv1', '#m-quests', '#m-news-icon', '#m-replays1', '#settings-button', ...(desktop(width, height) ? BOARDS : ['#m-event']), '#m-again']));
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
    await openHome(page, width, height, 'bot', weekend);
    for (const id of ['#m-inv1', '#m-quests']) {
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
    // The event and Again are pills of at least 40px, 36px on a phone in landscape (the 32px control rule exempts them, see control-size.spec.ts) and stay below 56px.
    for (const id of desktop(width, height) ? ['#m-again'] : ['#m-event', '#m-again']) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.height, `${id} height`).toBeGreaterThanOrEqual(height <= 450 ? 36 : 40);   // phones in landscape get the smaller chips (#1096)
      expect(b.height, `${id} height`).toBeLessThanOrEqual(56);
    }
    const go = (await page.locator('#m-playbig').boundingBox())!;
    expect(Math.abs(go.x + go.width / 2 - width / 2), 'Spielen centre').toBeLessThanOrEqual(1);
  });

  test(`home ${name}${label}: the quest entry stays clear of the brand @desktop`, async ({ page }) => {
    await openHome(page, width, height, 'bot', weekend);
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
  test(`home ${name}${label}: the wobble stands on the line above the row with the event and Again, below the brand @desktop`, async ({ page, browserName }) => {
    if (inset && browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: inset, left: 0 } });
    }
    await openHome(page, width, height, 'bot', weekend);
    const figure = () => page.evaluate(() => {
      const c = document.querySelector('#c')!.getBoundingClientRect(), v = window.__wbDebug!.sceneView();
      const box = (selector: string) => { const r = document.querySelector(selector)!.getBoundingClientRect(); return { top: r.top - c.top, bottom: r.bottom - c.top }; };
      // World geometry of HOME_FIGURE (src/game/camera.ts): ground y 500, 158 above with headwear, 12 below for the shadow.
      const ink = document.createRange(); ink.selectNodeContents(document.querySelector('#m-brand .menu-subtitle')!);
      return { top: v.oy + 342 * v.s, ground: v.oy + 512 * v.s, brand: box('#m-brand .menu-brand').bottom, tagline: ink.getBoundingClientRect().bottom - c.top, quick: box('#m-step1 .home-quick').top };
    });
    await expect.poll(async () => { const f = await figure(); return Math.round(f.ground - (f.quick - 8)); }, { message: 'camera settles with the ground line on the stage bottom' }).toBe(0);
    const f = await figure();
    expect(f.ground, 'the wobble stands clear of the row').toBeLessThanOrEqual(f.quick);
    // The stage runs from 4 px below the brand to 8 px above the row's box with an 80 px floor (menu-scene-layout);
    // the brand leaves it that much at every size, also on phones in landscape below 701 px width (#1739).
    expect(f.quick - 8 - (f.brand + 4), 'the brand leaves the stage its 80 px floor').toBeGreaterThanOrEqual(80);
    expect(f.tagline, 'the wobble stays below the tagline').toBeLessThanOrEqual(f.top);
    expect(f.top, 'the wobble stays below the brand').toBeGreaterThanOrEqual(f.brand);
  });
}

/** The longest Again labels: 27 characters in Polish, 23 in French. The row has two lines there on an upright phone, one without Again. */
const LONGEST = [{ lang: 'pl', label: 'Jeszcze raz: Bot kontra bot' }, { lang: 'fr', label: 'Encore\u00a0: Bot contre bot' }];
for (const { name, width, height } of [...SIZES, { name: 'low landscape 568x320', width: 568, height: 320 }]) for (const { lang, label } of LONGEST) {
  test(`home ${name} ${lang}: the longest Again fits, and the wobble stands where it stands without Again @desktop`, async ({ page }) => {
    const camera = () => page.evaluate(() => { const c = window.__wbDebug!.session().camera; return { zoom: c.cur.zoom, y: c.cur.y, ay: c.cur.ay }; });
    const settled = async () => {   // the same camera twice, 400 ms apart: longer than the home tween
      let last = await camera();
      await expect.poll(async () => { await page.waitForTimeout(400); const now = await camera(), same = JSON.stringify(now) === JSON.stringify(last); last = now; return same; }).toBe(true);
      return last;
    };
    await openHome(page, width, height, null, false, lang);
    await expect(page.locator('#m-again')).toBeHidden();
    const alone = await settled();
    const other = await page.context().newPage();
    await openHome(other, width, height, 'bots', false, lang);
    page = other;
    await expect(page.locator('#m-again')).toHaveText(label);
    expect(await settled(), 'one line or two: the same camera').toEqual(alone);
    const row = await page.evaluate(() => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const c = document.querySelector('#c')!.getBoundingClientRect(), v = window.__wbDebug!.sceneView(), text = document.querySelector('#m-again-text')!, ink = document.createRange();
      ink.selectNodeContents(text);
      return { feet: c.top + v.oy + 512 * v.s, event: box(document.querySelector('#m-event')!), again: box(document.querySelector('#m-again')!), nav: box(document.querySelector('#m-playbig')!), text: box(text), ink: ink.getBoundingClientRect().width };
    });
    expect(row.ink, 'no cut text').toBeLessThanOrEqual(row.text.right - row.text.left + 0.5);
    for (const chip of desktop(width, height) ? [row.again] : [row.event, row.again]) {
      expect(chip.top, 'below the wobble and its shadow').toBeGreaterThanOrEqual(row.feet);
      expect(chip.left).toBeGreaterThanOrEqual(0); expect(chip.right).toBeLessThanOrEqual(width);
      expect(chip.bottom, 'above PLAY').toBeLessThanOrEqual(row.nav.top);
    }
    const { event, again } = row;
    expect(event.right <= again.left || again.right <= event.left || event.bottom <= again.top || again.bottom <= event.top, 'apart').toBe(true);
  });
}

test('home: a hidden entry closes up and Spielen stays centred; the wobble canvas keeps the stage @desktop', async ({ page }) => {
  await openHome(page, 390, 844);
  await page.evaluate(() => { document.getElementById('m-friends1')!.hidden = true; document.getElementById('m-board1')!.hidden = true; });
  const go = (await page.locator('#m-playbig').boundingBox())!;
  expect(Math.abs(go.x + go.width / 2 - 195)).toBeLessThanOrEqual(1);
  const left = (await page.locator('#m-inv1').boundingBox())!, right = (await page.locator('#m-quests').boundingBox())!;
  expect(go.x - (left.x + left.width), 'wardrobe hugs Spielen').toBeLessThanOrEqual(8);
  expect(right.x - (go.x + go.width), 'Goals hugs Spielen').toBeLessThanOrEqual(8);
});

test('home: Tab reaches every entry and the focus mark shows @desktop', async ({ page, browserName }) => {
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';   // WebKit tabs to buttons only with Alt
  await openHome(page, 844, 390);
  const seen = new Set<string>(), marks = new Map<string, string>();
  await page.keyboard.press(tab);
  for (let i = 0; i < 30; i++) {
    const id = await page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return el ? el.id : ''; });
    if (id) { seen.add(id); marks.set(id, await focusMark(page.locator(':focus'))); }
    await page.keyboard.press(tab);
  }
  for (const id of ['m-profile1', 'm-news-icon', 'm-replays1', 'm-event', 'm-again', 'm-inv1', 'm-playbig', 'm-quests']) { expect(seen.has(id), id).toBe(true); expect(marks.get(id), `${id} focus mark`).not.toBe('none'); }
});


for (const { name, width, height } of SIZES) for (const { label, weekend } of CLOCKS) {
  test(`home row above the bar fits ${name}${label}: event and the longest Again, bounded heights and no overlap @desktop`, async ({ page }) => {
    await openHome(page, width, height, 'tournament', weekend);
    const selectors = desktop(width, height) ? ['#m-again'] : ['#m-event', '#m-again'];
    await expect(page.locator('.home-quick button:not(.weekend-bonus)')).toHaveCount(2);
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

for (const { label, weekend } of CLOCKS) test(`home row above the bar${label}: event, then Again, in visual and Tab order @desktop`, async ({ page, browserName }) => {
  await openHome(page, 844, 390, 'tournament', weekend);
  const [event, again] = await Promise.all(['#m-event', '#m-again'].map(selector => page.locator(selector).boundingBox()));
  expect(event!.x + event!.width).toBeLessThanOrEqual(again!.x);
  await page.locator('#m-event').focus();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator('#m-again')).toBeFocused();
});

/**
 * #3315: the free area at the lower edge (the system's home indicator) is kept once. The floating bar stands on it and centres its
 * entries; a bar on the edge lets the air under its names lie in the free area, and keeps icons and names above it.
 */
const BARS = [
  { width: 951, height: 669, insets: [0, 84, 34, 0], floats: true },
  { width: 390, height: 844, insets: [47, 0, 34, 0], floats: false },
  { width: 466, height: 678, insets: [0, 84, 34, 0], floats: false },
  { width: 844, height: 390, insets: [0, 47, 21, 47], floats: false },
] as const;
test('home #3315: the bottom bar keeps the free area at the lower edge once @desktop', async ({ page }) => {
  for (const { width, height, insets, floats } of BARS) {
    const size = `${width}x${height}`;
    await openHome(page, width, height);
    await page.evaluate(insets => ['top', 'right', 'bottom', 'left'].forEach((side, i) => document.documentElement.style.setProperty(`--safe-raw-${side}`, `${insets[i]}px`)), insets);
    const found = await page.evaluate(() => {
      const bar = document.querySelector('#m-step1 .home-nav')!.getBoundingClientRect();
      const entry = document.querySelector('#m-step1 .home-nav-side>button:not([hidden])')!;
      const icon = entry.querySelector('.dock-icon')!.getBoundingClientRect();
      const name = document.createRange();
      name.selectNodeContents(entry);
      const again = document.querySelector('#m-again')!.getBoundingClientRect();
      return { top: bar.top, bottom: bar.bottom, iconTop: icon.top, nameBottom: name.getBoundingClientRect().bottom, rowBottom: again.bottom };
    });
    const free = insets[2];
    if (floats) {
      expect(height - found.bottom, `${size}: the bar stands on the free area`).toBeCloseTo(free, 0);
      expect(Math.abs((found.iconTop - found.top) - (found.bottom - found.nameBottom)), `${size}: the entries are centred`).toBeLessThanOrEqual(4);
    } else {
      expect(found.bottom, `${size}: the bar is on the edge`).toBeCloseTo(height, 0);
      const air = height - free - found.nameBottom;
      // The text box holds empty room under the letters, and Safari draws it half a pixel lower than Chromium.
      expect(air, `${size}: the names are above the free area`).toBeGreaterThan(-1);
      expect(air, `${size}: no more room than needed`).toBeLessThanOrEqual(4);
    }
    expect(found.top - found.rowBottom, `${size}: the row stays just above the bar`).toBeGreaterThan(0);
    expect(found.top - found.rowBottom, `${size}: the row moves with the bar`).toBeLessThanOrEqual(30);
  }
});

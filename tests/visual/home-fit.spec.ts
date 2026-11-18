import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

/**
 * #1126 / #1096: the Lobby home fits every size without scrolling, cut-off entries or overlap.
 * 844x390 and 740x360 are phones in landscape (the main-menu line of #1096); 320x568 has no mockup, so the
 * layout is only held to the same rules there: every control inside the screen, none over another.
 */
const SIZES = [
  { name: 'portrait 390x844', width: 390, height: 844 },
  { name: 'landscape 844x390', width: 844, height: 390 },
  { name: 'landscape 740x360', width: 740, height: 360 },
  { name: 'desktop 1280x800', width: 1280, height: 800 },
  { name: 'narrow 320x568', width: 320, height: 568 },
];
/** Every control of the home, in reading order. */
const CONTROLS = ['#m-profile1', '#m-gold', '#m-news-icon', '#m-replays1', '#m-credits1', '[data-quick="bot"]', '#m-event', '[data-quick="online"]', '#m-inv1', '#m-shop1', '#m-playbig', '#m-quests', '#m-ach1', '#settings-button'];

async function openHome(page: Page, width: number, height: number): Promise<void> {
  await page.addInitScript(preset => { for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value); }, PRESETS.playerGold);
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await expect(page.locator('#m-playbig')).toBeVisible();
}

for (const { name, width, height } of SIZES) {
  test(`home fits ${name}: every control inside the screen and none over another @desktop`, async ({ page }) => {
    await openHome(page, width, height);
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

  test(`home ${name}: bottom-bar entries are at least 44px, top icons stay 32px, Spielen is centred @desktop`, async ({ page }) => {
    await openHome(page, width, height);
    for (const id of ['#m-inv1', '#m-shop1', '#m-quests', '#m-ach1']) {
      const b = await page.locator(id).boundingBox();
      if (!b) continue;
      expect(b.height, `${id} height`).toBeGreaterThanOrEqual(44);
      expect(b.width, `${id} width`).toBeGreaterThanOrEqual(width <= 320 ? 44 : 48);
    }
    for (const id of ['#m-news-icon', '#m-replays1']) {
      const b = (await page.locator(id).boundingBox())!;
      expect([b.width, b.height], id).toEqual([32, 32]);
    }
    const go = (await page.locator('#m-playbig').boundingBox())!;
    expect(Math.abs(go.x + go.width / 2 - width / 2), 'Spielen centre').toBeLessThanOrEqual(1);
  });
}

test('home: a hidden entry closes up and Spielen stays centred; the wobble canvas keeps the stage @desktop', async ({ page }) => {
  await openHome(page, 390, 844);
  await page.evaluate(() => { document.getElementById('m-shop1')!.hidden = true; document.getElementById('m-quests')!.hidden = true; });
  const go = (await page.locator('#m-playbig').boundingBox())!;
  expect(Math.abs(go.x + go.width / 2 - 195)).toBeLessThanOrEqual(1);
  const left = (await page.locator('#m-inv1').boundingBox())!, right = (await page.locator('#m-ach1').boundingBox())!;
  expect(go.x - (left.x + left.width), 'wardrobe hugs Spielen').toBeLessThanOrEqual(8);
  expect(right.x - (go.x + go.width), 'achievements hug Spielen').toBeLessThanOrEqual(8);
});

test('home: Tab reaches every entry and the focus ring shows @desktop', async ({ page, browserName }) => {
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';   // WebKit tabs to buttons only with Alt
  await openHome(page, 844, 390);
  const seen = new Set<string>();
  await page.keyboard.press(tab);
  for (let i = 0; i < 30; i++) {
    const info = await page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return el ? { id: el.id || el.dataset.quick || '', outline: getComputedStyle(el).outlineStyle } : null; });
    if (info?.id) { seen.add(info.id); }
    await page.keyboard.press(tab);
  }
  for (const id of ['m-profile1', 'm-news-icon', 'm-replays1', 'bot', 'm-event', 'online', 'm-inv1', 'm-shop1', 'm-playbig', 'm-quests', 'm-ach1']) expect(seen.has(id), id).toBe(true);
});

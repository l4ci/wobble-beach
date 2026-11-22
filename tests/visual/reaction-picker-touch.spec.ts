import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';

// #1359: on touch the reaction picker opens at the opener the player touched, so one thumb opens and picks.
test.use({ locale: 'de-DE' });

type Box = { x: number; y: number; w: number; h: number };
const ORIENTATIONS = ['portrait', 'landscape'] as const;
const LAYOUTS = ['button', 'stick'] as const;

async function startMatch(page: Page, orientation: typeof ORIENTATIONS[number], touchJump: typeof LAYOUTS[number]): Promise<void> {
  const size = page.viewportSize()!;
  const [short, long] = [Math.min(size.width, size.height), Math.max(size.width, size.height)];
  await page.setViewportSize(orientation === 'portrait' ? { width: short, height: long } : { width: long, height: short });
  await page.addInitScript(({ preset, mode }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    Object.assign(settings, { touchJump: mode, touchFixed: true, touchAutoHide: false });
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { preset: PRESETS.player, mode: touchJump });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page);
  await page.click('.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 20_000 }).toBe('play');
  await expect(page.locator('#react-btn')).toBeVisible();
}

async function box(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate(sel => {
    const rs = [...document.querySelectorAll(sel)].map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    if (!rs.length) return null;
    const x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top));
    return { x, y, w: Math.max(...rs.map(r => r.right)) - x, h: Math.max(...rs.map(r => r.bottom)) - y };
  }, selector);
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function pointer(page: Page, type: string, x: number, y: number): Promise<void> {
  await page.locator('#react-btn').dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true });
}

for (const orientation of ORIENTATIONS) for (const layout of LAYOUTS) {
  test(`touch picker opens at the opener and clears the controls and the score: ${orientation}, ${layout} jump @mobile`, async ({ page }, testInfo) => {
    await startMatch(page, orientation, layout);
    await page.locator('#react-btn').tap();
    await expect(page.locator('.reaction-wheel.touch:not([hidden])')).toBeVisible();
    const { width, height } = page.viewportSize()!;
    const opener = (await box(page, '#react-btn'))!, picker = (await box(page, '.reaction-wheel.touch:not([hidden]) .reaction-slot'))!;
    const stick = await box(page, '#stick'), jump = await box(page, '#jumpbtn');
    // The score block is drawn on the canvas, top centre; score and names end about 75 px each side and 90 px down on a phone.
    const score: Box = { x: width / 2 - 130, y: 0, w: 260, h: 120 };
    const gap = Math.round(opener.y - (picker.y + picker.h));
    await page.screenshot({ path: testInfo.outputPath(`picker-${orientation}-${layout}.png`) });   // evidence for review, never committed
    console.log('touch picker geometry', JSON.stringify({ orientation, layout, width, height, opener, picker, stick, jump, gap }));
    // AC-1: the picker sits right above the opener, its right edge flush with the opener's.
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(16);
    expect(Math.abs(picker.x + picker.w - (opener.x + opener.w))).toBeLessThanOrEqual(1);
    // AC-2: neither covers the stick, the jump button or the score, and the picker stays on screen.
    for (const el of [opener, picker]) {
      if (stick) expect(overlaps(el, stick), `${JSON.stringify(el)} covers the stick`).toBe(false);
      if (jump) expect(overlaps(el, jump), `${JSON.stringify(el)} covers the jump button`).toBe(false);
      expect(overlaps(el, score), `${JSON.stringify(el)} covers the score`).toBe(false);
    }
    expect(picker.x).toBeGreaterThanOrEqual(0); expect(picker.y).toBeGreaterThanOrEqual(0);
    expect(picker.x + picker.w).toBeLessThanOrEqual(width); expect(picker.y + picker.h).toBeLessThanOrEqual(height);
  });
}

test('touch picker: press the opener, slide onto an emoji and release sends it @mobile', async ({ page }) => {
  await startMatch(page, 'portrait', 'button');
  const o = (await box(page, '#react-btn'))!;
  await pointer(page, 'pointerdown', o.x + o.w / 2, o.y + o.h / 2);
  await expect(page.locator('.reaction-wheel.touch:not([hidden])')).toBeVisible();   // the picker opens on the next frame
  const slot = (await box(page, '.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="1"]'))!;
  await pointer(page, 'pointermove', slot.x + slot.w / 2, slot.y + slot.h / 2);
  await expect(page.locator('.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="1"]')).toHaveClass(/\bon\b/);
  await pointer(page, 'pointerup', slot.x + slot.w / 2, slot.y + slot.h / 2);
  await expect(page.locator('.reaction-wheel.touch')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.reactions()[0])).toBe('laugh');
});

test('touch picker: tap opens, a tap outside cancels, the cooldown still shows @mobile', async ({ page }) => {
  await startMatch(page, 'portrait', 'button');
  const btn = page.locator('#react-btn'), wheel = page.locator('.reaction-wheel.touch');
  await btn.tap();
  await expect(wheel).toBeVisible();
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));   // a tap outside
  await expect(wheel).toBeHidden();
  expect(await page.evaluate(() => window.__wbDebug!.reactions()[0])).toBeNull();
  for (let i = 0; i < 3; i++) {   // three sends fill the window; the next open shows the wait
    await btn.tap();
    await page.locator('.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="0"]').tap();
    await expect(wheel).toBeHidden();
  }
  await btn.tap();
  await expect(page.locator('.reaction-wheel.touch.locked .reaction-wait')).toHaveText(/\d/);
});

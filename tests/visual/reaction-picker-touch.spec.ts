import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { openPlay, pickSetupInput } from './menu-entry';

// #1359: on touch the reaction picker opens at the opener the player touched. #2197: the opener sits in the top control column
// under the menu button, clear of the move and jump halves' thumbs, and the picker opens below it.
test.use({ locale: 'de-DE' });

type Box = { x: number; y: number; w: number; h: number };
const ORIENTATIONS = ['portrait', 'landscape'] as const;
const LAYOUTS = ['button', 'stick'] as const;

async function startMatch(page: Page, orientation: typeof ORIENTATIONS[number], touchJump: typeof LAYOUTS[number], o: { size?: { width: number; height: number }; mode?: 'bot' | '2p' } = {}): Promise<void> {
  const size = o.size ?? page.viewportSize()!;
  const [short, long] = [Math.min(size.width, size.height), Math.max(size.width, size.height)];
  await page.setViewportSize(orientation === 'portrait' ? { width: short, height: long } : { width: long, height: short });
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' }, clear: true }, ({ mode }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    Object.assign(settings, { touchJump: mode, touchFixed: true, touchAutoHide: false });
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { mode: touchJump });
  await page.clock.install();   // time still flows in real time; only the match countdown is skipped, on the page clock
  await page.goto('/dist/index.html?wbdebug=1');
  if (o.mode === '2p') {   // phones lock 2 players without a second device (#79); play the split screen as a tablet would, like scenarios.ts
    await page.evaluate(() => {
      const mm = window.matchMedia.bind(window);
      window.matchMedia = q => q === '(any-hover:hover)' ? { ...mm(q), matches: true } as MediaQueryList : mm(q);
    });
  }
  await openPlay(page);
  await clickTile(page, `.modebtn[data-mode="${o.mode ?? 'bot'}"]`);
  if (o.mode === '2p') {   // both players on touch: the left half is P1's, the right half P2's
    const slots = page.locator('#m-slots > .slot');
    for (let i = 0; i < 2; i++) await pickSetupInput(slots.nth(i).locator(':scope > .chips').last(), /Touch/);
  }
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect.poll(async () => {
    await page.clock.runFor(500);
    return page.evaluate(() => window.__wbDebug!.online.world().phase);
  }, { timeout: 20_000 }).toBe('play');
  await expect(page.locator('#react-btn')).toBeVisible();
}

test('a bot match has the reaction opener and sends a reaction (#2197) @mobile', async ({ page }) => {
  await startMatch(page, 'portrait', 'button');
  await page.locator('#react-btn').tap();
  await page.locator('.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="4"]').tap();
  await expect(page.locator('.reaction-wheel.touch')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.reactions()[0])).toBe('wave');
});

async function box(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate(sel => {
    const rs = [...document.querySelectorAll(sel)].map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    if (!rs.length) return null;
    const x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top));
    return { x, y, w: Math.max(...rs.map(r => r.right)) - x, h: Math.max(...rs.map(r => r.bottom)) - y };
  }, selector);
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** One finger: a native touch where the engine lets the test drive it (CDP in chromium), else pointer events dispatched on the opener. */
async function finger(page: Page, browserName: string): Promise<(type: 'down' | 'move' | 'up', x: number, y: number) => Promise<void>> {
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const kind = { down: 'touchStart', move: 'touchMove', up: 'touchEnd' } as const;
    return async (type, x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: kind[type], touchPoints: type === 'up' ? [] : [{ x, y, id: 7 }] }); };
  }
  return (type, x, y) => page.locator('#react-btn').dispatchEvent(`pointer${type}`, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true });
}

// The device size, plus the narrow portrait phones where the round stick takes most of the width (360: common Android, 320: the catalog's narrow frame).
const SIZES = [
  ...ORIENTATIONS.map(orientation => ({ orientation, size: undefined, label: orientation as string })),
  ...[360, 320].map(width => ({ orientation: 'portrait' as const, size: { width, height: width === 320 ? 568 : 740 }, label: `portrait ${width} px` })),
];
for (const { orientation, size, label } of SIZES) for (const layout of LAYOUTS) {
  test(`touch picker opens at the top opener and clears the controls: ${label}, ${layout} jump @mobile`, async ({ page }, testInfo) => {
    await startMatch(page, orientation, layout, { size });
    await page.locator('#react-btn').tap();
    await expect(page.locator('.reaction-wheel.touch:not([hidden])')).toBeVisible();
    const { width, height } = page.viewportSize()!;
    const opener = (await box(page, '#react-btn'))!, picker = (await box(page, '.reaction-wheel.touch:not([hidden]) .reaction-slot'))!;
    const stick = await box(page, '#stick'), jump = await box(page, '#jumpbtn');
    const menu = (await box(page, '#menubtn'))!;
    const gap = Math.round(picker.y - (opener.y + opener.h));
    await page.screenshot({ path: testInfo.outputPath(`picker-${label.replace(/ /g, '-')}-${layout}.png`) });   // evidence for review, never committed
    console.log('touch picker geometry', JSON.stringify({ label, layout, width, height, opener, picker, stick, jump, menu, gap }));
    // AC-2: the opener sits at the top right under the menu button, far from the thumbs, on the touch controls' right inset (24 px).
    expect(Math.round(opener.y - (menu.y + menu.h))).toBeGreaterThanOrEqual(0);
    expect(Math.round(opener.y - (menu.y + menu.h))).toBeLessThanOrEqual(16);
    expect(opener.x < menu.x + menu.w && menu.x < opener.x + opener.w, 'opener and menu button share the column').toBe(true);
    expect(Math.round(width - (opener.x + opener.w))).toBe(24);
    // AC-3: the picker opens right below the opener, its right edge flush with the opener's, in the top part of the screen.
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(16);
    expect(Math.abs(picker.x + picker.w - (opener.x + opener.w))).toBeLessThanOrEqual(1);
    // Over the sky, above the sand where the wobbles play: landscape (three columns, two rows) ends at about 54 %, portrait 320 px at 46 %.
    expect(picker.y + picker.h, 'the picker stays in the upper 60 % of the screen').toBeLessThanOrEqual(height * 0.6);
    // Neither covers the stick or the jump button.
    for (const el of [opener, picker]) {
      if (stick) expect(overlaps(el, stick), `${JSON.stringify(el)} covers the stick`).toBe(false);
      if (jump) expect(overlaps(el, jump), `${JSON.stringify(el)} covers the jump button`).toBe(false);
    }
    expect(picker.x).toBeGreaterThanOrEqual(0); expect(picker.y).toBeGreaterThanOrEqual(0);
    expect(picker.x + picker.w).toBeLessThanOrEqual(width); expect(picker.y + picker.h).toBeLessThanOrEqual(height);
  });
}

test('touch picker: press the opener, slide onto an emoji and release sends it @mobile', async ({ page, browserName }) => {
  await startMatch(page, 'portrait', 'button');
  const touch = await finger(page, browserName);
  const o = (await box(page, '#react-btn'))!;
  await touch('down', o.x + o.w / 2, o.y + o.h / 2);
  await expect(page.locator('.reaction-wheel.touch:not([hidden])')).toBeVisible();   // the picker opens on the next frame
  const slot = (await box(page, '.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="1"]'))!;
  await touch('move', slot.x + slot.w / 2, slot.y + slot.h / 2);
  await expect(page.locator('.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="1"]')).toHaveClass(/\bon\b/);
  await touch('up', slot.x + slot.w / 2, slot.y + slot.h / 2);
  await expect(page.locator('.reaction-wheel.touch')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.reactions()[0])).toBe('laugh');
});

test('touch picker: tap opens, a tap outside cancels, the cooldown still shows @mobile', async ({ page }) => {
  await startMatch(page, 'portrait', 'button');
  const btn = page.locator('#react-btn'), wheel = page.locator('.reaction-wheel.touch');
  await btn.tap();
  await expect(wheel).toBeVisible();
  const { width, height } = page.viewportSize()!;
  await page.touchscreen.tap(width / 2, height * 0.4);   // a native tap on the court, away from the controls and the picker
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

test('local two-player touch: the opener stays on the centre line and the picker opens around player 1\'s wobble @mobile', async ({ page }) => {
  await startMatch(page, 'landscape', 'button', { mode: '2p' });
  const { width } = page.viewportSize()!;
  await expect(page.locator('#react-btn')).toHaveClass(/\btwo\b/);
  const opener = (await box(page, '#react-btn'))!;
  expect(Math.abs(opener.x + opener.w / 2 - width / 2)).toBeLessThanOrEqual(1);   // on the line between the halves, as before #1359
  await page.locator('#react-btn').tap();
  const wheel = page.locator('.reaction-wheel.touch:not([hidden])');
  await expect(wheel.locator('.reaction-slot').first()).toBeVisible();   // the radial wheel itself is a 0 × 0 anchor
  await expect(wheel).not.toHaveClass(/\bgrid\b/);
  const picker = (await box(page, '.reaction-wheel.touch:not([hidden]) .reaction-slot'))!;
  expect(picker.x + picker.w, 'player 1\'s picker stays out of player 2\'s half').toBeLessThanOrEqual(width / 2);
  await page.locator('.reaction-wheel.touch:not([hidden]) .reaction-slot[data-slot="0"]').tap();
  await expect(wheel).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.reactions()[0])).toBe('thumbs');
});

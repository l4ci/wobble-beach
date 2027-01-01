import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Locator, type Page } from '../support/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });

async function startMatch(page: Page, touchJump: 'stick' | 'button', overrides: Record<string, unknown> = {}): Promise<void> {
  // Seed once per tab: sessionStorage survives reloads, so a reload test keeps what the UI saved.
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' }, clear: true }, ({ mode, extra }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.touchJump = mode;
    Object.assign(settings, extra);
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { mode: touchJump, extra: overrides });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
}

async function pointer(page: Page, type: string, x: number, y: number): Promise<void> {
  await page.locator('canvas').first().dispatchEvent(type, {
    pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true,
  });
}

async function shape(el: Locator) {
  return el.evaluate(e => {
    const s = getComputedStyle(e);
    return {
      width: s.width, height: s.height, radius: s.borderRadius,
      before: getComputedStyle(e, '::before').content,
      after: getComputedStyle(e, '::after').content,
    };
  });
}

/** The lit arrows of the cross, in the order up, down, left, right. */
const lit = (stick: Locator) => stick.evaluate(e => ['u', 'd', 'l', 'r'].filter(a => e.classList.contains(`go-${a}`)).join(''));

// The preset player has floating controls with auto-hide: the cross appears under the finger, anywhere.
test('stick-jump mode has a cross of four arrows and a matching hint @mobile', async ({ page }, testInfo) => {
  await startMatch(page, 'stick');
  const hint = page.locator('.ghoststick');
  await expect(hint).toBeVisible();
  const ghost = await shape(hint);
  await pointer(page, 'pointerdown', 110, 500);
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  console.log('touch cross dimensions', { hint: ghost, stick: await shape(stick) });
  expect(ghost).toEqual({ width: '156px', height: '156px', radius: '0px', before: 'none', after: 'none' });
  expect(await shape(stick)).toEqual(ghost);
  const box = (await stick.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 110)).toBeLessThan(5);
  expect(Math.abs(box.y + box.height / 2 - 500)).toBeLessThan(5);
  await expect(stick.locator('.knob')).toBeHidden();
  await expect(stick.locator('.crossart .u')).toBeVisible();
  await expect(stick.locator('.crossart .d')).toBeHidden();

  for (const [dx, dy, arrows] of [[0, -51, 'u'], [-51, -51, 'ul'], [51, -51, 'ur'], [-51, 0, 'l'], [51, 0, 'r']] as const) {
    await pointer(page, 'pointermove', 110 + dx, 500 + dy);
    expect(await lit(stick)).toBe(arrows);
  }
  await pointer(page, 'pointermove', 161, 449);
  await page.screenshot({ path: testInfo.outputPath('cross-diagonal.png') });
  await pointer(page, 'pointerup', 161, 500);
  await expect(stick).toBeHidden();
  expect(await lit(stick)).toBe('');
});

test('button mode keeps the pill and arrows after changing from stick mode @mobile', async ({ page }) => {
  await startMatch(page, 'stick');
  await pointer(page, 'pointerdown', 110, 500);
  await pointer(page, 'pointerup', 110, 500);
  await page.click('#menubtn');
  await page.click('#p-settings');
  await page.click('#settings-tab-input');
  await page.locator('#c-tj .strip-opt').first().click();
  await page.click('#m-settings-back');
  await page.click('#p-resume');

  const pill = { width: '170px', height: '84px', radius: '42px', before: '"◀"', after: '"▶"' };
  await pointer(page, 'pointerdown', 110, 500);
  expect(await shape(page.locator('#stick'))).toEqual(pill);
  await pointer(page, 'pointermove', 161, 449);
  await expect(page.locator('#stick .knob')).toHaveCSS('left', '136px');
  await expect(page.locator('#stick .knob')).toHaveCSS('top', '42px');
  await pointer(page, 'pointerup', 161, 449);

  // Hints are refreshed at match start; resuming keeps the original hint's fade timer.
  await page.click('#menubtn');
  await page.click('#p-main');
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('.ghoststick')).toBeVisible();
  expect(await shape(page.locator('.ghoststick'))).toEqual(pill);
});

const FIXED_DEFAULTS = { touchFixed: true, touchAutoHide: false };

async function corner(el: Locator) {
  const r = await el.evaluate(e => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight }; });
  return { fromLeft: r.l, fromRight: r.w - r.r, fromBottom: r.h - r.b };
}

test('touch controls: defaults show fixed stick bottom-left and jump button bottom-right @mobile', async ({ page }) => {
  await startMatch(page, 'button', FIXED_DEFAULTS);
  const stick = page.locator('#stick'), jump = page.locator('#jumpbtn');
  await expect(stick).toBeVisible();
  await expect(jump).toBeVisible();
  const s = await corner(stick), j = await corner(jump);
  expect(s.fromLeft).toBeLessThan(40); expect(s.fromBottom).toBeLessThan(40);
  expect(j.fromRight).toBeLessThan(40); expect(j.fromBottom).toBeLessThan(40);

  // Free court does nothing (#3247).
  const before = (await stick.boundingBox())!;
  const h = page.viewportSize()!.height;
  await pointer(page, 'pointerdown', 150, h / 2);
  await expect(stick).not.toHaveClass(/active/);
  await pointer(page, 'pointerup', 150, h / 2);

  // A real drag on the stick must not move the box.
  const x = before.x + before.width / 2, y = before.y + before.height / 2;
  await pointer(page, 'pointerdown', x, y);
  await pointer(page, 'pointermove', x + 40, y - 40);
  await expect(stick).toHaveClass(/active/);
  expect(await stick.boundingBox()).toEqual(before);
  await pointer(page, 'pointerup', x + 40, y - 40);
  await expect(stick).toBeVisible();

  // A native tap on the jump button must make the blob jump, though #jumpbtn is visual only; beside it nothing happens.
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 20_000 }).toBe('play');
  const ground = await page.evaluate(() => window.__wbDebug!.online.blobY(0));
  const w = page.viewportSize()!.width;
  await page.touchscreen.tap(w * 0.75, h / 2);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBe(ground);
  const button = (await jump.boundingBox())!;
  await page.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.blobY(0)), { intervals: [30], timeout: 3000 }).toBeLessThan(ground - 20);
});

test('touch controls: the fixed cross takes only its own taps @mobile', async ({ page }) => {
  await startMatch(page, 'stick', FIXED_DEFAULTS);
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  await expect(page.locator('#help .touch')).toContainText('Steuerkreuz');
  const box = (await stick.boundingBox())!;
  const h = page.viewportSize()!.height;
  await pointer(page, 'pointerdown', 150, h / 2);
  await expect(stick).not.toHaveClass(/active/);
  await pointer(page, 'pointerup', 150, h / 2);
  // The right arrow holds at once, without a drag.
  await pointer(page, 'pointerdown', box.x + box.width - 20, box.y + box.height / 2);
  expect(await lit(stick)).toBe('r');
  expect(await stick.boundingBox()).toEqual(box);
  await pointer(page, 'pointerup', box.x + box.width - 20, box.y + box.height / 2);
});

test('touch controls: auto-hide on hides idle controls @mobile', async ({ page }) => {
  await startMatch(page, 'button', { touchFixed: true, touchAutoHide: true });
  const stick = page.locator('#stick');
  await expect(stick).toBeHidden();
  await expect(page.locator('#jumpbtn')).toBeHidden();
  const h = page.viewportSize()!.height;
  await pointer(page, 'pointerdown', 150, h / 2);
  await expect(stick).toBeVisible();
  await pointer(page, 'pointerup', 150, h / 2);
  await expect(stick).toBeHidden();
});

test('touch controls: fixed off + auto-hide off keeps stick at touch point @mobile', async ({ page }) => {
  await startMatch(page, 'button', { touchFixed: false, touchAutoHide: false });
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  await expect(page.locator('#jumpbtn')).toBeHidden();
  const h = page.viewportSize()!.height;
  await pointer(page, 'pointerdown', 120, h / 3);
  await pointer(page, 'pointerup', 120, h / 3);
  await expect(stick).toBeVisible();
  const box = (await stick.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - 120)).toBeLessThan(5);
  expect(Math.abs(box.y + box.height / 2 - h / 3)).toBeLessThan(5);
});

test('touch controls: settings chips persist across reload @mobile', async ({ page }) => {
  await startMatch(page, 'button', FIXED_DEFAULTS);
  await page.click('#menubtn');
  await page.click('#p-settings');
  await page.click('#settings-tab-input');
  await expect(page.locator('#c-tf .swt')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#c-ta .swt')).toHaveAttribute('aria-checked', 'false');
  await page.locator('#c-tf .swt').click();
  await page.locator('#c-ta .swt').click();
  await expect(page.locator('#c-tf .swt')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#c-ta .swt')).toHaveAttribute('aria-checked', 'true');
  // saveSettings writes asynchronously: wait for the stored value instead of reading once
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!)))
    .toMatchObject({ touchFixed: false, touchAutoHide: true });

  await page.reload();
  await expectBooted(page, '#m-settings');
  await page.click('#settings-tab-input');
  await expect(page.locator('#c-tf .swt')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#c-ta .swt')).toHaveAttribute('aria-checked', 'true');
});

test('stick jump with floating controls starts the stick on the right half (#345) @mobile', async ({ page }) => {
  await startMatch(page, 'stick', { touchFixed: false, touchAutoHide: true });
  const stick = page.locator('#stick');
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  await pointer(page, 'pointerdown', w * 0.75, h / 2);
  await expect(stick).toHaveClass(/active/);
  const box = (await stick.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - w * 0.75)).toBeLessThan(5);
  await pointer(page, 'pointerup', w * 0.75, h / 2);
});

for (const touchFixed of [true, false]) test(`solo stick jump ignores taps and extra fingers (fixed=${touchFixed}) (#429) @mobile`, async ({ page }) => {
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await startMatch(page, 'stick', { touchFixed, touchAutoHide: true });
  await page.evaluate(() => window.__tick(200));
  await expect(page.locator('#help .touch')).toContainText('Überall auf dem Bildschirm');
  await expect(page.locator('#help .touch')).toContainText('nach oben ziehen = springen');
  const { w, h } = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const x = w * 0.75, y = h * 0.8;
  const ground = await page.evaluate(() => window.__wbDebug!.online.blobY(0));

  // A native right-side tap must neither jump nor leave a held input behind.
  await page.touchscreen.tap(x, y);
  await page.evaluate(() => window.__tick(5));
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBe(ground);
  await expect(page.locator('.jumpfx')).toHaveCount(0);

  const stick = page.locator('#stick');
  await pointer(page, 'pointerdown', x, y);
  await expect(stick).toHaveClass(/active/);
  const beforeBox = await stick.boundingBox();
  const beforeX = await page.evaluate(() => window.__wbDebug!.online.blobX(0));
  await pointer(page, 'pointermove', x + 35, y);
  await page.evaluate(() => window.__tick(5));
  expect(await page.evaluate(() => window.__wbDebug!.online.blobX(0))).toBeGreaterThan(beforeX);
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBe(ground);
  expect(await stick.boundingBox()).toEqual(beforeBox);

  // The extra finger cannot jump or steal control, even when dragged up.
  for (const [type, cy] of [['pointerdown', y], ['pointermove', y - 51], ['pointerup', y - 51]] as const) {
    await page.locator('canvas').first().dispatchEvent(type, {
      pointerId: 2, pointerType: 'touch', isPrimary: false, clientX: w * 0.25, clientY: cy, bubbles: true,
    });
    await page.evaluate(() => window.__tick(1));
    expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBe(ground);
  }
  await expect(page.locator('.jumpfx')).toHaveCount(0);
  await pointer(page, 'pointermove', x + 35, y - 51);
  await page.evaluate(() => window.__tick(2));
  expect(await page.evaluate(() => window.__wbDebug!.online.blobY(0))).toBeLessThan(ground);
  await pointer(page, 'pointerup', x + 35, y - 51);
  await expect(stick).toBeHidden();
});

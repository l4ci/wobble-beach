import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { openPlay } from './menu-entry';

test.use({ locale: 'de-DE' });

async function startMatch(page: Page, touchJump: 'stick' | 'button', overrides: Record<string, unknown> = {}): Promise<void> {
  // Seed once per tab: sessionStorage survives reloads, so a reload test keeps what the UI saved.
  await page.addInitScript(({ preset, mode, extra }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.touchJump = mode;
    Object.assign(settings, extra);
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { preset: PRESETS.player, mode: touchJump, extra: overrides });
  await page.goto('/dist/index.html?wbdebug=1');
  await openPlay(page);
  await page.click('.modebtn[data-mode="bot"]');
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

test('stick-jump mode has a round arrowless stick and matching hint @mobile', async ({ page }, testInfo) => {
  await startMatch(page, 'stick');
  const hint = page.locator('.ghoststick');
  await expect(hint).toBeVisible();
  const ghost = await shape(hint);
  await pointer(page, 'pointerdown', 110, 500);
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  console.log('touch stick dimensions', { hint: ghost, stick: await shape(stick) });
  expect(ghost.width).toBe(ghost.height);
  expect(ghost.radius).toBe('50%');
  expect(ghost.before).toBe('none');
  expect(ghost.after).toBe('none');
  expect(await shape(stick)).toEqual(ghost);

  for (const [dx, dy] of [[0, -51], [-51, -51], [51, -51], [-51, 0], [51, 0]]) {
    await pointer(page, 'pointermove', 110 + dx, 500 + dy);
    const travel = await stick.evaluate(e => {
      const box = e.getBoundingClientRect(), knob = e.querySelector('.knob')!.getBoundingClientRect();
      const dx = knob.x + knob.width / 2 - (box.x + box.width / 2);
      const dy = knob.y + knob.height / 2 - (box.y + box.height / 2);
      return { dx, dy, edge: Math.hypot(dx, dy) + knob.width / 2, radius: e.clientWidth / 2 };
    });
    expect(travel.dx).toBe(dx);
    expect(travel.dy).toBe(dy);
    expect(travel.edge).toBeLessThanOrEqual(travel.radius);
  }
  await pointer(page, 'pointermove', 161, 449);
  await page.screenshot({ path: testInfo.outputPath('stick-diagonal.png') });
  await pointer(page, 'pointerup', 161, 500);
  await expect(stick).toBeHidden();
  expect(await stick.locator('.knob').evaluate(e => ({ left: (e as HTMLElement).style.left, top: (e as HTMLElement).style.top })))
    .toEqual({ left: '50%', top: '50%' });
});

test('button mode keeps the pill and arrows after changing from stick mode @mobile', async ({ page }) => {
  await startMatch(page, 'stick');
  await pointer(page, 'pointerdown', 110, 500);
  await pointer(page, 'pointerup', 110, 500);
  await page.click('#menubtn');
  await page.click('#p-settings');
  await page.click('#settings-tab-input');
  await page.locator('#c-tj .chip').first().click();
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
  await page.click('.modebtn[data-mode="bot"]');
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

  // A real drag on the left half must not move the box.
  const before = await stick.boundingBox();
  const h = page.viewportSize()!.height;
  await pointer(page, 'pointerdown', 150, h / 2);
  await pointer(page, 'pointermove', 190, h / 2 - 40);
  await expect(stick).toHaveClass(/active/);
  expect(await stick.boundingBox()).toEqual(before);
  await pointer(page, 'pointerup', 190, h / 2 - 40);
  await expect(stick).toBeVisible();

  // A native tap on the right half must make the blob jump, though #jumpbtn is visual only.
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 20_000 }).toBe('play');
  const ground = await page.evaluate(() => window.__wbDebug!.online.blobY(0));
  const w = page.viewportSize()!.width;
  await page.touchscreen.tap(w * 0.75, h / 2);
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.blobY(0)), { intervals: [30], timeout: 3000 }).toBeLessThan(ground - 20);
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
  await expect(page.locator('#help .touch')).toContainText('Nur Stick nach oben');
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

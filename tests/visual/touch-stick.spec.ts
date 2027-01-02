import { seedPage } from './boot-page';
import { expect, test, type Locator, type Page } from '../support/test';
import { PRESETS } from './presets';
import { startMatch, openPauseSettings } from './menu-entry';

test.use({ locale: 'de-DE' });

async function bootMatch(page: Page, touchJump: 'stick' | 'button', overrides: Record<string, unknown> = {}): Promise<void> {
  // Seed once per tab: sessionStorage survives reloads, so a reload test keeps what the UI saved.
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' }, clear: true }, ({ mode, extra }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.touchJump = mode;
    Object.assign(settings, extra);
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { mode: touchJump, extra: overrides });
  await page.goto('/dist/index.html?wbdebug=1');
  await startMatch(page);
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

// One person's cross stands at its place, on show, and takes the finger that lands on it (#3247).
test('stick-jump mode has a cross of four arrows and a matching hint @mobile', async ({ page }, testInfo) => {
  await bootMatch(page, 'stick');
  const hint = page.locator('.ghoststick');
  await expect(hint).toBeVisible();
  const ghost = await shape(hint);
  const stick = page.locator('#stick');
  await expect(stick).toBeVisible();
  const at = (await stick.boundingBox())!, cx = at.x + at.width / 2, cy = at.y + at.height / 2;
  await pointer(page, 'pointerdown', cx, cy);
  console.log('touch cross dimensions', { hint: ghost, stick: await shape(stick) });
  expect(ghost).toEqual({ width: '156px', height: '156px', radius: '0px', before: 'none', after: 'none' });
  expect(await shape(stick)).toEqual(ghost);
  await expect(stick.locator('.knob')).toBeHidden();
  await expect(stick.locator('.crossart .u')).toBeVisible();
  await expect(stick.locator('.crossart .d')).toBeHidden();

  for (const [dx, dy, arrows] of [[0, -51, 'u'], [-51, -51, 'ul'], [51, -51, 'ur'], [-51, 0, 'l'], [51, 0, 'r']] as const) {
    await pointer(page, 'pointermove', cx + dx, cy + dy);
    expect(await lit(stick)).toBe(arrows);
  }
  await pointer(page, 'pointermove', cx + 51, cy - 51);
  await page.screenshot({ path: testInfo.outputPath('cross-diagonal.png') });
  await pointer(page, 'pointerup', cx + 51, cy);
  await expect(stick).toBeVisible();
  expect(await lit(stick)).toBe('');
});

test('button mode keeps the pill and arrows after changing from stick mode @mobile', async ({ page }) => {
  await bootMatch(page, 'stick');
  await openPauseSettings(page, 'input');
  await page.locator('#c-tj .strip-opt').first().click();
  await page.click('#m-settings-back');
  await page.click('#p-resume');

  const pill = { width: '170px', height: '84px', radius: '42px', before: '"◀"', after: '"▶"' };
  // The pill stands at the bottom left.
  const y = page.viewportSize()!.height - 60;
  await pointer(page, 'pointerdown', 110, y);
  expect(await shape(page.locator('#stick'))).toEqual(pill);
  await pointer(page, 'pointermove', 161, y - 51);
  await expect(page.locator('#stick .knob')).toHaveCSS('left', '136px');
  await expect(page.locator('#stick .knob')).toHaveCSS('top', '42px');
  await pointer(page, 'pointerup', 161, y - 51);

  // Hints are refreshed at match start; resuming keeps the original hint's fade timer.
  await page.click('#menubtn');
  await page.click('#p-main');
  await startMatch(page);
  await expect(page.locator('.ghoststick')).toBeVisible();
  expect(await shape(page.locator('.ghoststick'))).toEqual(pill);
});

async function corner(el: Locator) {
  const r = await el.evaluate(e => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight }; });
  return { fromLeft: r.l, fromRight: r.w - r.r, fromBottom: r.h - r.b };
}

test('touch controls: defaults show the stick bottom-left and jump button bottom-right @mobile', async ({ page }) => {
  await bootMatch(page, 'button');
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

test('touch controls: the cross takes only its own taps @mobile', async ({ page }) => {
  await bootMatch(page, 'stick');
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

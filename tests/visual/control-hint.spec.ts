import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay, pickSetupInput } from './menu-entry';

test.use({ locale: 'de-DE' });

type Input = 'pad' | 'tilt';

async function start(page: Page, jump: 'button' | 'stick', fixed = true, autoHide = false, local = false, input?: Input) {
  const preset = { ...PRESETS[local ? 'twoPlayers' : 'player'] };
  const settings = { ...JSON.parse(preset['bv.settings']), touchJump: jump, touchFixed: fixed, touchAutoHide: autoHide };
  // Real activation paths: a connected pad takes side 0 via the gamepad poll, tilt is the chosen device with a granted-style API.
  if (input === 'tilt') {
    settings.devs = ['tilt', 'arrows'];
    settings.inputPreferences = { version: 1, choices: { 'profile:prof0001': ['tilt'] }, recovery: {}, deleted: [] };
    await page.addInitScript(() => {
      class OrientationEvent extends Event { static async requestPermission() { return 'granted'; } }
      Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: OrientationEvent });
    });
  }
  if (input === 'pad') {
    settings.devs = ['gamepad', 'arrows'];
    settings.inputPreferences = { version: 1, choices: { 'profile:prof0001': ['gamepad'] }, recovery: {}, deleted: [] };
  }
  if (input === 'pad') await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      index: 0, connected: true, id: 'Hint pad', mapping: 'standard', timestamp: 0,
      axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    }] });
  });
  preset['bv.settings'] = JSON.stringify(settings);
  await seedPage(page, { preset, clock: 'deterministic' });
  if (local) await page.addInitScript(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => {
      const result = mm(q);
      if (q === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
      return result;
    };
  });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, 30_000);
  await page.addStyleTag({ content: '.fly,.modebtn{animation:none!important}' });
  await page.evaluate(() => window.__tick(2));
  await openPlay(page);
  await page.click(`.modebtn[data-mode="${local ? '2p' : 'bot'}"]`);
  if (local) for (const slot of await page.locator('#m-slots > .slot').all()) {
    await pickSetupInput(slot.locator(':scope > .chips').last(), /Touch/);
  }
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.evaluate(() => window.__tick(1));
  await page.locator('#ctrlhint').evaluate(el => {
    for (const a of el.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 0; }
  });
}

async function rect(page: Page, selector: string) {
  return page.locator(selector).evaluate(el => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

/** Bottom edge (viewport y) of the fixed-control anchor, resolved from the same custom property the real controls use. */
async function anchorBottom(page: Page) {
  return page.locator('#ctrlhint').evaluate(el => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;width:0;height:0;bottom:var(--touch-bottom)';
    el.append(probe);
    const y = probe.getBoundingClientRect().bottom;
    probe.remove();
    return y;
  });
}

for (const jump of ['button', 'stick'] as const) for (const autoHide of [false, true]) {
  test(`fixed ${jump} hint matches controls, auto-hide ${autoHide} @mobile`, async ({ page }) => {
    await start(page, jump, true, autoHide);
    // Exercise native input through the visible hint; auto-hide controls acquire their fixed anchor on touch.
    const x = 85, y = page.viewportSize()!.height - 60;
    await page.touchscreen.tap(x, y);
    await page.locator('canvas').first().dispatchEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, bubbles: true });
    await expect(page.locator('#stick')).toHaveClass(/active/);
    const actual = await rect(page, '#stick'), ghost = await rect(page, '.ghoststick');
      expect(ghost).toEqual(actual);
    await expect(page.locator('.ghoststick')).toBeVisible();
    if (jump === 'button') {
      // The jump decoration is deliberately hidden with auto-hide on; its CSS box remains the anchor contract.
      const actualJump = await page.locator('#jumpbtn').evaluate(el => {
        const style = (el as HTMLElement).style, before = style.display;
        style.display = 'block';
        const r = el.getBoundingClientRect();
        style.display = before;
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      const ghostJump = await rect(page, '.ghostjump');
      expect(ghostJump).toEqual(actualJump);
      await expect(page.locator('.ghostjump')).toBeVisible();
      await page.touchscreen.tap(ghostJump.x + ghostJump.width / 2, ghostJump.y + ghostJump.height / 2);
      await expect(page.locator('#jumpbtn')).toHaveClass(/pressed/);
      await expect(page.locator('.jumpfx')).not.toHaveCount(0);
    } else {
      await expect(page.locator('#hintR')).toBeHidden();
      const motion = await page.locator('.ghostknob').evaluate(el => {
        const animation = el.getAnimations()[0];
        animation.currentTime = 0;
        const initial = el.getBoundingClientRect();
        animation.currentTime = 1200;
        const up = el.getBoundingClientRect();
        return { initial: { x: initial.x, y: initial.y }, up: { x: up.x, y: up.y } };
      });
      expect(motion.up.y).toBeLessThan(motion.initial.y);
      expect(motion.up.x).toBe(motion.initial.x);
    }
    expect(await page.locator('.ghoststick').evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#ctrlhint') !== null;
    })).toBe(false);
    await page.locator('canvas').first().dispatchEvent('pointerup', { pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, bubbles: true });
    await page.evaluate(() => window.__tick(177));
    await expect(page.locator('#ctrlhint')).not.toHaveClass(/\boff\b/);
    await page.evaluate(() => window.__tick(3));
    await expect(page.locator('#ctrlhint')).toHaveClass(/\boff\b/);
    await expect(page.locator('#ctrlhint')).toHaveCSS('opacity', '0');
  });
}

test('floating touch hints keep their hint boxes @mobile', async ({ page }) => {
  await start(page, 'button', false);
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/fixedctl/);
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintL'), right = await rect(page, '#hintR');
  expect(left.x).toBeCloseTo(viewport.width * 0.12, 1);
  expect(viewport.width - right.x - right.width).toBeCloseTo(viewport.width * 0.12, 1);
  // Floating hints sit 22% above the bottom edge, not on the fixed-control anchor.
  expect(viewport.height - (left.y + left.height)).toBeCloseTo(viewport.height * 0.22, 1);
  expect(viewport.height - (right.y + right.height)).toBeCloseTo(viewport.height * 0.22, 1);
  await expect(page.locator('.ghoststick')).toBeVisible();
  await expect(page.locator('.ghostjump')).toBeVisible();
  const stick = await rect(page, '.ghoststick'), jump = await rect(page, '.ghostjump');
  // Floating hints must not sit on the fixed-control anchor.
  const anchor = await anchorBottom(page);
  expect(stick.y + stick.height).toBeLessThan(anchor - 1);
  expect(jump.y + jump.height).toBeLessThan(anchor - 1);
  expect(stick.x).toBeGreaterThanOrEqual(left.x);
  expect(stick.x + stick.width).toBeLessThanOrEqual(left.x + left.width);
  expect(jump.x).toBeGreaterThanOrEqual(right.x);
  expect(jump.x + jump.width).toBeLessThanOrEqual(right.x + right.width);
});

test('hint flash lasts three seconds @mobile', async ({ page }) => {
  await start(page, 'button', false);
  await page.evaluate(() => window.__tick(178));
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/\boff\b/);
  await page.evaluate(() => window.__tick(2));
  await expect(page.locator('#ctrlhint')).toHaveClass(/\boff\b/);
});

test('local two-player keeps one hint in each half with fixed setting on @mobile', async ({ page }) => {
  await start(page, 'button', true, false, true);
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/fixedctl/);
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintL'), right = await rect(page, '#hintR');
  expect(left.x + left.width / 2).toBeLessThan(viewport.width / 2);
  expect(right.x + right.width / 2).toBeGreaterThan(viewport.width / 2);
  await expect(page.locator('.ghoststick')).toBeVisible();
  await expect(page.locator('.ghostjump')).toBeVisible();
  // Each ghost sits in its own half, and fixed controls do not move the hint.
  const stick = await rect(page, '.ghoststick'), jump = await rect(page, '.ghostjump');
  expect(stick.x + stick.width / 2).toBeLessThan(viewport.width / 2);
  expect(jump.x + jump.width / 2).toBeGreaterThan(viewport.width / 2);
  expect(viewport.height - (left.y + left.height)).toBeCloseTo(viewport.height * 0.22, 1);
});

async function hintRects(page: Page) {
  return { left: await rect(page, '#hintL'), right: await rect(page, '#hintR') };
}

// Same input environment with the fixed setting off is the reference: the setting must not move these hints.
test('fixed setting leaves keyboard hint placement unchanged @desktop', async ({ page, context }) => {
  // Every fixedctl rule sits inside (pointer:coarse), so this guards against a rule leaking out of that media query.
  await start(page, 'button', true);
  const fixed = await hintRects(page);
  await expect(page.locator('#ctrlhint')).toHaveClass(/fixedctl/);
  await expect(page.locator('#hintL .kbonly')).toBeVisible();
  await expect(page.locator('.ghoststick')).toBeHidden();
  const other = await context.newPage();
  // Both pages share the storage: the first page's started bot match would close the start of the second (#2407).
  await other.addInitScript(() => { localStorage.removeItem('bv.openMatch.v1'); });
  await start(other, 'button', false);
  await expect(other.locator('#ctrlhint')).not.toHaveClass(/fixedctl/);
  expect(fixed).toEqual(await hintRects(other));
  // Not on the touch anchor: the hint box bottom is not the fixed-control bottom edge.
  expect(fixed.left.y + fixed.left.height).not.toBeCloseTo(await anchorBottom(page), 1);
});

for (const input of ['pad', 'tilt'] as const) test(`fixed setting leaves ${input} hint placement unchanged @mobile`, async ({ page, context }) => {
  await start(page, 'stick', true, false, false, input);
  await expect(page.locator('#ctrlhint')).toHaveClass(new RegExp(`\\b${input}\\b`));
  await expect(page.locator('#ctrlhint')).toHaveClass(/fixedctl/);
  const fixed = await hintRects(page);
  const kind = input === 'pad' ? 'padonly' : 'tiltonly';
  await expect(page.locator(`#hintL .${kind}`)).toBeVisible();
  await expect(page.locator(`#hintR .${kind}`)).toBeVisible();
  await expect(page.locator('.ghoststick')).toBeHidden();
  const other = await context.newPage();
  // Both pages share the storage: the first page's started bot match would close the start of the second (#2407).
  await other.addInitScript(() => { localStorage.removeItem('bv.openMatch.v1'); });
  await start(other, 'stick', false, false, false, input);
  await expect(other.locator('#ctrlhint')).toHaveClass(new RegExp(`\\b${input}\\b`));
  await expect(other.locator('#ctrlhint')).not.toHaveClass(/fixedctl/);
  expect(fixed).toEqual(await hintRects(other));
  expect(fixed.left.y + fixed.left.height).not.toBeCloseTo(await anchorBottom(page), 1);
});

// #2160: a new player's first match keeps the hint until the first ball touch, both keyboard boxes on the own (left) half.
test('first match after onboarding holds the hint on the own half @desktop', async ({ page }) => {
  await page.clock.install();
  await page.goto('/dist/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await page.locator('#ob-new').click();
  await page.locator('#ob-go').click();
  await page.locator('#m-playbig').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.clock.runFor(3500);
  const hint = page.locator('#ctrlhint');
  await expect(hint).toHaveClass(/\bheld\b/);
  await expect(hint).not.toHaveClass(/\boff\b/);
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintL'), right = await rect(page, '#hintR');
  expect(left.x + left.width).toBeLessThanOrEqual(right.x);
  expect(right.x + right.width).toBeLessThan(viewport.width / 2);
  // The welcome toast closed with the screen change to the match.
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
});

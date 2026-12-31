import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay, pickSetupInput, settleHome } from './menu-entry';

test.use({ locale: 'de-DE' });

type Input = 'pad' | 'tilt' | 'arrows' | 'keys-swapped';

type Pair = readonly ['wasd' | 'arrows' | 'mouse' | 'gamepad', 'wasd' | 'arrows' | 'mouse' | 'gamepad'];

async function start(page: Page, jump: 'button' | 'stick', fixed = true, autoHide = false, local = false, input?: Input | Pair) {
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
  // #2645: one keyboard set alone, and two people with the sets swapped (arrows on the left side).
  if (input === 'arrows') {
    settings.devs = ['arrows', 'arrows'];
    settings.inputPreferences = { version: 1, choices: { 'profile:prof0001': ['arrows'] }, recovery: {}, deleted: [] };
  }
  if (input === 'keys-swapped') settings.devs = ['arrows', 'wasd'];
  if (Array.isArray(input)) settings.devs = [...input];
  if (input === 'pad' || input?.includes('gamepad')) await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      index: 0, connected: true, id: 'Hint pad', mapping: 'standard', timestamp: 0,
      axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    }] });
  });
  preset['bv.settings'] = JSON.stringify(settings);
  await seedPage(page, { preset, clock: 'deterministic' });
  const touchPair = local && !input;
  if (touchPair) await page.addInitScript(() => {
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
  await clickTile(page, `.modebtn[data-mode="${local ? '2p' : 'bot'}"]`);
  if (touchPair) for (const slot of await page.locator('#m-slots > .slot').all()) {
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
  // The ghosts keep moving through the fade and stop with it (#3160).
  const running = () => page.locator('#ctrlhint').evaluate(el => el.getAnimations({ subtree: true }).filter(a => a instanceof CSSAnimation).length);
  expect(await running()).toBeGreaterThan(0);
  await page.evaluate(() => window.__tick(25));
  await expect(page.locator('#ctrlhint')).toBeHidden();
  expect(await running()).toBe(0);
});

/**
 * The legend leaves the wobbles free (#2645). The court (800 x 600) is fitted and centred: a standing head ends 107 units
 * below the centre and the ground lies at 200. A window wider than 4:3 has the legend above the heads, a narrower one
 * below the feet, on the free sand under the court.
 */
function expectClearOfWobbles(page: Page, box: { y: number; height: number }): void {
  const { width, height } = page.viewportSize()!;
  const unit = Math.min(width / 800, height / 600);
  if (width / height > 4 / 3) expect(box.y + box.height).toBeLessThan(height / 2 + 107 * unit);
  else expect(box.y).toBeGreaterThan(height / 2 + 200 * unit);
}

// #2645: two people at one device get one legend per court half, each with the controls of that side only.
test('local two-player shows one touch legend in each half, clear of the wobbles, with fixed setting on @mobile', async ({ page }) => {
  await start(page, 'button', true, false, true);
  const hint = page.locator('#ctrlhint');
  await expect(hint).toHaveClass(/\btwo\b/);
  await expect(hint).not.toHaveClass(/fixedctl/);
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintP1'), right = await rect(page, '#hintP2');
  expect(left.x).toBeGreaterThanOrEqual(0);
  expect(left.x + left.width).toBeLessThanOrEqual(viewport.width / 2);
  expect(right.x).toBeGreaterThanOrEqual(viewport.width / 2);
  expect(right.x + right.width).toBeLessThanOrEqual(viewport.width);
  for (const side of ['#hintP1', '#hintP2']) {
    await expect(page.locator(`${side} .hintrow`)).toHaveCount(2);
    await expect(page.locator(`${side} .key`)).toHaveText(['Ziehen', 'Tippen']);
    await expect(page.locator(`${side} .key`).first()).toBeVisible();
  }
  // The move and jump boxes of a single player, and their ghost graphics, are not shown to two people.
  await expect(page.locator('#hintL')).toBeHidden();
  await expect(page.locator('#hintR')).toBeHidden();
  await expect(page.locator('.ghoststick')).toBeHidden();
  await expect(page.locator('.ghostjump')).toBeHidden();
  // The faces stay free: both legends are clear of the wobbles.
  expectClearOfWobbles(page, left);
  expectClearOfWobbles(page, right);
  await expect(page.locator('#help .touch')).toHaveText('Linke Hälfte = P1, rechte Hälfte = P2: Finger ziehen = laufen · zweiter Finger oder kurz tippen = springen');
});

test('local two-player legends and help line follow the device of each side @desktop', async ({ page }) => {
  await start(page, 'button', false, false, true, 'keys-swapped');
  await expect(page.locator('#ctrlhint')).toHaveClass(/\btwo\b/);
  // Arrows steer the left side here, WASD the right: the legends follow the assignment.
  await expect(page.locator('#hintP1 .key')).toHaveText(['←', '→', '↑']);
  await expect(page.locator('#hintP2 .key')).toHaveText(['A', 'D', 'W', 'Leertaste']);
  await expect(page.locator('#ctrlhint .key:has(.inline-icon):visible')).toHaveCount(0);   // no mouse, pad or touch legend
  await expect(page.locator('#hintL')).toBeHidden();
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintP1'), right = await rect(page, '#hintP2');
  expect(left.x + left.width).toBeLessThanOrEqual(viewport.width / 2);
  expect(right.x).toBeGreaterThanOrEqual(viewport.width / 2);
  expectClearOfWobbles(page, left);
  expectClearOfWobbles(page, right);
  await expect(page.locator('#helpkb')).toHaveText('P1: ← → bewegen, ↑ springen · P2: A D bewegen, W Leertaste springen · Esc = Pause');
});

// #2645: in a narrow portrait window the half-wide legends wrap to several rows. Above the heads they covered the
// upper court; they start under the sand line there, so the score (top) and the serve ball stay free.
test('narrow portrait window puts both legends under the court, clear of serve ball and score @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await start(page, 'button', false, false, true, 'keys-swapped');
  await expect(page.locator('#ctrlhint')).toHaveClass(/\btwo\b/);
  const unit = Math.min(320 / 800, 568 / 600), ground = 568 / 2 + 200 * unit, ballBottom = 568 / 2 - 100 * unit + 30 * unit;
  const left = await rect(page, '#hintP1'), right = await rect(page, '#hintP2');
  const help = await rect(page, '#help');
  for (const box of [left, right]) {
    expect(box.height).toBeGreaterThan(0);
    expect(box.y).toBeGreaterThan(ground);        // under the players' feet: the court, the ball and the score are above
    expect(box.y).toBeGreaterThan(ballBottom);    // serve ball at court (200, 200)
    expect(box.y + box.height).toBeLessThanOrEqual(help.y);   // and it does not run into the help line
  }
  expect(left.x).toBeGreaterThanOrEqual(0);
  expect(left.x + left.width).toBeLessThanOrEqual(160);
  expect(right.x).toBeGreaterThanOrEqual(160);
  expect(right.x + right.width).toBeLessThanOrEqual(320);
});

// #3060: a 4:3 window has little sand under the court; the legends ended 30 px below a 1024 x 768 window.
const PAIR_SIZES = [[1024, 768], [1280, 800], [1180, 820], [844, 390], [390, 844], [320, 568]] as const;
const PAIRS: readonly Pair[] = [['wasd', 'arrows'], ['arrows', 'mouse'], ['mouse', 'gamepad'], ['gamepad', 'wasd']];   // each device once per side
for (const pair of PAIRS) test(`legends of ${pair.join(' and ')} stay inside the window, clear of the wobbles @desktop`, async ({ page }) => {
  await start(page, 'button', false, false, true, pair);
  await expect(page.locator('#ctrlhint')).toHaveClass(/\btwo\b/);
  for (const [width, height] of PAIR_SIZES) await test.step(`${width}x${height}`, async () => {
    await page.setViewportSize({ width, height });
    // The resize handler sets the height that places the legends, in an animation frame of the test clock.
    await expect.poll(() => page.evaluate(() => { window.__tick(1); return document.body.style.getPropertyValue('--app-height'); })).toBe(`${height}px`);
    const boxes = [await rect(page, '#hintP1'), await rect(page, '#hintP2')];
    const help = await rect(page, '#help');
    for (const [i, box] of boxes.entries()) {
      expect.soft(box.height).toBeGreaterThan(0);
      expect.soft(box.y).toBeGreaterThanOrEqual(0);
      expect.soft(box.y + box.height, `bottom of legend ${i + 1} at ${width}x${height}`).toBeLessThanOrEqual(height);
      expect.soft(box.y + box.height, `legend ${i + 1} above the help line at ${width}x${height}`).toBeLessThanOrEqual(help.y);
      expect.soft(box.x).toBeGreaterThanOrEqual(i * width / 2);
      expect.soft(box.x + box.width).toBeLessThanOrEqual((i + 1) * width / 2);
      expectClearOfWobbles(page, box);
    }
  });
});

test('solo legend and help line name only the chosen keyboard set, above the head @desktop', async ({ page }) => {
  await start(page, 'button', false, false, false, 'arrows');
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/\btwo\b/);
  await expect(page.locator('#hintL .kbonly .key')).toHaveText(['←', '→']);
  await expect(page.locator('#hintR .kbonly .key')).toHaveText(['↑']);
  await expect(page.locator('#hintP1')).toBeHidden();
  await expect(page.locator('#helpkb')).toHaveText('← → bewegen, ↑ springen · Esc = Pause');
  const { left, right } = await hintRects(page);
  expectClearOfWobbles(page, left);
  expectClearOfWobbles(page, right);
  // White text on the ink plate: no see-through text over the sand any more.
  expect(await page.locator('#help').evaluate(el => { const c = getComputedStyle(el); return [c.opacity, c.color, c.backgroundColor]; }))
    .toEqual(['1', 'rgb(255, 255, 255)', 'rgba(29, 35, 64, 0.78)']);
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
  await settleHome(page);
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
  // #2645: the held boxes are clear of the new player's wobble.
  expectClearOfWobbles(page, left);
  expectClearOfWobbles(page, right);
  // The welcome toast closed with the screen change to the match.
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
});

/** The help texts a player sees now; a hint that is hidden, waits or has faded is not one of them. */
async function shownHints(page: Page) {
  return page.evaluate(() => ['#hintL', '#hintR', '#rotate-hint', '#help'].flatMap(selector => {
    const el = document.querySelector(selector)!;
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return [{ selector, left, right, top, bottom }];
  }));
}

// #3158: the real match without the debug hook, which keeps the hint to turn the phone off.
test('first match on an upright phone shows one hint at a time, the pictures first @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await page.goto('/dist/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await page.locator('#ob-new').click();
  await page.locator('#ob-go').click();
  await settleHome(page);
  await page.locator('#m-playbig').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.clock.runFor(500);
  await expect(page.locator('#ctrlhint')).toHaveClass(/\bheld\b/);
  const pictures = await shownHints(page);
  expect(pictures.map(hint => hint.selector)).toEqual(['#hintL', '#hintR']);
  expect(pictures[0].right).toBeLessThanOrEqual(pictures[1].left);
  // The pictures go with the first ball touch, which comes without a move: the ball falls on the player at the serve.
  const turn = page.locator('#rotate-hint');
  await expect.poll(async () => { await page.clock.runFor(500); return turn.isVisible(); }, { timeout: 20_000 }).toBe(true);
  // The fade runs on the browser's own clock, not on the test clock.
  await expect.poll(async () => (await shownHints(page)).map(hint => hint.selector)).toEqual(['#rotate-hint']);
  await page.locator('#rotate-hint-close').click();
  expect((await shownHints(page)).map(hint => hint.selector)).toEqual(['#help']);
});

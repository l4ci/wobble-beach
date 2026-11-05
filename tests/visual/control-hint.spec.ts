import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { waitForBuildBoot } from './wait-for-state';

test.use({ locale: 'de-DE' });

async function start(page: Page, jump: 'button' | 'stick', fixed = true, autoHide = false, local = false) {
  const preset = { ...PRESETS[local ? 'twoPlayers' : 'player'] };
  preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), touchJump: jump, touchFixed: fixed, touchAutoHide: autoHide });
  await page.addInitScript(preset => { Object.assign(window, { __preset: preset }); }, preset);
  await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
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
  await page.click('#m-playbig');
  await page.click(`.modebtn[data-mode="${local ? '2p' : 'bot'}"]`);
  if (local) for (const slot of await page.locator('#m-slots > .slot').all()) {
    await slot.locator(':scope > .chips').last().getByRole('button', { name: /Touch/ }).click();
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

for (const jump of ['button', 'stick'] as const) for (const autoHide of [false, true]) {
  test(`fixed ${jump} hint matches controls, auto-hide ${autoHide} @mobile`, async ({ page }, info) => {
    await start(page, jump, true, autoHide);
    // Exercise native input through the visible hint; auto-hide controls acquire their fixed anchor on touch.
    const x = 85, y = page.viewportSize()!.height - 60;
    await page.touchscreen.tap(x, y);
    await page.locator('canvas').first().dispatchEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, bubbles: true });
    await expect(page.locator('#stick')).toHaveClass(/active/);
    const actual = await rect(page, '#stick'), ghost = await rect(page, '.ghoststick');
    console.log('hint geometry', { jump, autoHide, actual, ghost });
    console.log('jump hint size', await page.locator('.ghostjump').evaluate(el => {
      const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height };
    }));
    await page.screenshot({ path: info.outputPath('control-hint.png') });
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
      console.log('jump hint geometry', { autoHide, actual: actualJump, ghost: ghostJump });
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
  await expect(page.locator('.ghoststick')).toBeVisible();
  await expect(page.locator('.ghostjump')).toBeVisible();
});

test('hint flash lasts three seconds @mobile', async ({ page }) => {
  await start(page, 'button', false);
  await page.evaluate(() => window.__tick(178));
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/\boff\b/);
  await page.evaluate(() => window.__tick(2));
  await expect(page.locator('#ctrlhint')).toHaveClass(/\boff\b/);
  console.log('hint flash duration', '3000 ms (visible at 179 ticks, off at 181 ticks)');
});

test('local two-player keeps one hint in each half with fixed setting on @mobile', async ({ page }) => {
  await start(page, 'button', true, false, true);
  await expect(page.locator('#ctrlhint')).not.toHaveClass(/fixedctl/);
  const viewport = page.viewportSize()!;
  const left = await rect(page, '#hintL'), right = await rect(page, '#hintR');
  console.log('local hints per half', { left: Number(left.x + left.width / 2 < viewport.width / 2), right: Number(right.x + right.width / 2 > viewport.width / 2) });
  expect(left.x + left.width / 2).toBeLessThan(viewport.width / 2);
  expect(right.x + right.width / 2).toBeGreaterThan(viewport.width / 2);
  await expect(page.locator('.ghoststick')).toBeVisible();
  await expect(page.locator('.ghostjump')).toBeVisible();
});

test('fixed setting leaves keyboard hint placement unchanged @desktop', async ({ page }) => {
  await start(page, 'button');
  const before = await rect(page, '#hintL');
  await page.locator('#ctrlhint').evaluate(el => el.classList.remove('fixedctl'));
  expect(await rect(page, '#hintL')).toEqual(before);
  await expect(page.locator('#hintL .kbonly')).toBeVisible();
  await expect(page.locator('.ghoststick')).toBeHidden();
});

for (const input of ['pad', 'tilt']) test(`fixed setting leaves ${input} hint placement unchanged @mobile`, async ({ page }) => {
  await start(page, 'stick');
  // Isolate CSS mode precedence: input detection owns these classes independently of the touch layout.
  await page.locator('#ctrlhint').evaluate((el, input) => el.classList.add(input), input);
  const before = { left: await rect(page, '#hintL'), right: await rect(page, '#hintR') };
  await page.locator('#ctrlhint').evaluate(el => el.classList.remove('fixedctl'));
  expect({ left: await rect(page, '#hintL'), right: await rect(page, '#hintR') }).toEqual(before);
  await expect(page.locator(`#hintL .${input === 'pad' ? 'padonly' : 'tiltonly'}`)).toBeVisible();
  await expect(page.locator(`#hintR .${input === 'pad' ? 'padonly' : 'tiltonly'}`)).toBeVisible();
  await expect(page.locator('.ghoststick')).toBeHidden();
});

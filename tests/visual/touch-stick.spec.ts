import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';

test.use({ locale: 'de-DE' });

async function startMatch(page: Page, touchJump: 'stick' | 'button'): Promise<void> {
  await page.addInitScript(({ preset, mode }) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.touchJump = mode;
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  }, { preset: PRESETS.player, mode: touchJump });
  await page.goto('/dist/index.html');
  await page.click('#m-playbig');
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
  await page.click('#settings-button');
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

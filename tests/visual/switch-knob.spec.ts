import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

async function openSettings(page: Page) {
  await page.addInitScript(preset => {
    for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
  }, PRESETS.player);
  await page.goto('/dist/index.html');
  await page.evaluate(() => document.fonts.ready);
  await page.click('#settings-button');
  await page.click('#settings-tab-sound');
  await finishAnimations(page);
}

const centre = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** The switch's white knob sits inside the pill; the check mark (on) is centred in it, hidden (off). */
async function checkSwitch(page: Page) {
  const sw = page.locator('#c-sound .swt');
  for (const on of [false, true]) {
    if ((await sw.getAttribute('aria-checked') === 'true') !== on) { await sw.click(); await finishAnimations(page); }
    await page.mouse.move(0, 0);
    const pill = (await sw.boundingBox())!, knob = (await sw.locator('.swknob').boundingBox())!;
    expect(knob.y, 'knob inside pill (top)').toBeGreaterThanOrEqual(pill.y);
    expect(knob.y + knob.height, 'knob inside pill (bottom)').toBeLessThanOrEqual(pill.y + pill.height);
    expect(knob.x).toBeGreaterThanOrEqual(pill.x);
    expect(knob.x + knob.width).toBeLessThanOrEqual(pill.x + pill.width);
    const mark = (await sw.locator('.swknob svg').boundingBox())!;
    expect(Math.abs(centre(mark).x - centre(knob).x)).toBeLessThanOrEqual(1);
    expect(Math.abs(centre(mark).y - centre(knob).y)).toBeLessThanOrEqual(1);
    await expect(sw.locator('.swknob svg')).toHaveCSS('opacity', on ? '1' : '0');
  }
}

test('switch check mark is centred inside the knob @desktop', async ({ page }) => { await openSettings(page); await checkSwitch(page); });
test('switch check mark is centred inside the knob on phone @mobile', async ({ page }) => { await openSettings(page); await checkSwitch(page); });

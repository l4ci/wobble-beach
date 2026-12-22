import { expect, test, type Page } from '@playwright/test';
import { bootPage } from './boot-page';
import { PRESETS } from './presets';

const canvas = (page: Page) => page.evaluate(() => { window.__tick(1); return document.querySelector<HTMLCanvasElement>('#c')!.toDataURL(); });
const goTo = async (page: Page, path: string, id: string) => {
  await page.evaluate(path => { location.hash = path; }, path);
  await expect(page.locator(id)).toHaveJSProperty('hidden', false);
};

test('Play and back keep the time of day (#2800) @desktop @mobile', async ({ page }) => {
  await bootPage(page, { preset: PRESETS.player, clock: 'deterministic', pins: { daytime: 'night', ticks: 40 } });
  const daytime = () => page.evaluate(() => window.__wbDebug!.session().daytime);
  await goTo(page, '/play', '#m-sub'); expect(await daytime()).toBe('night');
  await goTo(page, '', '#m-step1'); expect(await daytime()).toBe('night');
});

test('the scenery settings apply behind a menu panel (#2800) @desktop', async ({ page, context }) => {
  const shot = async (off?: string) => {
    const p = await context.newPage(), settings = JSON.parse(PRESETS.player['bv.settings']!);
    settings.fx = { ...settings.fx, sun: true, clouds: true, sea: true, shadows: true, ...(off ? { [off]: false } : {}) };
    await bootPage(p, { preset: { ...PRESETS.player, 'bv.settings': JSON.stringify(settings) }, clock: 'deterministic', pins: { ticks: 40 } });
    await goTo(p, '/play', '#m-sub');
    const image = await canvas(p); await p.close();
    return image;
  };
  const all = await shot();
  expect(await shot(), 'the same settings paint the same beach').toBe(all);
  for (const off of ['sun', 'clouds', 'sea', 'shadows']) expect(await shot(off) === all, `${off} off changes the beach`).toBe(false);
});

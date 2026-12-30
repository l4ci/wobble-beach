import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';

async function seed(page: Page) {
  await page.goto('/dist/index.html');
  await seedPage(page, { preset: PRESETS.player, now: true, clear: true }, () => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    settings.fullscreenOffered = true;
    settings.lastPlayedMode = 'online';   // Again: Online shows the search (#3080)
    localStorage.setItem('bv.settings', JSON.stringify(settings));
  });
  await page.reload();
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
}

// #1750: the home nav slides in under a held mouse button. The press lands on an entry, the release beside it after the slide,
// and the click went to their common ancestor, so the entry never opened (measured: a 90 ms click from the start delay to 140 ms into the slide, in
// Chromium and WebKit; touch taps opened). The entrance is held 100 ms in and finished by hand between press and release, so the
// entry moves away from the pointer without depending on real time.
for (const [entry, screen] of [['#m-playbig', '#m-sub'], ['#m-inv1', '#m-inventory'], ['#m-quests', '#m-quests-screen'], ['#m-again', '#m-online-status']] as const) {
  test(`a press during the home entrance opens ${entry} @desktop`, async ({ page }) => {
    await seed(page);
    const point = await page.locator(entry).evaluate(el => {
      for (const a of el.closest('.fly')!.getAnimations()) { a.pause(); a.currentTime = Number(a.effect!.getTiming().delay) + 100; }
      const box = el.getBoundingClientRect();
      return { x: box.right - 4, y: box.top + box.height / 2 };
    });
    const under = (sel: string) => page.evaluate(({ x, y, sel }) => !!document.elementFromPoint(x, y)?.closest(sel), { ...point, sel });
    expect(await under(entry), 'the press starts on the entry').toBe(true);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.locator(entry).evaluate(el => { for (const a of el.closest('.fly')!.getAnimations()) a.finish(); });
    expect(await under(entry), 'the entrance moved the entry away from the pointer').toBe(false);
    await page.mouse.up();
    // The PLAY panel stands on the home screen, which stays (#3084); every other screen replaces it.
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', screen !== '#m-sub');
    await expect(page.locator(screen)).toHaveJSProperty('hidden', false);
  });
}

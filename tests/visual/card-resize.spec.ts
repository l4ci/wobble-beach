import { expect, test, type Page } from '@playwright/test';
import { buildUrl, openScenario } from './scenario-page';
import { SCENARIOS, finishAnimations, setViewport } from './scenarios';

// #2723: the window limits of a menu card follow a resize without a reload, in both directions.
test('a resized window gives the card the limits of a fresh start at that size @desktop', async ({ browser }, info) => {
  const scenario = SCENARIOS.find(s => s.name === 'setup-tournament')!;
  const read = async (page: Page) => {
    await finishAnimations(page);   // the opening panel is drawn smaller than its layout box
    return page.locator('#cardwrap').evaluate(card => {
      const r = card.getBoundingClientRect();
      return { max: Math.round(Number.parseFloat(getComputedStyle(card).maxHeight)), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) };
    });
  };
  const sizes = [{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }, { width: 960, height: 600 }, { width: 1280, height: 800 }];
  const fresh = [];
  for (const viewport of sizes) {
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport });
    fresh.push(await read(page)); await context.close();
  }
  expect(new Set(fresh.map(f => f.max)).size, 'the sizes have different limits').toBeGreaterThan(1);
  const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario));
  try {
    for (const [i, viewport] of sizes.entries()) {
      await setViewport(page, viewport);
      await expect.poll(() => read(page), `${viewport.width}x${viewport.height}`).toEqual(fresh[i]);
      expect(fresh[i].bottom, 'inside the window').toBeLessThanOrEqual(viewport.height);
    }
  } finally { await context.close(); }
});

import { openCase as navigateCase } from './open-case';
import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

const cells = (page: Page) => page.locator('#preview figure[data-state]');
const white = 'rgb(255, 255, 255)';

test('an atom case renders each declared state alone on a white sheet, one labelled iframe per state', async ({ page }) => {
  await navigateCase(page, 'foundation-buttons');
  const states = ['primary', 'chip', 'native-disabled', 'aria-disabled'];
  await expect(page.locator('#preview iframe')).toHaveCount(states.length);
  await expect(cells(page)).toHaveCount(states.length);
  for (const state of states) {
    const cell = page.locator(`#preview figure[data-state="${state}"]`);
    await expect(cell.locator('figcaption')).toBeVisible();
    await expect(cell.locator('figcaption')).toHaveText(state);
    await expect(cell.locator('iframe')).toHaveAttribute('src', /sheet=white/);
    const frame = cell.frameLocator('iframe');
    await expect(frame.locator('body')).toHaveCSS('background-color', white);
    await expect(frame.locator('#m-title')).toBeHidden();
    await expect(frame.locator('#cardwrap')).toHaveCSS('border-top-width', '0px');
    const painted = await frame.locator('#c').evaluate((canvas: HTMLCanvasElement) =>
      getComputedStyle(canvas).display !== 'none' && canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(byte => byte !== 0));
    expect(painted, `${state}: no backdrop canvas is painted`).toBe(false);
  }
  // Exactly that state shows: the disabled-button cell holds the disabled button but not the primary one.
  const disabled = page.locator('figure[data-state="native-disabled"]').frameLocator('iframe');
  await expect(disabled.locator('button:disabled')).toBeVisible();
  await expect(disabled.locator('button.primary')).toBeHidden();
  await expect(page.locator('#expectations li[data-state="native-disabled"]')).toHaveAttribute('data-status', 'pass');
});

test('a composition keeps one frame with the game context behind it', async ({ page }) => {
  await navigateCase(page, 'settings-default');
  await expect(page.locator('#preview iframe')).toHaveCount(1);
  await expect(cells(page)).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('#m-title')).toHaveText('Einstellungen');
  const painted = await frame.locator('#c').evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(byte => byte !== 0));
  expect(painted, 'the noon backdrop is painted behind the composition').toBe(true);
  await expect(frame.locator('body')).not.toHaveCSS('background-color', white);
});

test('catalog fits offscreen wardrobe previews and verifies them without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateCase(page, 'wardrobe-sizes');
  const last = cells(page).last();
  await expect(last).not.toBeInViewport();
  await expect(last.locator('iframe')).toHaveAttribute('width', '1280');
  await expect(page.locator('#check-summary')).toHaveAttribute('data-result', 'pass');
  expect(await page.locator('#preview').evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
});

// #2959: WebKit zooms container units twice, which the frame has to correct as the game does (app/viewport.ts).
test('long numbers stay in their statistics tile where the menu is zoomed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openVerifiedFrame(page, 'stats-numbers', 'high', 'noon', { locale: 'en' });
  await page.evaluate(() => document.fonts.ready);
  // Both tabs (#3258): a hidden tile measures as zero, so each is measured while it shows.
  for (const [tab, least] of [['highlights', 3], ['all', 9]] as const) {
    await page.locator(`#st-tab-${tab}`).click();
    const tiles = page.locator(`#st-${tab} .st-tile b`);
    await expect(tiles.first()).toBeVisible();
    const over = await tiles.evaluateAll(all => all.map(b => { const run = document.createRange(); run.selectNodeContents(b); return Math.round(run.getBoundingClientRect().right - b.parentElement!.getBoundingClientRect().right); }));
    expect(over.length).toBeGreaterThanOrEqual(least);
    expect(Math.max(...over)).toBeLessThanOrEqual(0);
  }
});

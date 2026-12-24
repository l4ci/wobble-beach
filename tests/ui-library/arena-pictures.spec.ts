import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/** The environment tab of the solo setup at one window size, unscrolled, with its preview painted (#2815). */
async function environmentTab(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'setup-custom-rules', 'environment-tab', 'noon', { locale: 'de' });
  await expect(page.locator('#pv-cu-arena > canvas')).toBeVisible();
  await expect(page.locator('.cardwrap > .scroll-fade-edge[data-edge=b]')).toHaveAttribute('data-on');
  expect(await page.locator('#m-step2').evaluate(card => card.scrollTop)).toBe(0);
}
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

test('the preview adds no height on a desktop: all eight rows show without scrolling', async ({ page }) => {
  await environmentTab(page, 1280, 800);
  const rows = page.locator('#panel-cu-environment > .row');
  await expect(rows).toHaveCount(8);
  const tops = await rows.evaluateAll(list => list.map(row => row.getBoundingClientRect().top));
  // The rows keep the even steps they have without a picture, so the last one ends where it did.
  const step = tops[7] - tops[6];
  for (let i = 1; i < 8; i++) expect(Math.abs(tops[i] - tops[i - 1] - step), `row ${i}`).toBeLessThan(.5);
  const last = await box(page, '#r-cu-jump'), fade = await box(page, '.cardwrap > .scroll-fade-edge[data-edge=b]');
  // The last row touches the clear end of the fade by 3.4 px, as it does without the picture.
  expect(last.y + last.height - fade.y).toBeLessThan(4);
});

test('the whole preview shows beside the arena row on a phone in landscape', async ({ page }) => {
  await environmentTab(page, 844, 390);
  const preview = await box(page, '#pv-cu-arena'), arena = await box(page, '#r-cu-arena'), tabs = await box(page, '#tabs-cu-');
  const fade = await box(page, '.cardwrap > .scroll-fade-edge[data-edge=b]');
  expect(preview.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
  expect(preview.y + preview.height).toBeLessThanOrEqual(fade.y);
  expect(preview.x + preview.width).toBeLessThanOrEqual(arena.x);
  expect(Math.abs(preview.y + preview.height / 2 - arena.y - arena.height / 2)).toBeLessThanOrEqual(2);
});

for (const [width, height] of [[1280, 800], [844, 390]]) test(`the narrow lobby column keeps the preview above its rows at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'online-lobby', 'custom-rules', 'noon', { locale: 'de' });
  await page.locator('#tab-olcu-environment').click();
  await expect(page.locator('#pv-olcu-arena > canvas')).toBeVisible();
  const preview = await box(page, '#pv-olcu-arena'), arena = await box(page, '#r-olcu-arena');
  expect(preview.y + preview.height).toBeLessThanOrEqual(arena.y);
  for (const key of ['arena', 'daytime']) {
    const label = await box(page, `#l-olcu-${key}`), control = await box(page, `#olcu-${key} .dd-btn`);
    expect(label.x + label.width, key).toBeLessThanOrEqual(control.x);
  }
});

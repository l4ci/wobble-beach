import { expect, test, type Page } from '../support/test';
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

test('the preview adds no height on a desktop: all eight rows keep even steps', async ({ page }) => {
  await environmentTab(page, 1280, 800);
  const rows = page.locator('#panel-cu-environment .card-row');
  await expect(rows).toHaveCount(8);
  const tops = await rows.evaluateAll(list => list.map(row => row.getBoundingClientRect().top));
  const step = tops[7] - tops[6];
  for (let i = 1; i < 8; i++) expect(Math.abs(tops[i] - tops[i - 1] - step), `row ${i}`).toBeLessThan(.5);
});

test('the whole preview shows beside its two rows on a phone in landscape', async ({ page }) => {
  await environmentTab(page, 844, 390);
  await page.locator('#cu-arena .dd-btn').evaluate(el => { el.scrollIntoView({ block: 'nearest' }); });
  await page.locator('#cu-daytime .dd-btn').evaluate(el => { el.scrollIntoView({ block: 'nearest' }); });
  const preview = await box(page, '#pv-cu-arena'), arena = await box(page, '#r-cu-arena'), daytime = await box(page, '#r-cu-daytime');
  const tabs = await box(page, '#tabs-cu-'), actions = await box(page, '#m-step2 > .actions');
  expect(preview.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
  expect(preview.y + preview.height).toBeLessThanOrEqual(actions.y);
  expect(preview.x + preview.width).toBeLessThanOrEqual(arena.x);
  expect(preview.y).toBeGreaterThanOrEqual(arena.y);
  expect(preview.y + preview.height).toBeLessThanOrEqual(daytime.y + daytime.height);
});

for (const [width, height] of [[1280, 800], [844, 390]]) test(`the lobby keeps the preview clear of its rows at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'online-lobby', 'custom-rules', 'noon', { locale: 'de' });
  await page.locator('#tab-olcu-environment').click();
  await expect(page.locator('#pv-olcu-arena > canvas')).toBeVisible();
  const preview = await box(page, '#pv-olcu-arena'), arena = await box(page, '#r-olcu-arena');
  // One column since #3257: as wide as the setup, so the picture stands beside its two rows.
  expect(preview.x + preview.width).toBeLessThanOrEqual(arena.x);
  for (const key of ['arena', 'daytime']) {
    const label = await box(page, `#l-olcu-${key}`), control = await box(page, `#olcu-${key} .dd-btn`);
    expect(label.x + label.width, key).toBeLessThanOrEqual(control.x);
  }
});

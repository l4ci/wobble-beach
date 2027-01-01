/** The free strip under the system bar on the front display of the iPhone Duo (#3264), and two screens without one. */
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';

const DUO = { width: 466, height: 678, insets: { top: 0, right: 84, bottom: 34, left: 0 } };
const STRIP_LEFT = DUO.width - DUO.insets.right, STRIP_TOP = 260;
const OTHERS = [
  { width: 393, height: 740, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
  { width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
];
const TOUCH = { touchFixed: true, touchAutoHide: false, touchJump: 'button' };

async function boot(page: Page, { width, height, insets } = DUO): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'seeded' }, clear: true }, extra => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, ...extra }));
  }, TOUCH);
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await expect(page.locator('#m-playbig')).toBeVisible();
}

const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

/** Every button that reaches into the strip above `STRIP_TOP`. */
const blocked = (page: Page) => page.evaluate(([left, top]) => [...document.querySelectorAll('button')]
  .filter(el => { const r = el.getBoundingClientRect(); return el.checkVisibility() && r.width > 0 && r.right > left && r.top < top; })
  .map(el => el.id || el.className), [STRIP_LEFT, STRIP_TOP]);

async function openEditor(page: Page): Promise<void> {
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await page.click('#settings-arrange');
  await expect(page.locator('#m-touch')).toBeVisible();
}

test.describe('iPhone Duo strip (#3264)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'the insets are set over CDP');
  test.use({ hasTouch: true, isMobile: true });

  test('home: settings, news and watch stand in the strip, below the system bar', async ({ page }) => {
    await boot(page);
    let below = STRIP_TOP;
    for (const selector of ['#settings-button', '#m-news-icon', '#m-replays1']) {
      const b = await box(page, selector);
      expect(b.width, selector).toBeGreaterThanOrEqual(44);
      expect(b.height, selector).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width / 2, selector).toBeCloseTo(STRIP_LEFT + DUO.insets.right / 2, 0);
      expect(b.y, selector).toBeGreaterThanOrEqual(below);
      below = b.y + b.height;
    }
    expect(await blocked(page)).toEqual([]);
    for (const letters of await page.locator('#m-brand .logo .w').all()) {
      const right = await letters.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect().right; });
      expect(right, 'the logo ends beside the system bar').toBeLessThanOrEqual(STRIP_LEFT);
    }
  });

  test('play panel: full width below the system bar, and the cog stays reachable', async ({ page }) => {
    await boot(page);
    await page.click('#m-playbig');
    const board = page.locator('#m-sub .play-board');
    await expect(board).toHaveClass(/strip-wide/);
    const b = await box(page, '#m-sub .play-board');
    expect(b.x).toBe(12);
    expect(b.x + b.width).toBe(DUO.width - 12);
    expect(b.y).toBeGreaterThanOrEqual(STRIP_TOP);
    await expect(page.locator('#settings-button')).toBeInViewport();
    expect((await box(page, '#settings-button')).y).toBeLessThan(60);
    expect(await blocked(page)).toEqual([]);
  });

  test('editor: the jump button uses the strip and cannot be dropped into the blocked part', async ({ page }) => {
    await boot(page);
    await openEditor(page);
    expect(await blocked(page)).toEqual([]);
    const jump = '#m-touch [data-te="jump"]';
    expect((await box(page, jump)).x + (await box(page, jump)).width).toBeCloseTo(DUO.width - 24, 0);
    for (const y of [400, 270]) {
      const from = await box(page, jump);
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(DUO.width - 5, y, { steps: 5 });
      await page.mouse.up();
      const to = await box(page, jump);
      expect(to.x + to.width).toBeGreaterThan(STRIP_LEFT);
      // The ring of a selected control reaches 3 px over its tap area.
      expect(to.y).toBeGreaterThanOrEqual(STRIP_TOP - 4);
    }
  });

  for (const screen of OTHERS) {
    test(`${screen.width}x${screen.height} has no strip: the cog, the panel and the jump button stand as before`, async ({ page }) => {
      await boot(page, screen);
      await expect(page.locator('html')).not.toHaveClass(/duo-strip/);
      const right = Math.max(12, screen.insets.right), cog = await box(page, '#settings-button');
      expect(cog.y).toBeCloseTo(12, 0);
      expect(cog.x + cog.width).toBeCloseTo(screen.width - right, 0);
      await page.click('#m-playbig');
      await expect(page.locator('#m-sub .play-board')).toBeVisible();
      await expect(page.locator('#m-sub .play-board')).not.toHaveClass(/strip-wide/);
      await page.click('#m-sub-back');
      await openEditor(page);
      const jump = await box(page, '#m-touch [data-te="jump"]');
      expect(jump.x + jump.width).toBeCloseTo(screen.width - Math.max(24, screen.insets.right + 24), 0);
    });
  }
});

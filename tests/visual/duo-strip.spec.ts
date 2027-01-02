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

  /** Every control, tab, title and tile whose visible part reaches into the strip above `STRIP_TOP`. */
  const underBar = (page: Page) => page.evaluate(([left, top]) => [...document.querySelectorAll('button, [role=tab], input, select, a[href], h1, h2, h3, .ptitle, .inv-tile')]
    .filter(el => {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
      const box = el.getBoundingClientRect();
      let { left: x0, right: x1, top: y0, bottom: y1 } = box;
      for (let a = el.parentElement; a; a = a.parentElement) {
        if (getComputedStyle(a).overflow === 'visible') continue;
        const r = a.getBoundingClientRect();
        x0 = Math.max(x0, r.left); x1 = Math.min(x1, r.right); y0 = Math.max(y0, r.top); y1 = Math.min(y1, r.bottom);
      }
      return x1 > x0 && y1 > y0 && x1 > left && y0 < top;
    }).map(el => el.id || el.getAttribute('data-part') || el.className), [STRIP_LEFT, STRIP_TOP]);

  // The system bar grows to y 252 while another app shows an activity (#3262).
  test('menu panels: no button, tab, title or tile stands under the system bar at its full length', async ({ page }) => {
    await boot(page);
    const clear = async (name: string) => expect.poll(() => underBar(page), { message: name }).toEqual([]);
    const open = async (path: string, panel: string) => {
      await page.evaluate(hash => { location.hash = hash; }, `#${path}`);
      await expect(page.locator(panel)).toBeVisible();
      await clear(path);
    };
    await open('/play', '#m-sub .play-board');
    for (const [path, panel] of [['/settings', '#m-settings'], ['/quests', '#m-quests-screen'], ['/profile', '#m-profile'], ['/me', '#m-me'], ['/profile/new', '#m-newprofile'], ['/watch', '#m-replays'], ['/credits', '#m-credits'], ['/feedback', '#m-feedback'], ['/career', '#m-career'], ['/play/2v2', '#m-team']] as const) {
      await open(path, panel);
    }
    await open('/', '#m-playbig');
    await page.click('#m-news-icon');
    await expect(page.locator('#m-news')).toBeVisible();
    await clear('news');
    await open('/inventory', '#m-inventory');
    for (const tall of [false, true]) {
      if (tall) await page.click('.inv-pull');
      await expect(page.locator('#m-inventory')).toHaveClass(tall ? /inv-tall/ : /^(?!.*inv-tall)/);
      for (const tab of ['color', 'sets', 'head-top']) {
        await page.click(`#inv-cats [data-chip="${tab}"]`);
        await clear(`wardrobe ${tab}, ${tall ? 'pulled up' : 'lowered'}`);
      }
    }
  });

  // On a weekend the medal joins the home. Event and Again share the row below it.
  test('the weekend medal covers no button in any language', async ({ page }) => {
    await boot(page);
    // The second Saturday has the longest event name.
    for (const day of ['2027-01-02', '2027-02-20']) for (const lang of ['en', 'de', 'es', 'fr', 'it', 'pl', 'da', 'tr']) {
      await page.clock.setFixedTime(new Date(`${day}T12:00:00Z`));
      await page.evaluate(lang => { localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), lang, lastPlayedMode: 'bot', playCounts: { bot: 5 } })); }, lang);
      await page.goto(`/dist/${lang}/index.html?wbdebug=1`);
      await expect(page.locator('html')).toHaveClass(/duo-strip/);
      await expect(page.locator('.weekend-bonus')).toBeVisible();
      await expect(page.locator('#m-again')).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const medal = document.querySelector('.weekend-bonus')!, a = medal.getBoundingClientRect();
        return [...document.querySelectorAll('button')].filter(el => el !== medal && el.id !== 'm-figure' && el.checkVisibility({ visibilityProperty: true })).filter(el => {
          const b = el.getBoundingClientRect();
          return b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        }).map(el => el.id);
      }), { message: `${lang} ${day}` }).toEqual([]);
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

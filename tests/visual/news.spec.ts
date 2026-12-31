import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS, PRESET_NEWS_READ } from './presets';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, waitForRealFrames } from './wait-for-state';
import { NEWS, newestFirst, unreadCount } from '../../src/data/news';
import { NEWS_POSTS } from '../news-posts';
import { NEWS_CLOCK } from '../../tools/ui-library/news-contract';
import { settleHome } from './menu-entry';

const BUILD = '/dist/index.html?wbdebug=1';
// The posts come from the news data; `newestFirst` in src/data/news.ts is the one rule for which is newest. No test names a post id.
const POSTS = newestFirst(NEWS_POSTS);   // newest first
const NEWEST_POST = POSTS[0], OLDEST_POST = POSTS[POSTS.length - 1], MIDDLE_POST = POSTS[Math.floor(POSTS.length / 2)];
const ENTRY = OLDEST_POST.id, MIDDLE = MIDDLE_POST.id;
const NEWEST_HEADLINE = NEWEST_POST.en.headline, ENTRY_HEADLINE = OLDEST_POST.en.headline;
// Guests count the posts of the last 7 days, measured from the pinned clock, minus those the preset stores as read.
const UNREAD = unreadCount(NEWS, PRESET_NEWS_READ, NEWS_CLOCK);

/** True when the element's box does not touch the brand's glyphs (logo words and tagline text); the brand's own blocks are wider than their ink. */
async function brandClear(page: Page, selector: string): Promise<boolean> {
  return page.evaluate(sel => {
    const ink = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
    const boxes = [...document.querySelectorAll('#m-brand .menu-brand .logo > *, #m-brand .menu-brand .menu-subtitle')].map(ink);
    const e = document.querySelector(sel)!.getBoundingClientRect();
    return boxes.every(b => e.right <= b.left || e.left >= b.right || e.bottom <= b.top || e.top >= b.bottom);
  }, selector);
}

async function boot(page: Page, hash = '') {
  await page.clock.setFixedTime(new Date(NEWS_CLOCK));
  await seedPage(page, { preset: PRESETS.player, missing: 'bv.identities' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BUILD}${hash}`);
  await page.locator('#boot-loading').waitFor({ state: 'detached' });   // boot is async: it routes to the start screen after the screens are mounted, which would close a news card opened before
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}
/** Two newer posts with distinct headlines on top of the real ones, so stepping can tell them apart. */
const dayAfter = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const addPosts = (page: Page) => page.evaluate(([sameDay, nextDay]) => {
  const text = (headline: string) => ({ headline, extract: `${headline} extract`, body: `Body of ${headline}.` });
  window.__wbDebug!.addNews!({ id: 'second', date: sameDay, de: text('Second post'), en: text('Second post') });
  window.__wbDebug!.addNews!({ id: 'third', date: nextDay, de: text('Third post'), en: text('Third post') });
}, [NEWEST_POST.date, dayAfter(NEWEST_POST.date)]);
/** From the oldest post to the newest, one real Newer click at a time; checks each post and the fragment. */
async function stepToNewest(page: Page) {
  for (const post of POSTS.slice().reverse().slice(1)) {
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(post.en.headline);
    expect(await hash(page)).toBe(`#/news/${post.id}`);
  }
}
/** From the open post to the oldest. */
async function stepToOldest(page: Page, from: number) {
  for (let i = from; i < POSTS.length - 1; i++) {
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(POSTS[i + 1].en.headline);
  }
}
const hidden = (page: Page, sel: string) => page.locator(sel).evaluate(el => (el as HTMLElement).hidden);
const hash = (page: Page) => page.evaluate(() => location.hash);

test.describe('news icon on the home', () => {
  test.use({ locale: 'en-US' });
  test('the icon is the only news entry, opens the newest post and keeps clear of the home elements @desktop @mobile', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#m-news-icon')).toBeVisible();
    await expect(page.locator('.news-panel, .news-item, #m-news-list, #m-news-heading')).toHaveCount(0);   // the desktop panel is gone (#1126)
    await addPosts(page);
    await page.click('#m-news-icon');
    await expect(page.locator('#m-news-headline')).toHaveText('Third post');   // newest first
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText('Second post');
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    await expect(page.locator('#m-news-date')).toHaveText(new Date(`${NEWEST_POST.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }));   // the date of that post
    await page.click('#m-news-back');
    const overlaps = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const icon = box('#m-news-icon');
      return ['#m-profile1', '#m-gold', '#m-replays1', '.home-quick', '.home-nav'].filter(s => {
        const r = box(s);
        return r.left < icon.right && r.right > icon.left && r.top < icon.bottom && r.bottom > icon.top;
      });
    });
    expect(overlaps).toEqual([]);
  });

  test('the icon follows the profile chip and precedes the dock in tab order @desktop @mobile', async ({ page }, info) => {
    await boot(page);
    const order = await page.evaluate(() => {
      const all = [...document.querySelectorAll('#m-step1 button')];
      const at = (id: string) => all.indexOf(document.getElementById(id)!);
      return { profile: at('m-profile1'), icon: at('m-news-icon'), replays: at('m-replays1'), dock: at('m-inv1') };
    });
    expect(order.icon).toBeGreaterThan(order.profile);
    expect(order.icon < order.replays, 'News stands above Replays on an upright phone, after it in the row (#3080)').toBe(info.project.name.includes('mobile'));
    expect(order.icon).toBeLessThan(order.dock);
  });

  test('opens the article, steps through every post, closes with Escape and keeps the fragment in sync @desktop', async ({ page }) => {
    await boot(page);
    await page.click('#m-news-icon');   // the icon opens the newest post
    await stepToOldest(page, 0);
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText(ENTRY_HEADLINE);
    await expect(page.locator('#m-news-body a')).toHaveAttribute('target', '_blank');
    expect(await hash(page)).toBe(`#/news/${ENTRY}`);
    await expect(page.locator('#m-news-prev')).toBeDisabled();   // the oldest entry
    await expect(page.locator('#m-news-next')).toBeEnabled();
    await stepToNewest(page);
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    await expect(page.locator('#m-news-next')).toBeDisabled();   // the newest entry
    await expect(page.locator('#m-news-prev')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('stepping keeps the card one history entry: browser Back closes it wherever it stepped to @desktop', async ({ page }) => {
    await boot(page);
    const entries = () => page.evaluate(() => history.length);
    await page.click('#m-news-icon');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    const opened = await entries();
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(POSTS[1].en.headline);
    expect(await hash(page)).toBe(`#/news/${POSTS[1].id}`);
    expect(await entries()).toBe(opened);
    await page.goBack();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hidden(page, '#m-news')).toBe(true);
    expect(await hash(page)).toBe('');
  });

  test('Escape closes the card after stepping through many more posts than the browser keeps history entries @desktop', async ({ page, pageErrors }) => {
    // Over 100 steps in 10 seconds, which only a test makes: Safari then refuses to write the address. The posts still change.
    pageErrors.allow('Attempt to use history.replaceState() more than 100 times per 10 seconds');
    await boot(page);
    const GENERATED = 60;   // with the real posts, the steps exceed Chromium's 50 session history entries
    await page.evaluate(([count, before]) => {
      for (let i = 0; i < count; i++) {
        const date = new Date(Date.parse(`${before}T00:00:00Z`) - (i + 1) * 86_400_000).toISOString().slice(0, 10);
        const text = { headline: `Generated ${i}`, extract: `Generated ${i} extract`, body: `Body of generated ${i}.` };
        window.__wbDebug!.addNews!({ id: `generated-${i}`, date, de: text, en: text });
      }
    }, [GENERATED, OLDEST_POST.date] as const);
    await page.click('#m-news-icon');
    const headline = page.locator('#m-news-headline');
    const stepOnce = async (button: string) => { const was = await headline.textContent(); await page.click(button); await expect(headline).not.toHaveText(was!); };
    for (let i = 0; i < POSTS.length + GENERATED - 1; i++) await stepOnce('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(`Generated ${GENERATED - 1}`);
    await expect(page.locator('#m-news-prev')).toBeDisabled();
    for (let i = 0; i < POSTS.length + GENERATED - 1; i++) await stepOnce('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    await expect(page.locator('#m-news-next')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('Newer and Older step through the entries in date order and update the fragment @desktop', async ({ page }) => {
    await boot(page);
    await addPosts(page);
    await page.click('#m-news-icon');
    await expect(page.locator('#m-news-headline')).toHaveText('Third post');
    await expect(page.locator('#m-news-next')).toBeDisabled();
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText('Second post');
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText('Third post');
    expect(await hash(page)).toBe('#/news/third');
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    await stepToOldest(page, 0);
    await expect(page.locator('#m-news-headline')).toHaveText(ENTRY_HEADLINE);
    await expect(page.locator('#m-news-prev')).toBeDisabled();
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('Close returns home and Tab stays inside the overlay @desktop', async ({ page }) => {
    await boot(page);
    await page.click('#m-news-icon');
    test.skip(test.info().project.name.startsWith('webkit'), 'Safari does not Tab to buttons by default');
    await page.locator('#m-news-back').focus();
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('#m-news'))).toBe(true); }
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('loading with the fragment opens that entry over home; an unknown one shows the 404 screen @desktop', async ({ page }) => {
    await boot(page, `#/news/${ENTRY}`);
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText(ENTRY_HEADLINE);
    expect(await hidden(page, '#m-brand')).toBe(false);   // home stays the origin
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
    await page.goto(`${BUILD}#/news/nope`);   // #670: an unknown entry is an unknown address
    await expect(page.locator('#m-notfound')).toHaveJSProperty('hidden', false);
    expect(await hidden(page, '#m-news')).toBe(true);
  });

  test('purist mode keeps the news icon @desktop', async ({ page }) => {
    await seedPage(page, { preset: PRESETS.playerPurist });
    await page.goto(BUILD);
    await expect(page.locator('#m-news-icon')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  });
});

test.describe('phone icon and unread badge', () => {
  test.use({ locale: 'en-US' });
  test('icon shows a dot for unread posts, its name has the count, and it clears once opened @desktop @mobile', async ({ page }, info) => {
    // A phone taps: a mouse left where Back was opens the gear's label over the News icon (WebKit).
    const press = (selector: string) => info.project.use.hasTouch ? page.tap(selector) : page.click(selector);
    await boot(page);
    const icon = page.locator('#m-news-icon');
    await expect(icon).toBeVisible();
    await expect(page.locator('#m-news-badge')).toBeVisible();
    await expect(page.locator('#m-news-badge')).toHaveText('');
    await expect(icon).toHaveAttribute('aria-label', `News, ${UNREAD} unread`);
    const i = await icon.evaluate(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, w: window.innerWidth }; });
    expect(i.t).toBeLessThan(80); expect(i.r).toBeLessThanOrEqual(i.w);   // top-right rail, inside the viewport
    // Upright phone: the icon hugs the right edge under Settings. Else it is in the row, left of the gold (#3080).
    if (i.w <= 600) expect(i.l, 'the icon hugs the right edge').toBeGreaterThan(i.w - 64);
    else expect(i.r, 'the icon is left of the gold').toBeLessThan((await page.locator('#m-gold').boundingBox())!.x);
    expect(await brandClear(page, '#m-news-icon'), 'the icon stays clear of the brand').toBe(true);
    await press('#m-news-icon');
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);   // the icon opens the newest post
    await press('#m-news-back');
    await expect(icon).toHaveAttribute('aria-label', `News, ${UNREAD - 1} unread`);   // the others are still unread
    await press('#m-news-icon');
    for (let i = 1; i < UNREAD; i++) await press('#m-news-prev');   // the unread posts are the newest ones
    await press('#m-news-back');
    await expect(page.locator('#m-news-badge')).toBeHidden();
    await expect(icon).toHaveAttribute('aria-label', 'News');
    await page.reload();
    await expect(page.locator('#m-news-badge')).toBeHidden();   // the read state is per device and survives reload
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead)).toEqual([...PRESET_NEWS_READ, ...POSTS.slice(0, UNREAD).map(p => p.id)]);
  });

  test('entries older than 7 days raise no badge @desktop @mobile', async ({ page }) => {
    await page.clock.setFixedTime(new Date(Date.parse(`${NEWEST_POST.date}T00:00:00Z`) + 7 * 86_400_000));
    await seedPage(page, { preset: PRESETS.player });
    await page.goto(BUILD);
    await expect(page.locator('#m-news-icon')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
    await expect(page.locator('#m-news-badge')).toBeHidden();
  });
});

test('compact landscape keeps the icon on screen next to the replays icon @desktop', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await waitForRealFrames(page, 3);   // the new viewport reaches layout a frame later
  await finishAnimations(page);
  await expect(page.locator('#m-news-icon')).toBeVisible();
  const [i, r] = await page.evaluate(() => ['m-news-icon', 'm-replays1'].map(id => { const b = document.getElementById(id)!.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; }));
  expect(i.l).toBeGreaterThanOrEqual(0); expect(i.r).toBeLessThanOrEqual(844); expect(i.t).toBeGreaterThanOrEqual(0);
  expect(i.r <= r.l + 1 || i.b <= r.t + 1 || r.r <= i.l + 1 || r.b <= i.t + 1, JSON.stringify({ i, r })).toBe(true);   // the two rail icons do not overlap
  expect(await brandClear(page, '#m-news-icon'), 'the icon stays clear of the brand').toBe(true);
});

test.describe('overlay layout and scroll', () => {
  test.use({ locale: 'en-US' });
  const longPost = (page: Page) => page.evaluate(([sameDay, nextDay]) => {
    const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of a very long post.`).join('\n\n');
    const text = (headline: string) => ({ headline, extract: `${headline} extract`, body });
    window.__wbDebug!.addNews!({ id: 'long-a', date: sameDay, de: text('Long A'), en: text('Long A') });
    window.__wbDebug!.addNews!({ id: 'long-b', date: nextDay, de: text('Long B'), en: text('Long B') });
  }, [NEWEST_POST.date, dayAfter(NEWEST_POST.date)]);
  const scrollTop = (page: Page) => page.locator('#menu .cardwrap > .cv:not([hidden])').evaluate(el => el.scrollTop);
  const box = (page: Page, sel: string) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });

  test('opening and paging show the post scrolled to the top @desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await boot(page);
    await longPost(page);
    await page.click('#m-news-icon');   // opens the newest post, Long B
    await expect(page.locator('#m-news-headline')).toHaveText('Long B');
    expect(await scrollTop(page)).toBe(0);
    await page.locator('#menu .cardwrap > .cv:not([hidden])').evaluate(el => { el.scrollTop = 600; });
    expect(await scrollTop(page)).toBeGreaterThan(0);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText('Long A');
    expect(await scrollTop(page)).toBe(0);
  });

  test('footer: Older at the left, Newer at the right, no Close button, the X at the panel corner @desktop', async ({ page }) => {
    await boot(page);
    await addPosts(page);
    await page.click('#m-news-icon');
    await page.click('#m-news-prev');   // Second post: it has an older and a newer neighbour
    await expect(page.locator('#m-news-headline')).toHaveText('Second post');
    await expect(page.locator('#m-news-back')).toHaveClass(/pclose/);
    await expect(page.locator('#m-news-next')).not.toHaveClass(/primary/);
    const [prev, next, close, card] = await Promise.all([box(page, '#m-news-prev'), box(page, '#m-news-next'), box(page, '#m-news-back'), box(page, '#m-news')]);
    expect(prev.r).toBeLessThanOrEqual(next.l + 1);
    expect(prev.l - card.l, 'Older sits at the left edge').toBeLessThan(card.r - next.r + 2);
    expect(next.l - prev.r, 'Newer is pushed to the right').toBeGreaterThan(100);
    await expect(page.locator('#m-news .actions button')).toHaveCount(2);
    expect(Math.abs(prev.t - next.t)).toBeLessThan(2);
    expect(close.b, 'the X sits on the top edge, above the row').toBeLessThan(prev.t);
    expect(close.r, 'the X sits at the right corner').toBeGreaterThan(card.r - 20);
  });

  test('each step is disabled at its end of the list and focus stays in the overlay @desktop', async ({ page }) => {
    await boot(page);
    await page.click('#m-news-icon');
    await expect(page.locator('#m-news-next')).toBeDisabled();
    await expect(page.locator('#m-news-prev')).toBeEnabled();
    await stepToOldest(page, 0);
    await expect(page.locator('#m-news-prev')).toBeDisabled();
    await expect(page.locator('#m-news-next')).toBeEnabled();
    await page.locator('#m-news-next').focus();   // keyboard user: Next holds focus and is disabled on the newest post
    for (let i = 1; i < POSTS.length; i++) await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeDisabled();
    await expect(page.locator('#m-news-prev')).toBeEnabled();
    expect(await page.evaluate(() => { const a = document.activeElement as HTMLButtonElement | null; return !!a && !a.disabled && a.offsetParent !== null && !!a.closest('#m-news'); })).toBe(true);   // focus never sits on a disabled button
  });
});

// #1053: the footer is one row at every width from 320 px; labels give way to arrows only when they do not fit.
for (const [locale, prev, next] of [['en-US', 'Older', 'Newer'], ['de-DE', 'Älter', 'Neuer']] as const) {
  test.describe(`footer row, ${locale}`, () => {
    test.use({ locale });
    const rect = (page: Page, sel: string) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, w: r.width, h: r.height }; });
    const open = async (page: Page, width: number) => {
      await page.setViewportSize({ width, height: 700 });
      await boot(page, `#/news/${MIDDLE}`);   // a post with both an older and a newer neighbour
      await expect(page.locator('#m-news-next')).toBeVisible();
      await expect(page.locator('#m-news-prev')).toBeVisible();
      await page.evaluate(() => Promise.allSettled(document.getElementById('cardwrap')!.getAnimations().map(a => a.finished)));   // the panel opens with a 200 ms lift and scale (#1116); read the settled box
    };

    test(`wide: text labels with arrows, no position text @desktop`, async ({ page }) => {
      await open(page, 1280);
      await expect(page.locator('#m-news-pos')).toHaveCount(0);
      await expect(page.locator('#m-news-prev')).toHaveText(prev);
      await expect(page.locator('#m-news-next')).toHaveText(next);
      for (const id of ['#m-news-prev', '#m-news-next']) {   // mockup SVG arrows: 14px, 2.8px round stroke, 6px gap
        const arrow = page.locator(`${id} svg.news-arrow`);
        // Inside the zoomed menu (#2584) a computed length comes back as the layout rounding of length x zoom / zoom: within a hundredth of the CSS value.
        const px = (loc: typeof arrow, prop: string) => loc.evaluate((el, p) => Number.parseFloat(getComputedStyle(el).getPropertyValue(p)), prop);
        expect(await px(arrow, 'width')).toBeCloseTo(14, 1);
        expect(await px(arrow, 'stroke-width')).toBeCloseTo(2.8, 1);
        expect(await px(page.locator(id), 'column-gap')).toBeCloseTo(6, 1);
      }
    });

    for (const width of [320, 360, 393, 430]) {
      test(`${width} px: one row, arrows only, named, 40 px high @mobile`, async ({ page }) => {
        await open(page, width);
        const [p, n, c, card] = await Promise.all(['#m-news-prev', '#m-news-next', '#m-news-back', '#m-news'].map(s => rect(page, s)));
        expect(Math.abs(p.t - n.t), 'prev/next share a row').toBeLessThan(2);
        expect(c.t + c.h, 'close X at the panel corner, above the row').toBeLessThan(p.t);
        expect(c.r).toBeLessThanOrEqual(width);
        expect(p.l).toBeGreaterThanOrEqual(0);
        expect(p.r).toBeLessThanOrEqual(n.l + 1);
        expect(n.r, 'Next stays inside the viewport').toBeLessThanOrEqual(width);
        expect(c.r - card.r, 'the X sits 12px past the right panel edge').toBeCloseTo(12, 0);
        expect(p.w).toBeGreaterThanOrEqual(32); expect(p.h).toBe(40);
        expect(n.w).toBeGreaterThanOrEqual(32); expect(n.h).toBe(40);
        await expect(page.locator('#m-news-prev')).toHaveAccessibleName(prev);
        await expect(page.locator('#m-news-next')).toHaveAccessibleName(next);
        await expect(page.locator('#m-news-prev .news-label')).toBeHidden();
        await expect(page.locator('#m-news-next .news-label')).toBeHidden();
      });
    }
  });
}

test.describe('fixed board height', () => {
  test.use({ locale: 'en-US' });
  const settled = (page: Page) => page.waitForFunction(() => document.getElementById('cardwrap')!.getAnimations().length === 0);   // a size read during the 200 ms open animation is wrong
  const frame = (page: Page) => page.locator('#cardwrap').evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const shortPost = (page: Page) => page.evaluate(date => {
    const text = { headline: 'Short post', extract: 'Short.', body: 'One line.' };
    window.__wbDebug!.addNews!({ id: 'short-post', date, de: text, en: text });
  }, dayAfter(NEWEST_POST.date));

  for (const [name, size] of [['desktop', { width: 1280, height: 800 }], ['portrait', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }]] as const) {
    test(`stepping through all posts keeps the board's height and position, ${name} @desktop`, async ({ page }) => {
      await page.setViewportSize(size);
      await boot(page);
      await shortPost(page);
      await page.evaluate(() => { document.getElementById('m-news-icon')!.click(); });
      await expect(page.locator('#m-news')).toBeVisible();
      await settled(page);
      const first = await frame(page);
      expect(first.y).toBeGreaterThanOrEqual(0);
      expect(first.y + first.h, 'the board stays on the screen').toBeLessThanOrEqual(size.height);
      expect(first.x + first.w).toBeLessThanOrEqual(size.width);
      for (let i = 0; i <= POSTS.length; i++) {   // from the short post down to the oldest
        if (await page.locator('#m-news-prev').isDisabled()) break;
        await page.click('#m-news-prev');
        expect(await frame(page)).toEqual(first);
      }
      await expect(page.locator('#m-news-prev')).toBeDisabled();
    });
  }

  test('a tap outside closes the overlay and focus returns to the news icon @desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedPage(page, { preset: PRESETS.player });
    await page.goto(BUILD);   // the real clock: focus moves run on timers that the pinned clock would freeze
    await page.locator('#boot-loading').waitFor({ state: 'detached' });   // the boot routes to the start screen and would close the overlay
    const icon = page.locator('#m-news-icon');
    await icon.focus();
    await settleHome(page);
    await icon.click();
    await settled(page);
    await expect(page.locator('#m-news')).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-news-icon')).toBeFocused();
  });
});

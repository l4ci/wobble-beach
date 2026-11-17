import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

const BUILD = '/dist/index.html?wbdebug=1';
const ENTRY = 'hello-world';   // the oldest real post, dated 2026-11-09
const MIDDLE = 'v0-11-0';   // the second real post, dated 2026-11-09 like hello-world and listed later so it counts as newer
const MIDDLE_HEADLINE = 'Version 0.11.0: new looks and news';
const V12 = 'v0-12-0';   // the third real post, dated 2026-11-10
const V12_HEADLINE = 'Version 0.12.0: diving masks, disco balls and eight new colours';
const V13 = 'v0-13-0';   // the fourth real post, dated 2026-11-11
const V13_HEADLINE = 'Version 0.13.0: emojis, lively bots and stats in the pause menu';
const V14 = 'v0-14-0';   // the fifth real post, dated 2026-11-13
const V14_HEADLINE = 'Version 0.14.0: gold for level-ups, one online save and ten new achievements';
const NEWEST = 'v0-15-0';   // the newest real post, dated 2026-11-15
const NEWEST_HEADLINE = 'Version 0.15.0: quests, weekly events, a winter wardrobe and the shop is back';   // the real posts are dated 2026-11-09 to 2026-11-15, so every test pins "now" one day after the newest; the two posts of November 9 are then outside the 7-day unread window

async function boot(page: Page, hash = '') {
  await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
  await page.addInitScript(preset => {
    if (localStorage.getItem('bv.identities')) return;   // keep read state across reloads
    for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v);
  }, PRESETS.player);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BUILD}${hash}`);
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}
/** Two newer posts (distinct headlines) on top of the six real ones, so the panel and the stepping have eight entries to tell apart. */
const addPosts = (page: Page) => page.evaluate(() => {
  const text = (headline: string) => ({ headline, extract: `${headline} extract`, body: `Body of ${headline}.` });
  window.__wbDebug!.addNews!({ id: 'second', date: '2026-11-15', de: text('Second post'), en: text('Second post') });
  window.__wbDebug!.addNews!({ id: 'third', date: '2026-11-16', de: text('Third post'), en: text('Third post') });
});
const hidden = (page: Page, sel: string) => page.locator(sel).evaluate(el => (el as HTMLElement).hidden);
const hash = (page: Page) => page.evaluate(() => location.hash);

test.describe('desktop panel', () => {
  test.use({ locale: 'en-US' });
  test('lists the newest entries and keeps clear of the home elements @desktop', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#m-news-icon')).toBeHidden();
    await addPosts(page);
    await expect(page.locator('.news-item b')).toHaveText(['Third post', 'Second post', NEWEST_HEADLINE]);   // newest first
    const overlaps = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const panel = box('.news-panel');
      return ['.menu-brand', '.menu-subtitle', '.stack', '.dock', '.credlink'].filter(s => {
        const r = box(s);
        return r.left < panel.right && r.right > panel.left && r.top < panel.bottom && r.bottom > panel.top;
      });
    });
    expect(overlaps).toEqual([]);
    await expect(page.locator('.news-item time').last()).toHaveText('Nov 15, 2026');
  });

  test('heading badge shows the unread count and drops once a post is read @desktop', async ({ page }) => {
    await boot(page);
    const badge = page.locator('#m-news-heading-badge'), heading = page.locator('#m-news-heading');
    await expect(badge).toBeVisible();
    await finishAnimations(page);   // the badge is measured while its entrance animation may still run
    await expect(badge).toHaveText('4');
    await expect(heading).toHaveAttribute('aria-label', 'News, 4 unread');
    const b = (await badge.boundingBox())!, h = (await heading.boundingBox())!;
    expect(b.height).toBe(22);   // same size as the phone icon badge
    expect(b.y).toBeLessThan(h.y);   // superscript: raised above the heading's top edge
    expect(b.x).toBeGreaterThanOrEqual(h.x + h.width - 1);   // at the top right of the heading text
    await page.locator('.news-item').first().click();
    await page.click('#m-news-back');
    await expect(badge).toHaveText('3');
    await page.locator('.news-item').nth(1).click();
    await page.click('#m-news-back');
    await expect(badge).toHaveText('2');
    await page.locator('.news-item').last().click();   // the panel lists three posts; the older real posts are only reachable by stepping
    await page.click('#m-news-back');
    await expect(badge).toHaveText('1');
    await page.locator('.news-item').last().click();
    await page.click('#m-news-prev');
    await page.click('#m-news-back');
    await expect(badge).toBeHidden();
    await expect(heading).not.toHaveAttribute('aria-label');
  });

  test('panel entries follow the dock in tab order @desktop', async ({ page }) => {
    await boot(page);
    const order = await page.evaluate(() => {
      const all = [...document.querySelectorAll('#m-step1 button')];
      return { dock: all.indexOf(document.getElementById('m-ach1')!), item: all.indexOf(document.querySelector('.news-item')!) };
    });
    expect(order.item).toBeGreaterThan(order.dock);
  });

  test('opens the article, steps, closes with Escape and keeps the fragment in sync @desktop', async ({ page }) => {
    await boot(page);
    await expect(page.locator('.news-item')).toHaveCount(3);   // the panel lists the three newest of the six real posts
    await page.locator('.news-item').filter({ hasText: V13_HEADLINE }).click();
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText('Hello world, hello beach');
    await expect(page.locator('#m-news-body a')).toHaveAttribute('target', '_blank');
    expect(await hash(page)).toBe(`#/news/${ENTRY}`);
    await expect(page.locator('#m-news-prev')).toBeHidden();   // the oldest entry
    await expect(page.locator('#m-news-next')).toBeVisible();   // the newer real post sits above it
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(MIDDLE_HEADLINE);
    expect(await hash(page)).toBe(`#/news/${MIDDLE}`);
    await expect(page.locator('#m-news-next')).toBeVisible();   // newer real posts sit above it
    await expect(page.locator('#m-news-prev')).toBeVisible();
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(V12_HEADLINE);
    expect(await hash(page)).toBe(`#/news/${V12}`);
    await expect(page.locator('#m-news-next')).toBeVisible();   // the newer real posts sit above it
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(V13_HEADLINE);
    expect(await hash(page)).toBe(`#/news/${V13}`);
    await expect(page.locator('#m-news-next')).toBeVisible();   // the newer real posts sit above it
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(V14_HEADLINE);
    expect(await hash(page)).toBe(`#/news/${V14}`);
    await expect(page.locator('#m-news-next')).toBeVisible();   // the newest real post sits above it
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    expect(await hash(page)).toBe(`#/news/${NEWEST}`);
    await expect(page.locator('#m-news-next')).toBeHidden();   // the newest entry
    await expect(page.locator('#m-news-prev')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('Newer and Older step through the entries in date order and update the fragment @desktop', async ({ page }) => {
    await boot(page);
    await addPosts(page);
    await page.locator('.news-item').filter({ hasText: 'Second post' }).click();
    await expect(page.locator('#m-news-headline')).toHaveText('Second post');
    await page.click('#m-news-next');
    await expect(page.locator('#m-news-headline')).toHaveText('Third post');
    expect(await hash(page)).toBe('#/news/third');
    await expect(page.locator('#m-news-next')).toBeHidden();
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(V14_HEADLINE);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(V13_HEADLINE);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(V12_HEADLINE);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText(MIDDLE_HEADLINE);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText('Hello world, hello beach');
    await expect(page.locator('#m-news-prev')).toBeHidden();
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
  });

  test('Close returns home and Tab stays inside the overlay @desktop', async ({ page }) => {
    await boot(page);
    await page.click('.news-item');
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
    await expect(page.locator('#m-news-headline')).toHaveText('Hello world, hello beach');
    expect(await hidden(page, '#m-brand')).toBe(false);   // home stays the origin
    await page.click('#m-news-back');
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    expect(await hash(page)).toBe('');
    await page.goto(`${BUILD}#/news/nope`);   // #670: an unknown entry is an unknown address
    await expect(page.locator('#m-notfound')).toHaveJSProperty('hidden', false);
    expect(await hidden(page, '#m-news')).toBe(true);
  });

  test('purist mode keeps the panel @desktop', async ({ page }) => {
    await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.playerPurist);
    await page.goto(BUILD);
    await expect(page.locator('.news-panel')).toBeVisible();
  });
});

test.describe('phone icon and unread badge', () => {
  test.use({ locale: 'en-US' });
  test('icon replaces the panel, shows the unread count and clears once opened @mobile', async ({ page }) => {
    await boot(page);
    await expect(page.locator('.news-panel')).toBeHidden();
    const icon = page.locator('#m-news-icon');
    await expect(icon).toBeVisible();
    await expect(page.locator('#m-news-badge')).toHaveText('4');
    await expect(icon).toHaveAttribute('aria-label', 'News, 4 unread');
    const [i, b] = await page.evaluate(() => [document.getElementById('m-news-icon')!, document.querySelector('.menu-brand')!].map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
    expect(i.l).toBeLessThan(i.r); expect(i.t).toBeLessThan(40);
    expect(i.r).toBeLessThan(b.r);
    await icon.click();
    await expect(page.locator('#m-news')).toBeVisible();
    await expect(page.locator('#m-news-headline')).toHaveText(NEWEST_HEADLINE);   // the icon opens the newest post
    await page.click('#m-news-back');
    await expect(page.locator('#m-news-badge')).toHaveText('3');   // three posts still unread
    await icon.click();
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await page.click('#m-news-back');
    await expect(page.locator('#m-news-badge')).toBeHidden();
    await expect(icon).toHaveAttribute('aria-label', 'News');
    await page.reload();
    await expect(page.locator('#m-news-badge')).toBeHidden();   // the read state is per device and survives reload
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).newsRead)).toEqual([NEWEST, V14, V13, V12]);
  });

  test('entries older than 7 days raise no badge @mobile', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-22T00:00:00Z'));
    await page.addInitScript(preset => { for (const [k, v] of Object.entries(preset)) localStorage.setItem(k, v); }, PRESETS.player);
    await page.goto(BUILD);
    await expect(page.locator('#m-news-icon')).toBeVisible();
    await expect(page.locator('#m-news-badge')).toBeHidden();
  });
});

test('compact landscape swaps the panel for the icon without touching the logo @desktop', async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await finishAnimations(page);   // the icon starts its entrance animation only now
  await expect(page.locator('.news-panel')).toBeHidden();
  const [i, b] = await page.evaluate(() => [document.getElementById('m-news-icon')!, document.querySelector('.menu-brand .logo .L')!].map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
  expect(i.r <= b.l + 2 || i.b <= b.t, JSON.stringify({ i, b })).toBe(true);   // vs the first letter: the rotated logo box itself is wider
});

test.describe('overlay layout and scroll', () => {
  test.use({ locale: 'en-US' });
  const longPost = (page: Page) => page.evaluate(() => {
    const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of a very long post.`).join('\n\n');
    const text = (headline: string) => ({ headline, extract: `${headline} extract`, body });
    window.__wbDebug!.addNews!({ id: 'long-a', date: '2026-11-15', de: text('Long A'), en: text('Long A') });
    window.__wbDebug!.addNews!({ id: 'long-b', date: '2026-11-16', de: text('Long B'), en: text('Long B') });
  });
  const scrollTop = (page: Page) => page.locator('#menu .cardwrap > .cv:not([hidden])').evaluate(el => el.scrollTop);
  const box = (page: Page, sel: string) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });

  test('opening and paging show the post scrolled to the top @desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await boot(page);
    await longPost(page);
    await page.locator('.news-item').filter({ hasText: 'Long B' }).click();
    await expect(page.locator('#m-news-headline')).toHaveText('Long B');
    expect(await scrollTop(page)).toBe(0);
    await page.locator('#menu .cardwrap > .cv:not([hidden])').evaluate(el => { el.scrollTop = 600; });
    expect(await scrollTop(page)).toBeGreaterThan(0);
    await page.click('#m-news-prev');
    await expect(page.locator('#m-news-headline')).toHaveText('Long A');
    expect(await scrollTop(page)).toBe(0);
  });

  test('bottom row: prev and next at the left, the close X at the panel corner @desktop', async ({ page }) => {
    await boot(page);
    await addPosts(page);
    await page.locator('.news-item').filter({ hasText: 'Second post' }).click();
    await expect(page.locator('#m-news-back')).toHaveClass(/pclose/);
    await expect(page.locator('#m-news-next')).not.toHaveClass(/primary/);
    const [prev, next, close, card] = await Promise.all([box(page, '#m-news-prev'), box(page, '#m-news-next'), box(page, '#m-news-back'), box(page, '#m-news')]);
    expect(prev.r).toBeLessThanOrEqual(next.l + 1);
    expect(Math.abs(prev.t - next.t)).toBeLessThan(2);
    expect(close.b, 'the X sits on the top edge, above the row').toBeLessThan(prev.t);
    expect(close.r, 'the X sits at the right corner').toBeGreaterThan(card.r - 20);
  });

  test('only available directions are shown @desktop', async ({ page }) => {
    await boot(page);
    await page.locator('.news-item').filter({ hasText: V13_HEADLINE }).click();
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');
    await page.click('#m-news-prev');   // the oldest real post
    await expect(page.locator('#m-news-prev')).toBeHidden();
    await expect(page.locator('#m-news-next')).toBeVisible();
    await page.locator('#m-news-next').focus();   // keyboard user: Next holds focus and hides on the newest post
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeVisible();   // the second real post: newer ones remain
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeVisible();   // the third real post: the newest remains
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeVisible();   // the fourth real post: the newest remains
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeVisible();   // the fifth real post: the newest remains
    await page.keyboard.press('Enter');
    await expect(page.locator('#m-news-next')).toBeHidden();
    await expect(page.locator('#m-news-prev')).toBeVisible();
    expect(await page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return !!a && a.offsetParent !== null && !!a.closest('#m-news'); })).toBe(true);   // focus never sits on a hidden button
  });
});

// #1053: the footer is one row at every width from 320 px; labels give way to arrows only when they do not fit.
for (const [locale, prev, next] of [['en-US', 'Older', 'Newer'], ['de-DE', 'Älter', 'Neuer']] as const) {
  test.describe(`footer row, ${locale}`, () => {
    test.use({ locale });
    const rect = (page: Page, sel: string) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, w: r.width, h: r.height }; });
    const open = async (page: Page, width: number) => {
      await page.setViewportSize({ width, height: 700 });
      await boot(page, `#/news/${V12}`);   // a post with both an older and a newer neighbour
      await expect(page.locator('#m-news-next')).toBeVisible();
      await expect(page.locator('#m-news-prev')).toBeVisible();
      await page.evaluate(() => Promise.allSettled(document.getElementById('cardwrap')!.getAnimations().map(a => a.finished)));   // the panel opens with a 200 ms lift and scale (#1116); read the settled box
    };

    test(`wide: text labels with arrows, no position text @desktop`, async ({ page }) => {
      await open(page, 1280);
      await expect(page.locator('#m-news-pos')).toHaveCount(0);
      await expect(page.locator('#m-news-prev')).toHaveText(new RegExp(`^←\\s*${prev}$`));
      await expect(page.locator('#m-news-next')).toHaveText(new RegExp(`^${next}\\s*→$`));
    });

    for (const width of [320, 360, 393, 430]) {
      test(`${width} px: one row, arrows only, named, 44 px targets @mobile`, async ({ page }) => {
        await open(page, width);
        const [p, n, c, card] = await Promise.all(['#m-news-prev', '#m-news-next', '#m-news-back', '#m-news'].map(s => rect(page, s)));
        expect(Math.abs(p.t - n.t), 'prev/next share a row').toBeLessThan(2);
        expect(c.t + c.h, 'close X at the panel corner, above the row').toBeLessThan(p.t);
        expect(c.r).toBeLessThanOrEqual(width);
        expect(p.l).toBeGreaterThanOrEqual(0);
        expect(p.r).toBeLessThanOrEqual(n.l + 1);
        expect(n.r, 'Next stays inside the viewport').toBeLessThanOrEqual(width);
        expect(c.r - card.r, 'the X sits 12px past the right panel edge').toBeCloseTo(12, 0);
        expect(p.w).toBeGreaterThanOrEqual(44); expect(p.h).toBeGreaterThanOrEqual(44);
        expect(n.w).toBeGreaterThanOrEqual(44); expect(n.h).toBeGreaterThanOrEqual(44);
        await expect(page.locator('#m-news-prev')).toHaveAccessibleName(prev);
        await expect(page.locator('#m-news-next')).toHaveAccessibleName(next);
        await expect(page.locator('#m-news-prev .news-label')).toBeHidden();
        await expect(page.locator('#m-news-next .news-label')).toBeHidden();
      });
    }
  });
}

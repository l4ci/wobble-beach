import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// UI polish batch (#2020): tabular digits, aligned amounts, wrap rules, toggle motion and the keyboard chip gap.

/** Right edge of an element's own text, without trailing marks such as the provisional "?". */
const textRight = (page: Page, selector: string) => page.locator(selector).evaluateAll(els => els.map(el => {
  const range = document.createRange();
  range.selectNodeContents(el.firstChild!);
  return range.getBoundingClientRect().right;
}));

test('leaderboard ratings end at one x with and without the provisional mark', async ({ page }) => {
  await openVerifiedFrame(page, 'leaderboard', 'ready');
  const rights = await textRight(page, '.lb-row .lb-rating');
  expect(await page.locator('.lb-row .lb-prov').count()).toBeGreaterThan(0);
  expect(Math.max(...rights) - Math.min(...rights)).toBeLessThan(0.5);
});

// #2313: the card, the tab row and the list area have one size from loading on, so nothing moves when the board arrives.
test('leaderboard keeps one card size and list area in loading, the board, the error and the guest board', async ({ page }) => {
  const boxes: Record<string, string> = {};
  for (const state of ['loading', 'ready', 'error', 'guest', 'empty']) {
    await openVerifiedFrame(page, 'leaderboard', state);
    boxes[state] = await page.evaluate(() => ['cardwrap', 'lb-scopes', 'lb-body'].map(id => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      // The list area grows past the card with a long board (the card scrolls), so only its top and width are fixed; the tab row
      // keeps its place and height, its width follows the tabs the reply carries.
      return id === 'cardwrap' ? [r.left, r.top, r.width, r.height] : id === 'lb-scopes' ? [r.top, r.height] : [r.top, r.width];
    }).flat().map(Math.round).join());
  }
  expect(new Set(Object.values(boxes)).size, JSON.stringify(boxes)).toBe(1);
  // The list area fills the card while it holds only a status line.
  await openVerifiedFrame(page, 'leaderboard', 'loading');
  const fill = await page.evaluate(() => {
    const card = document.getElementById('m-leaderboard')!.getBoundingClientRect(), body = document.getElementById('lb-body')!.getBoundingClientRect();
    return { body: body.height, status: document.querySelector('#lb-body .lb-status')!.getBoundingClientRect().height, card: card.height };
  });
  expect(fill.body, JSON.stringify(fill)).toBeGreaterThan(fill.status * 3);
});

test('quest coins stand at one x whatever the gold amount', async ({ page }) => {
  await openVerifiedFrame(page, 'quests-pause', 'open');
  const coins = await page.locator('.quest-line .quest-gold .quest-coin').evaluateAll(els => els.map(el => el.getBoundingClientRect().left));
  const amounts = await page.locator('.quest-line .quest-gold > span[aria-hidden="true"]').allTextContents();
  expect(new Set(amounts).size, amounts.join()).toBeGreaterThan(1);
  expect(Math.max(...coins) - Math.min(...coins), amounts.join()).toBeLessThan(0.5);
  expect(await page.locator('.quest-line .quest-gold').first().evaluate(el => getComputedStyle(el).fontVariantNumeric)).toBe('tabular-nums');
});

test('changing numbers use tabular digits', async ({ page }) => {
  await openVerifiedFrame(page, 'settings-zoom', 'entry');
  expect(await page.locator('#settings-zoom-value').evaluate(el => getComputedStyle(el).fontVariantNumeric)).toBe('tabular-nums');
  await openVerifiedFrame(page, 'online-quick-bar', 'searching');
  expect(await page.locator('#oq-text').evaluate(el => getComputedStyle(el).fontVariantNumeric)).toBe('tabular-nums');
});

test('toggle knob eases without overshoot and its check scales in', async ({ page }) => {
  const mark = (checked: boolean) => page.locator(`.swt[aria-checked=${checked}] .swknob svg`).first().evaluate(el => {
    const style = getComputedStyle(el);
    return { transform: style.transform, filter: style.filter, opacity: style.opacity };
  });
  await openVerifiedFrame(page, 'toggle-switch', 'off');
  expect(await page.locator('.swt .swknob').first().evaluate(el => getComputedStyle(el).transitionTimingFunction)).toBe('cubic-bezier(0.2, 0, 0, 1)');
  const off = await mark(false);
  expect(off.transform).not.toBe('none');
  expect(off.filter).not.toBe('none');
  await openVerifiedFrame(page, 'toggle-switch', 'on');
  expect(await mark(true)).toEqual({ transform: 'none', filter: 'none', opacity: '1' });
});

const wrapStyle = (page: Page, selector: string) => page.locator(selector).evaluateAll(els => els.map(el => getComputedStyle(el).textWrapStyle));

test('running text wraps pretty and short headings balance', async ({ page }) => {
  await openVerifiedFrame(page, 'news', 'default');
  // Post bodies are Markdown; add the list and heading blocks the renderer emits so every rule is read.
  await page.locator('.news-body').evaluate(body => body.insertAdjacentHTML('beforeend', '<h3>Heading</h3><ul><li>Item</li></ul>'));
  for (const [selector, style] of [['.news-body p', 'pretty'], ['.news-body li', 'pretty'], ['.news-body h3', 'balance']]) {
    const styles = await wrapStyle(page, selector!);
    expect(styles.length, selector).toBeGreaterThan(0);
    expect(new Set(styles), selector).toEqual(new Set([style]));
  }
  await openVerifiedFrame(page, 'settings-zoom', 'disabled');
  expect(new Set(await wrapStyle(page, '#m-settings .hint'))).toEqual(new Set(['pretty']));
  await openVerifiedFrame(page, 'fullscreen-offer', 'shown');
  expect(await wrapStyle(page, '#fullscreen-offer-body')).toEqual(['pretty']);
  await openVerifiedFrame(page, 'mode-select', 'all-modes');
  const titles = await wrapStyle(page, '.mode-group-title');
  expect(titles.length).toBeGreaterThan(0);
  expect(new Set(titles)).toEqual(new Set(['balance']));
});


test('the elapsed quick-search clock stays visible when the translated search label is clipped (#2310)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openVerifiedFrame(page, 'online-quick-bar-home', 'searching', 'noon', { locale: 'en' });
  const clock = page.locator('#oq-elapsed');
  await expect(clock).toHaveText('1:05');
  const fit = await clock.evaluate(el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width, clipped: el.scrollWidth > el.clientWidth };
  });
  expect(fit.left).toBeGreaterThanOrEqual(0);
  expect(fit.right).toBeLessThanOrEqual(320);
  expect(fit.width).toBeGreaterThan(0);
  expect(fit.clipped).toBe(false);
  expect(await clock.evaluate(el => getComputedStyle(el).fontVariantNumeric)).toBe('tabular-nums');
  expect(await page.locator('#oq-text').evaluate(el => el.scrollWidth > el.clientWidth), 'the timer fits even while the label needs an ellipsis').toBe(true);
});

import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

const open = (page: Page, state: string, locale = 'en'): Promise<void> => openVerifiedFrame(page, 'feedback-form', state, 'noon', { locale });

// #3096: the longest language must fit, too.
for (const [width, height] of [[1280, 800], [393, 852], [844, 390], [320, 568]] as const) {
  test(`feedback form: nothing is cut sideways at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    for (const locale of LANGS) for (const state of ['as-account', 'bug', 'signed-out']) {
      await open(page, state, locale);
      const cut = await page.locator('#m-feedback').evaluate(card => [...card.querySelectorAll<HTMLElement>('*')].filter(el => {
        const box = card.getBoundingClientRect(), r = el.getBoundingClientRect();
        return r.width > 0 && !el.closest('svg, .pclose') && (r.left < box.left - 1 || r.right > box.right + 1 || el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0);
      }).map(el => el.id || el.className || el.textContent));
      expect(cut, `${locale} ${state}`).toEqual([]);
    }
  });
}

test('feedback form: Tab goes from the tabs over the faces and the text to the sender and Send', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari leaves buttons out of the Tab order unless its setting says otherwise');
  await open(page, 'as-account');
  await page.locator('#fb-tab-feedback').focus();
  const order: string[] = [];
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent!));
  }
  expect(order).toEqual(['fb-rate-1', 'fb-rate-2', 'fb-rate-3', 'fb-rate-4', 'fb-rate-5', 'fb-text', 'Anonymous', 'Sunny', 'fb-send']);
});

test('feedback form: the choice of the sender keeps the focus, and the thanks takes it', async ({ page }) => {
  await open(page, 'sent');
  await expect(page.locator('#fb-done')).toBeFocused();
  await open(page, 'as-account');
  await page.getByRole('button', { name: 'Anonymous' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Anonymous' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Anonymous' })).toHaveAttribute('aria-pressed', 'true');
});

// #3096: the card that asks by itself stands above the event and Again and leaves every other control of the home screen free.
for (const [width, height] of [[1280, 720], [1280, 800], [1024, 768], [1920, 1080], [1280, 600], [1100, 620], [393, 852], [844, 390], [320, 568]] as const) {
  test(`question for a rating: fits and covers no control at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    for (const locale of LANGS) {
      await openVerifiedFrame(page, 'home-rating-ask', 'asked', 'noon', { locale });
      await page.evaluate(() => Promise.all(document.querySelector('.ra-card')!.getAnimations().map(a => a.finished)));
      const found = await page.evaluate(() => {
        const card = document.querySelector('.ra-card')!, box = card.getBoundingClientRect(), shown = (el: Element): boolean => el.checkVisibility({ visibilityProperty: true });
        const cut = [...card.querySelectorAll<HTMLElement>('*')].filter(el => {
          const r = el.getBoundingClientRect();
          return !el.closest('svg') && (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 || el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0);
        }).map(el => el.id || el.textContent);
        const covered = [...document.querySelectorAll('#m-step1 button')].filter(el => !card.contains(el) && shown(el)).filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
        }).map(el => el.id);
        return { cut, covered, inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0, play: shown(document.getElementById('m-playbig')!) };
      });
      expect(found, locale).toEqual({ cut: [], covered: [], inside: true, play: true });
    }
  });
}

test('question for a rating: Tab goes over the faces to Not now, then to the event and Again', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari leaves buttons out of the Tab order unless its setting says otherwise');
  await openVerifiedFrame(page, 'home-rating-ask', 'asked', 'noon', { locale: 'en' });
  await page.locator('#ra-rate-1').focus();
  const order: string[] = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement!.id)); }
  expect(order.slice(0, 5)).toEqual(['ra-rate-2', 'ra-rate-3', 'ra-rate-4', 'ra-rate-5', 'ra-later']);
  expect(['m-event', 'm-again']).toContain(order[5]);
});

// #3206: typing past `maxlength` must not leave half of an emoji; the game's own cut covers only what it sends.
for (const [id, state, field] of [['feedback-form', 'as-account', '#fb-text'], ['playtest-question', 'empty', '#pq-text']] as const) {
  test(`3206 ${id}: an emoji at the maxlength leaves no half of it in the field`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const text = page.locator(field), max = Number(await text.getAttribute('maxlength'));
    for (const emoji of ['\u{1F3D0}', '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}']) {
      await text.fill('x'.repeat(max - 1));
      await text.press('End');
      await page.keyboard.insertText(emoji);
      const value = await text.inputValue();
      expect(value.length).toBeLessThanOrEqual(max);
      expect(value).not.toMatch(/\p{Surrogate}/u);
    }
  });
}

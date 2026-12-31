import { expect, test, type Page } from '../support/test';
import { openCase } from './open-case';

// #3159: on the narrowest phone a board title is never cut and the switch knob covers no letter, in every language.
const LOCALES = ['en', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'da'];
/** Without `verify=off`: the frame then plays the state, which gives the winner its long name. */
const open = (page: Page, id: string, state: string, locale: string) => openCase(page, id, { frame: true, query: `state=${state}&locale=${locale}` });

for (const locale of LOCALES) {
  for (const [id, state, title] of [['fullscreen-offer', 'shown', '#fullscreen-offer-title'], ['game-over-figures', 'long-names', '#gameover-title']] as const) {
    test(`${id} title is shown in full at 320px: ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await open(page, id, state, locale);
      await expect.poll(() => page.locator(title).evaluate(h => h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight)).toBe(true);
      if (id === 'game-over-figures') {
        await expect(page.locator(title)).toContainText('Maximiliane-Sophie');
        // Two lines grow upwards: the ribbon reaches no deeper into the card than one line does (22px and its shadow; under half a pixel comes from
        // the font rounding of another system).
        expect(await page.locator(title).evaluate(h => h.getBoundingClientRect().bottom - h.closest('.board')!.getBoundingClientRect().top)).toBeLessThan(26.5);
      }
    });
  }
  for (const state of ['off', 'on']) {
    test(`switch knob covers no letter: ${locale} ${state}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await open(page, 'toggle-switch', state, locale);
      const clear = await page.locator('.swt').first().evaluate(b => {
        const knob = b.querySelector('.swknob')!.getBoundingClientRect(), text = b.querySelector('.txt')!.getBoundingClientRect();
        return b.getAttribute('aria-checked') === 'true' ? knob.left - text.right : text.left - knob.right;
      });
      expect(clear).toBeGreaterThan(0);
    });
  }
}

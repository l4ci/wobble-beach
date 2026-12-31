import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2524, #3180: the Invite tab of the Friends screen; an empty friends list has a button to it. It fits a phone and a desktop card,
 * and keyboard and pad reach its controls.
 */
const LAYOUTS = [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1280, height: 800 }] as const;

for (const layout of LAYOUTS) {
  test(`2524 3180 the Invite tab fits the card (${layout.name})`, async ({ page }) => {
    await page.setViewportSize({ width: layout.width, height: layout.height });
    await openVerifiedFrame(page, 'friends', 'invite-phone');
    const fits = await page.locator('#fr-invite').evaluate(pane => {
      const card = document.getElementById('m-friends')!.getBoundingClientRect();
      return [...pane.querySelectorAll<HTMLElement>('#fr-ref-intro, #fr-ref-copy, #fr-ref-qr-open')].map(el => {
        const box = el.getBoundingClientRect();
        return { id: el.id, inside: box.width > 0 && box.left >= card.left && box.right <= card.right, clipped: el.scrollWidth > el.clientWidth };
      });
    });
    expect(fits.map(f => f.id)).toEqual(['fr-ref-intro', 'fr-ref-copy', 'fr-ref-qr-open']);
    for (const f of fits) expect(f, `${f.id} inside the card, not clipped`).toEqual({ id: f.id, inside: true, clipped: false });
  });
}

test('3180 the empty list button opens the Invite tab and focuses it', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
  await page.locator('#fr-invite-open').click();
  await expect(page.locator('#fr-tab-invite')).toBeFocused();
  await expect(page.locator('#fr-invite')).toBeVisible();
});

test('3180 Tab from the Invite tab goes to the link, Copy and the QR code button', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'invite-phone');
  await page.locator('#fr-tab-invite').focus();
  for (const next of ['#fr-ref-url-box', '#fr-ref-copy', '#fr-ref-qr-open']) {
    await page.keyboard.press('Tab');
    await expect(page.locator(next)).toBeFocused();
  }
});

const pad = (page: Page, action: string) => page.evaluate(async act => {
  const keys = '/src/ui/keyboard-nav.ts', routes = '/src/ui/router.ts';
  const { createMenuKeyboard } = await import(/* @vite-ignore */ keys) as typeof import('../../src/ui/keyboard-nav');
  const { ScreenRouter } = await import(/* @vite-ignore */ routes) as typeof import('../../src/ui/router');
  const router = new ScreenRouter(); router.register({ id: 'm-friends', group: 'menu' }, document.getElementById('m-friends')!);
  createMenuKeyboard(document.getElementById('menu')!, router).menuAction(act as 'down');
}, action);
/** The focused control's id; a player's row, which opens the profile, by its place in the list. */
const focused = (page: Page) => page.evaluate(() => { const el = document.activeElement!; return el.id || `row ${[...document.querySelectorAll('#fr-list .fr-row')].findIndex(row => row.contains(el)) + 1}`; });

test('3180 pad down from the Invite tab goes to the link field', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'invite-phone');
  await page.locator('#fr-tab-invite').focus();
  await pad(page, 'down');
  await expect(page.locator('#fr-ref-url-box')).toBeFocused();
  // The catalog state presses the same way through the game's navigation and checks the focus (`focused: true`).
  await openVerifiedFrame(page, 'friends', 'invite-pad-focus');
  await expect(page.locator('#fr-ref-url-box')).toBeFocused();
});

// Each player found is a stop, then the one action on them; the first is a friend already and has none.
const FOUND = ['row 1', 'row 2', 'fr-find-MalikPublicId000000001', 'row 3', 'fr-find-MalikPublicId000000008', 'row 4', 'fr-find-MalouPublicId000000009', 'row 5', 'fr-find-MaltePublicId000000010'] as const;
// While the field has text, the answer stands in the place of the friends list (#3067); the invite is on its own tab (#3180).
for (const [state, between] of [['search-offline', ['fr-search-retry']], ['search-results', FOUND]] as const)
  test(`3067 the search answer stays in reach by Tab and pad (${state})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openVerifiedFrame(page, 'friends', state);
    await expect(page.locator('#fr-invite')).toBeHidden();
    const field = page.locator('#fr-search-text');
    await field.focus();
    const order: string[] = [];
    for (let i = 0; i <= between.length; i++) { await page.keyboard.press('Tab'); order.push(await focused(page)); }
    expect(order).toEqual(['fr-search-clear', ...between]);

    await field.focus();
    const rows = ['row 1', 'row 2', 'row 3', 'row 4', 'row 5'];   // the buttons are to the right of their rows
    const expected = state === 'search-results' ? rows : between;
    const down: string[] = [];
    for (let i = 0; i < expected.length; i++) { await pad(page, 'down'); down.push(await focused(page)); }
    expect(down).toEqual(expected);
  });

for (const locale of LANGS) {
  test(`3180 the three tab names show in full at 390 px (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openVerifiedFrame(page, 'friends', 'invite-phone', 'noon', { locale });
    const tabs = await page.locator('#fr-tabs [role=tab]').evaluateAll(els => els.map(el => ({ id: el.id, cut: el.scrollWidth > el.clientWidth })));
    expect(tabs).toEqual(['friends', 'requests', 'invite'].map(id => ({ id: `fr-tab-${id}`, cut: false })));
  });
}

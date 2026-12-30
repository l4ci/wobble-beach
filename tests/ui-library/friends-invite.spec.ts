import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

/**
 * #2524: with no friends, the Friends tab shows "Invite friends" (the profile's component) under its empty line. It fits a phone
 * and a desktop card, and keyboard and pad focus reach Copy link after the search field above the list (#3067).
 */
const LAYOUTS = [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1280, height: 800 }] as const;

for (const layout of LAYOUTS) {
  test(`2524 empty Friends tab: the invite fits the card (${layout.name})`, async ({ page }) => {
    await page.setViewportSize({ width: layout.width, height: layout.height });
    await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
    const fits = await page.locator('#fr-invite').evaluate(pane => {
      const card = document.getElementById('m-friends')!.getBoundingClientRect();
      return [...pane.querySelectorAll<HTMLElement>('#fr-ref-intro, #fr-ref-link-value, #fr-ref-copy, #fr-ref-share')].map(el => {
        const box = el.getBoundingClientRect();
        return { id: el.id, inside: box.width > 0 && box.left >= card.left && box.right <= card.right, clipped: el.scrollWidth > el.clientWidth };
      });
    });
    expect(fits.map(f => f.id)).toEqual(['fr-ref-intro', 'fr-ref-link-value', 'fr-ref-copy', 'fr-ref-share']);
    for (const f of fits) expect(f, `${f.id} inside the card, not clipped`).toEqual({ id: f.id, inside: true, clipped: false });
  });
}

test('2524 empty Friends tab: Tab from the Friends tab goes to the search field, then Copy link, then Share', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
  await page.locator('#fr-tab-friends').focus();
  for (const next of ['#fr-search-text', '#fr-ref-copy', '#fr-ref-share']) {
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

test('2524 empty Friends tab: pad down from the Friends tab goes to the search field, then Copy link', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'friends-empty-invite');
  await page.locator('#fr-tab-friends').focus();
  await pad(page, 'down');
  await expect(page.locator('#fr-search-text')).toBeFocused();
  await pad(page, 'down');
  await expect(page.locator('#fr-ref-copy')).toBeFocused();
  // The catalog state presses the same way through the game's navigation and checks the focus (`focused: true`).
  await openVerifiedFrame(page, 'friends', 'invite-pad-focus');
  await expect(page.locator('#fr-ref-copy')).toBeFocused();
});

// Each player found is a stop, then the one action on them; the first is a friend already and has none.
const FOUND = ['row 1', 'row 2', 'fr-find-MalikPublicId000000001', 'row 3', 'fr-find-MalikPublicId000000008', 'row 4', 'fr-find-MalouPublicId000000009', 'row 5', 'fr-find-MaltePublicId000000010'] as const;
// While the field has text, the answer stands in the place of the friends list and the invitation stays under it (#3067).
for (const [state, between] of [['search-short', []], ['search-loading', []], ['search-none', []], ['search-limited', []], ['search-offline', ['fr-search-retry']], ['search-results', FOUND]] as const)
  test(`3067 the invitation stays in reach by Tab and pad during a search (${state})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openVerifiedFrame(page, 'friends', state);
    const field = page.locator('#fr-search-text');
    await field.focus();
    const order: string[] = [];
    while (order.at(-1) !== 'fr-ref-share' && order.length < 20) { await page.keyboard.press('Tab'); order.push(await focused(page)); }
    expect(order).toEqual(['fr-search-clear', ...between, 'fr-ref-copy', 'fr-ref-share']);

    await field.focus();
    const down: string[] = [];
    while (down.at(-1) !== 'fr-ref-copy' && down.length < 12) { await pad(page, 'down'); down.push(await focused(page)); }
    const rows = ['row 1', 'row 2', 'row 3', 'row 4', 'row 5'];   // the buttons are to the right of their rows
    expect(down).toEqual([...state === 'search-results' ? rows : between, 'fr-ref-copy']);
  });

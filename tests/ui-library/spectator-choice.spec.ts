import { expect, test, type Page } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

// Who may watch a custom match (#2895): the host's row in the room panel and the pill both players see.
const VIEWPORTS = ['844x390', '390x844', '320x568', '1280x800'];
const resize = async (page: Page, viewport: string): Promise<void> => {
  const [width, height] = viewport.split('x').map(Number) as [number, number];
  await page.setViewportSize({ width, height });
  // The menu rescales a frame after the resize.
  await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
};

for (const locale of LANGS) test(`the row and the pill fit every size (${locale})`, async ({ page }) => {
  const faults: string[] = [];
  await openVerifiedFrame(page, 'online-lobby-spectators', 'spectators-friends', 'noon', { locale });
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of VIEWPORTS) {
    await resize(page, viewport);
    faults.push(...(await page.locator('#ol-watch').evaluate(row => {
      const box = (el: Element) => el.getBoundingClientRect(), card = box(row.closest('.olcard')!), create = box(document.getElementById('ol-create')!), reset = box(document.getElementById('reset-olcu-')!);
      const parts = [row.querySelector('.rl')!, ...row.querySelectorAll('.chip')], chips = parts.slice(1);
      const label = box(parts[0]!);
      return [
        parts.some(p => box(p).left < card.left || box(p).right > card.right - 3) ? 'leaves the card' : '',
        parts.some(p => p.scrollWidth > p.clientWidth + 1 && p.clientWidth > 0) ? 'cuts a text' : '',
        chips.some(c => box(c).height > 60) ? 'breaks a chip into lines' : '',
        chips.some(c => box(c).left < label.right && box(c).right > label.left && box(c).top < label.bottom && box(c).bottom > label.top) ? 'covers its label' : '',
        box(chips[0]!).top !== box(chips[1]!).top ? 'puts the choices on two lines' : '',
        box(row).top < reset.bottom || box(row).bottom > create.top ? 'touches a neighbour' : '',
      ].filter(Boolean);
    })).map(fault => `${viewport} row ${fault}`));
  }
  await openVerifiedFrame(page, 'online-status-spectators', 'guest-none', 'noon', { locale });
  for (const viewport of VIEWPORTS) {
    await resize(page, viewport);
    if (!await page.locator('#os-rules .pill').last().evaluate(pill => { const a = pill.getBoundingClientRect(), b = pill.closest('#m-online-status')!.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && pill.scrollWidth <= pill.clientWidth + 1; })) faults.push(`${viewport} pill leaves the board`);
  }
  expect(faults).toEqual([]);
});

test('the host picks with mouse and keyboard; Reset leaves the choice alone and Standard has none', async ({ page }) => {
  await openVerifiedFrame(page, 'online-lobby-spectators', 'spectators-friends');
  const chips = page.locator('#ol-spectators .chip');
  await expect(page.getByRole('group', { name: 'Zuschauer' })).toBeVisible();
  await chips.nth(1).click();
  await expect(chips.nth(1)).toHaveClass(/\bon\b/);
  await chips.nth(0).focus(); await page.keyboard.press('Enter');
  await expect(chips.nth(0)).toHaveClass(/\bon\b/);
  await expect(chips.nth(0), 'the redraw keeps the focus').toBeFocused();
  await chips.nth(1).click();
  await page.locator('#olcu-deuce .chip').nth(1).click();
  await page.locator('#reset-olcu-').click();
  await expect(chips.nth(1)).toHaveClass(/\bon\b/);
  await page.locator('#ol-rules button').first().click();
  await expect(page.locator('#ol-watch')).toBeHidden();
  await page.locator('#ol-rules button').nth(1).click();
  await expect(chips.nth(1)).toHaveClass(/\bon\b/);
});

test('the game itself does not ask yet, because friends cannot watch', async ({ page }) => {
  await openVerifiedFrame(page, 'online-lobby', 'custom-rules');
  await expect(page.locator('#ol-custom')).toBeVisible();
  await expect(page.locator('#ol-watch')).toHaveCount(0);
});

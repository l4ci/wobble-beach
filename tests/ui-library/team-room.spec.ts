import { expect, test } from '@playwright/test';
import { LANGS } from '../../src/i18n';
import { openCase } from './open-case';

// #3000: the room of two against two. The QR code hides behind a button only on a phone held sideways.
const open = (page: Parameters<typeof openCase>[0], state: string, viewport: string, locale = 'de') =>
  openCase(page, 'team-room', { query: `&state=${state}&locale=${locale}&viewport=${viewport}&verify=off` });

for (const [viewport, sideways] of [['320x568', false], ['390x844', false], ['740x360', true], ['844x390', true], ['1280x800', false]] as const) {
  test(`the QR code of the room ${sideways ? 'opens from a button' : 'is on the board'} at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'waiting', viewport), button = frame.locator('#tr-qr-open');
    await expect(frame.locator('#os-code')).toBeVisible();
    await expect(frame.locator('#os-qr')).toBeVisible({ visible: !sideways });
    await expect(button).toBeVisible({ visible: sideways });
    if (!sideways) return;
    await button.click();
    await expect(frame.locator('#tr-qr svg')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(frame.locator('#tr-pop')).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test('a tap on a bot moves the own wobble there, and a tap on the other person does nothing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCase(page, 'team-room', { frame: true, query: '&state=joined' });
  await page.locator('[data-place="3"]').click();
  await expect(page.locator('[data-place="3"]')).toHaveClass(/me/);
  await expect(page.locator('[data-place="2"]')).toHaveClass(/bot/);
  await page.locator('[data-place="1"]').click({ force: true });
  await expect(page.locator('[data-place="3"]')).toHaveClass(/me/);
  await expect(page.locator('[data-place="1"]')).toContainText('Bo');
});

test('all words of the room fit in every language', async ({ page }) => {
  for (const locale of LANGS) for (const viewport of ['320x568', '844x390']) {
    const frame = await open(page, 'waiting', viewport, locale);
    const wide = await frame.locator('#m-online-status').evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('.btn,.ostitle,.tm-plate,.strip,.tr-foot')]
      .filter(el => el.checkVisibility() && el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.className));
    expect.soft(wide, `${locale} ${viewport}`).toEqual([]);
  }
});

// The own name has a line of its own, "(You)" stands below it. The longest name (18 characters) may end with dots.
for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) for (const [id, state] of [['team-room', 'longer-names'], ['team-setup', 'longer-name']] as const) {
  test(`names of two words show in full in every language, ${id} at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const locale of LANGS) {
      await openCase(page, id, { frame: true, query: `&state=${state}&locale=${locale}` });
      const cut = await page.locator('.tm-plate').evaluateAll(plates => plates.flatMap(plate => [plate, ...plate.querySelectorAll('b span,small')])
        .filter(el => el.scrollWidth > el.clientWidth).map(el => `${el.textContent} ${el.scrollWidth} > ${el.clientWidth}`));
      expect.soft(cut, locale).toEqual([]);
      await expect.soft(page.locator('.tm-place.me .tm-plate b')).toHaveText('Captain Crab');
      await expect.soft(page.locator('.tm-place.me .tm-plate small')).toContainText(/^\(.+\)/);
    }
  });
}

import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

for (const locale of ['de', 'en']) {
  test(`2374 admin account names: visible link, hidden mark and unpublished row in ${locale}`, async ({ page }) => {
    await openVerifiedFrame(page, 'admin-accounts', 'ready', 'noon', { locale });
    const rows = page.locator('[data-account-row]');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).getByRole('link', { name: 'Ada <Beach>', exact: true })).toHaveAttribute('href', '#/p/AAAAAAAAAAAAAAAAAAAAAA');
    await expect(rows.nth(1)).toContainText('Hidden Bea');
    await expect(rows.nth(1).locator('[data-account-hidden]')).toContainText(locale === 'de' ? 'Verborgen' : 'Hidden');
    await expect(rows.nth(1).getByRole('link')).toHaveCount(0);
    await expect(rows.nth(2).locator('[data-account-name], a')).toHaveCount(0);
    await expect(rows.nth(2)).toContainText('00000000-0000-4000-8000-000000000003');
    await expect(rows.nth(2)).toContainText(locale === 'de' ? 'Unbekannt' : 'Unknown');
    const link = rows.nth(0).getByRole('link');
    await link.focus();
    await expect(link).toBeFocused();
    await page.locator('#admin-account-list').scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`admin-accounts-${locale}.png`) });
  });
}

for (const state of ['linked-name', 'hidden-name', 'no-name', 'older-server']) {
  test(`2374 admin account catalog state ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'admin-accounts', state);
    if (state === 'older-server') {
      await expect(page.locator('[data-account-row]')).toHaveCount(3);
      await expect(page.locator('[data-account-name], #admin-account-list a')).toHaveCount(0);
    }
  });
}

for (const locale of ['de', 'en']) {
  test(`2374 admin account names fit 320px in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'admin-accounts', 'ready', 'noon', { locale });
    for (const row of await page.locator('[data-account-row]').all()) {
      expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#admin-account-list').scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`admin-accounts-320-${locale}.png`) });
  });
}

test('2374 admin room table keeps its existing presentation within the screen budget', async ({ page }) => {
  await openVerifiedFrame(page, 'admin-system', 'rooms-table');
  const table = page.locator('.admin-rooms-table');
  expect(await table.evaluate(el => {
    const css = getComputedStyle(el);
    return { layout: css.tableLayout, font: css.fontSize, spacing: css.borderSpacing, numbers: css.fontVariantNumeric };
  })).toEqual({ layout: 'fixed', font: '13px', spacing: '0px 6px', numbers: 'tabular-nums' });
  expect(await table.locator('tbody th').first().evaluate(el => {
    const css = getComputedStyle(el);
    return { align: css.textAlign, weight: css.fontWeight };
  })).toEqual({ align: 'left', weight: '400' });
  expect(await table.locator('td:last-child').first().evaluate(el => getComputedStyle(el).overflowWrap)).toBe('anywhere');
});

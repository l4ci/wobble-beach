import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test.describe.configure({ mode: 'parallel' });

// #1965: one button in the shared Custom rules panel sets every modifier back to its standard value.
const screens = [
  ['solo', 'setup-custom-rules', 'custom-rules', 'cu-'],
  ['tournament', 'tournament-rules-popup', 'open', 'tcu-'],
  ['online', 'online-lobby', 'custom-rules', 'olcu-'],
] as const;

for (const [screen, id, state, prefix] of screens) {
  test(`${screen} reset sets every modifier back to its standard value`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const root = page.locator(`#rules-${prefix}`);
    const reset = page.locator(`#reset-${prefix}`);
    await expect(reset).toBeVisible();
    await expect(reset).toHaveText('Reset to defaults');
    // Change one row of each tab, then reset with the keyboard.
    const points = page.locator(`#${prefix}points [role=combobox]`);
    await points.press('Enter'); await points.press('End'); await points.press('Enter');
    await expect(points).toContainText('25');
    await root.getByRole('tab', { name: /^Special/ }).click();
    await page.locator(`#${prefix}catchup .chip`).last().click();
    await expect(root.getByRole('tab', { name: /^Special/ })).toHaveAttribute('data-changed', 'true');
    if (screen === 'tournament') await expect(page.locator('#t-pills')).toContainText('25');
    await expect(reset).toBeEnabled();
    await reset.focus();
    await reset.press('Enter');
    for (const tab of await root.getByRole('tab').all()) await expect(tab).toHaveAttribute('data-changed', 'false');
    await expect(page.locator(`#${prefix}catchup .chip.on`)).toHaveText('Off');
    await root.getByRole('tab', { name: /^Basic/ }).click();
    await expect(points).toContainText('15');
    if (screen === 'tournament') await expect(page.locator('#t-pills')).not.toContainText('25');
    // Custom stays on: the panel is still shown, and the button is disabled now that every modifier is standard.
    await expect(root).toBeVisible();
    await expect(reset).toBeDisabled();
  });
}

test('reset is disabled while every modifier is standard and keeps keyboard focus in the panel', async ({ page }) => {
  await openVerifiedFrame(page, 'setup-custom-rules', 'reset-disabled', 'noon', { locale: 'en' });
  const reset = page.locator('#reset-cu-');
  await expect(reset).toBeDisabled();
  const points = page.locator('#cu-points [role=combobox]');
  await points.press('Enter'); await points.press('End'); await points.press('Enter');
  await expect(reset).toBeEnabled();
  await reset.focus();
  await reset.press(' ');
  await expect(reset).toBeDisabled();
  await expect(page.locator('#tab-cu-basic')).toBeFocused();
});

test('reset is disabled in a locked panel', async ({ page }) => {
  await openVerifiedFrame(page, 'setup-custom-rules', 'reset-locked', 'noon', { locale: 'en' });
  await expect(page.locator('#cu-points [role=combobox]')).toBeDisabled();
  await expect(page.locator('#reset-cu-')).toBeDisabled();
});

for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']) {
  test(`reset label is translated and fits 320px in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'setup-custom-rules', 'reset-enabled', 'noon', { locale });
    const reset = page.locator('#reset-cu-');
    await expect(reset).toBeEnabled();
    const text = (await reset.textContent())!.trim();
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain('menu.');
    expect(await reset.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const box = (await reset.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });
}

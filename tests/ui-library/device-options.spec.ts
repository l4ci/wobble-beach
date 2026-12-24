import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

test('device-options: saved unavailable devices stay disabled in every picker', async ({ page }) => {
  const frame = await openCase(page, 'device-options', { query: '&verify=off&view=whole' });
  for (const screen of ['profile', 'match', 'tournament']) {
    const row = frame.locator(`#device-${screen}`);
    await expect(row.getByRole('button', { name: 'WASD', exact: true })).toBeDisabled();
    await expect(row.getByRole('button', { name: 'Touch', exact: true })).toBeEnabled();
    await expect(row.getByRole('button')).toHaveCount(2);
  }
  await expect(frame.locator('#device-profile .chip.on')).toHaveText('Touch');
  await expect(frame.locator('#device-available button')).toHaveCount(6);
  await expect(frame.locator('#device-available button:disabled')).toHaveCount(0);
  await frame.locator('#device-profile').getByRole('button', { name: 'Touch', exact: true }).click();
  await expect(page.locator('#events li', { hasText: 'profile.inputs' })).toBeVisible();
});

test('chips-colors: a screen reader gets the name and the selected state of every colour chip, and the state follows a pick', async ({ page }) => {
  const frame = await openCase(page, 'chips-colors', { query: '&verify=off&view=whole' });
  const row = frame.locator('.chips.sw');
  // Role queries read the accessibility tree: `pressed` is what assistive technology gets, not the class.
  await expect(row.getByRole('button', { pressed: true })).toHaveAccessibleName('Zufall');
  const names = await row.getByRole('button').evaluateAll(buttons => buttons.map(b => b.textContent || (b as HTMLElement).title));
  expect(names.every(Boolean)).toBe(true);
  for (const [i, name] of names.entries()) await expect(row.getByRole('button').nth(i)).toHaveAccessibleName(name);
  await expect(row.getByRole('button', { pressed: false })).toHaveCount(names.length - 1);
  // The keyboard picks as before; the state moves with the look.
  await row.getByRole('button', { name: 'Rot', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(row.getByRole('button', { pressed: true })).toHaveAccessibleName('Rot');
  await expect(row.getByRole('button', { pressed: true })).toHaveClass(/\bon\b/);
  await expect(row.getByRole('button', { pressed: false })).toHaveCount(names.length - 1);
});

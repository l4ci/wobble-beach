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

test('device-options: every declared state verifies against the production pickers', async ({ page }) => {
  await openCase(page, 'device-options');
  for (const state of ['unavailable-profile', 'unavailable-match', 'unavailable-tournament', 'available']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
});

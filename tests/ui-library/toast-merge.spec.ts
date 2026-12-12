// Chromium checks retained native focus and merged actions; popup geometry and icon specs also cover WebKit.
import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

test('merged reward toast has a verified catalog state', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'merged-toast', 'noon', { holdToasts: true });
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .tt')).toContainText('70');
});

test('merging preserves the focused popup and claims every constituent reward', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  await page.clock.install(); await page.clock.pauseAt(new Date());
  const origin = page.getByRole('button', { name: 'Show toast', exact: true });
  await origin.focus();
  await page.evaluate(async () => {
    Reflect.set(window, '__mergedClaims', []);
    const path = '/src/ui/components/toast.ts';
    const { toast } = await import(/* @vite-ignore */ path);
    toast({ gain: 'quest:wins', title: 'Quest complete', sub: 'Wins', merge: { kind: 'quest-ready' }, open: () => (Reflect.get(window, '__mergedClaims') as string[]).push('wins') });
  });
  const popup = page.locator('#toast .toast-item'); await popup.focus();
  await page.evaluate(async () => {
    const path = '/src/ui/components/toast.ts';
    const { toast } = await import(/* @vite-ignore */ path);
    toast({ gain: 'quest:points', title: 'Quest complete', sub: 'Points', merge: { kind: 'quest-ready' }, open: () => (Reflect.get(window, '__mergedClaims') as string[]).push('points') });
  });
  await expect(popup).toHaveCount(1); await expect(popup).toBeFocused();
  await expect(popup).toContainText('×2'); await expect(popup).toContainText('Wins · Points');
  await page.keyboard.press('Enter');
  await expect(popup).toHaveCount(0); await expect(origin).toBeFocused();
  expect(await page.evaluate(() => Reflect.get(window, '__mergedClaims'))).toEqual(['wins', 'points']);
});

test('Purist drops quest credit promptly while unrelated held notices stay visible', async ({ page }) => {
  await openCase(page, 'quests-home', { frame: true, query: 'verify=off' });
  await page.evaluate(async () => {
    document.dispatchEvent(new Event('quest-fixture-credit'));
    const path = '/src/ui/components/toast.ts';
    const { toast, holdToastTimers } = await import(/* @vite-ignore */ path);
    toast('Unrelated notice');
    holdToastTimers();
  });
  await expect(page.locator('#toast .toast-item')).toHaveCount(2);
  await page.evaluate(() => document.dispatchEvent(new Event('quest-fixture-purist')));
  await expect(page.locator('#toast .tt')).toHaveText(['Unrelated notice'], { timeout: 1000 });
});

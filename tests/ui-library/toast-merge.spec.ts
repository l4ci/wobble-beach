// Chromium checks retained native focus and merged actions; popup geometry and icon specs also cover WebKit.
import { expect, test, type Page } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

test('merged reward toast has a verified catalog state', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-toast', 'merged-toast', 'noon', { holdToasts: true });
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .tt')).toContainText('70');
});

/** Two finished-quest toasts of one kind: they merge into one popup whose action claims both. Claims land in `window.__mergedClaims`. */
const pushQuest = (page: Page, sub: string, claim: string) => page.evaluate(async ([sub, claim]) => {
  if (!Reflect.get(window, '__mergedClaims')) Reflect.set(window, '__mergedClaims', []);
  const path = '/src/ui/components/toast.ts';
  const { toast } = await import(/* @vite-ignore */ path);
  toast({ gain: 'quest:wins', title: 'Quest complete', sub, merge: { kind: 'quest-ready' }, action: { label: 'Claim', run: () => (Reflect.get(window, '__mergedClaims') as string[]).push(claim) } });
}, [sub, claim] as const);
const claims = (page: Page) => page.evaluate(() => Reflect.get(window, '__mergedClaims') as string[]);

test('merging preserves the focused close button; Close claims nothing, the action claims every constituent reward once (#2646)', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  await page.clock.install(); await page.clock.pauseAt(new Date());
  const origin = page.getByRole('button', { name: 'Show toast', exact: true });
  await origin.focus();
  const popup = page.locator('#toast .toast-item'), close = popup.locator('button.toast-close'), claim = popup.locator('button.toast-action');
  await pushQuest(page, 'Wins', 'wins');
  await close.focus();
  await pushQuest(page, 'Points', 'points');
  await expect(popup).toHaveCount(1); await expect(close).toBeFocused();
  await expect(popup).toContainText('×2'); await expect(popup).toContainText('Wins · Points');
  // The two controls have their own names: the action is no longer announced as Close.
  await expect(close).toHaveAccessibleName(/^(Close|Schließen)$/); await expect(claim).toHaveAccessibleName('Claim');
  await page.keyboard.press('Enter');
  await expect(popup).toHaveCount(0); await expect(origin).toBeFocused();
  expect(await claims(page)).toEqual([]);
  await pushQuest(page, 'Wins', 'wins'); await pushQuest(page, 'Points', 'points');
  await expect(popup).toHaveCount(1);
  await claim.focus(); await page.keyboard.press('Enter');
  await expect(popup).toHaveCount(0); await expect(origin).toBeFocused();
  expect(await claims(page)).toEqual(['wins', 'points']);
});

test('the × of an action toast only closes it, its copy takes no press, and expiry runs no action (#2646)', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  await page.clock.install(); await page.clock.pauseAt(new Date());
  const popup = page.locator('#toast .toast-item'), close = popup.locator('button.toast-close'), claim = popup.locator('button.toast-action');
  await pushQuest(page, 'Wins', 'wins');
  await popup.locator('.toast-copy').click();
  await expect(popup).toHaveCount(1);
  await close.click();
  await expect(popup).toHaveCount(0);
  await pushQuest(page, 'Wins', 'wins');
  await expect(popup).toHaveCount(1);
  await page.clock.runFor(4500);
  await expect(popup).toHaveCount(0);
  expect(await claims(page)).toEqual([]);
  await pushQuest(page, 'Wins', 'wins');
  await claim.click();
  await expect(popup).toHaveCount(0);
  expect(await claims(page)).toEqual(['wins']);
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

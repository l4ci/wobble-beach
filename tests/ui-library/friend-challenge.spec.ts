import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

for (const locale of ['de', 'en']) for (const width of [360, 1280]) {
  test(`2328 challenge prompt supports keyboard answers and fits (${locale} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openVerifiedFrame(page, 'friend-challenge', 'incoming-standard', 'noon', { locale });
    const host = page.locator('#friend-challenge');
    await expect(host).toHaveAttribute('role', 'dialog');
    await expect(host).toHaveAttribute('aria-modal', 'true');
    const box = await host.locator('.board').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await expect(page.locator('#fc-accept')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#fc-decline')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#fc-accept')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(host).toHaveAttribute('data-state', 'accepted');
    await expect(page.locator('#fc-dismiss')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(host).toBeHidden();
  });
}

test('2328 incoming challenge defaults to Accept for gamepad confirmation', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'incoming-standard');
  await expect(page.locator('#fc-accept')).toBeFocused();
  await page.evaluate(async () => {
    const keyboardPath = '/src/ui/keyboard-nav.ts', routerPath = '/src/ui/router.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ keyboardPath) as typeof import('../../src/ui/keyboard-nav');
    const { ScreenRouter } = await import(/* @vite-ignore */ routerPath) as typeof import('../../src/ui/router');
    const background = document.createElement('div'); background.id = 'm-step1';
    document.getElementById('cardwrap')!.append(background);
    const router = new ScreenRouter(); router.register({ id: 'm-step1', group: 'menu' }, background);
    createMenuKeyboard(document.getElementById('menu')!, router).menuAction('confirm');
  });
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'accepted');
});

test('2328 challenge incoming Escape declines and returns focus to the opener', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'idle');
  const opener = page.locator('#fc-fixture-opener');
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#friend-challenge')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#friend-challenge')).toBeHidden();
  await expect(opener).toBeFocused();
});

test('2328 challenge waiting Cancel restores the menu', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'waiting');
  await page.locator('#fc-cancel').click();
  await expect(page.locator('#friend-challenge')).toBeHidden();
  await expect(page.locator('#cardwrap')).not.toHaveAttribute('inert');
});

test('2328 challenge restores its exact opener after a row redraw', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'idle');
  const opener = page.locator('#fc-fixture-opener');
  await opener.focus(); await page.keyboard.press('Enter');
  await opener.evaluate(node => node.replaceWith(node.cloneNode(true)));
  await page.keyboard.press('Escape');
  await expect(page.locator('#friend-challenge')).toBeHidden();
  await expect(opener).toBeFocused();
});

for (const state of ['sending', 'incoming-expiring', 'accepted', 'declined', 'no-answer', 'friend-offline', 'friend-busy', 'cancelled', 'rate-limited', 'unavailable']) {
  test(`2328 challenge library verifies ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'friend-challenge', state);
  });
}
for (const state of ['challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden']) for (const locale of ['de', 'en']) for (const width of [360, 1280]) {
  test(`2328 challenge friend eligibility ${state} (${locale} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openVerifiedFrame(page, 'friends', state, 'noon', { locale });
    const rows = page.locator('#fr-body .fr-row:has(button[data-act="challenge"])');
    await expect(rows).toHaveCount(3);
    const boxes = await rows.evaluateAll(items => items.map(row => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      return { row: box(row), buttons: [...row.querySelectorAll('button')].map(box) };
    }));
    for (const { row, buttons } of boxes) {
      expect(row.left).toBeGreaterThanOrEqual(0); expect(row.right).toBeLessThanOrEqual(width);
      expect(row.top).toBeGreaterThanOrEqual(0); expect(row.bottom).toBeLessThanOrEqual(800);
      for (const button of buttons) {
        expect(button.left).toBeGreaterThanOrEqual(row.left); expect(button.right).toBeLessThanOrEqual(row.right);
        expect(button.top).toBeGreaterThanOrEqual(row.top); expect(button.bottom).toBeLessThanOrEqual(row.bottom);
      }
    }
    const challenge = page.locator('button[data-act="challenge"]').first();
    if (state === 'challenge-online') {
      await expect(challenge).toBeEnabled();
      await challenge.click();
      await expect(challenge).toBeDisabled();
    } else await expect(challenge).toBeDisabled();
  });
}

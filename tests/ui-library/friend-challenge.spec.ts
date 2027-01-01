import { expect, test, type Page } from '../support/test';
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
for (const state of ['challenge-online', 'challenge-offline', 'challenge-match', 'challenge-self-busy', 'challenge-hidden', 'challenge-own-match', 'challenge-own-hidden', 'watch-match']) for (const locale of ['de', 'en']) for (const width of [360, 1280]) {
  test(`2328 challenge friend eligibility ${state} (${locale} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openVerifiedFrame(page, 'friends', state, 'noon', { locale });
    const rows = page.locator('#fr-body .fr-row:has(button[data-act="menu"])');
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
    } else if (state === 'watch-match') await expect(page.locator('button[data-act="watch"]')).toBeEnabled();   // #2895: Watch in the place of Challenge
    else if (state === 'challenge-offline' || state === 'challenge-hidden' || state === 'challenge-match') await expect(challenge).toHaveCount(0);   // #2987, #3254: a friend offline or in a match has only the dots
    else await expect(challenge).toBeDisabled();
  });
}

test('3254 an offline friend who gets a message has a white button', async ({ page }) => {
  await openVerifiedFrame(page, 'friends', 'challenge-message');
  const button = page.locator('button[data-act="challenge"]').first();
  await expect(button).toBeEnabled();
  await expect(button).toHaveCSS('background-image', 'none');
  await expect(button).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

// Chosen rules use the production editor and summary, in both languages and board widths.
for (const state of ['rules-standard', 'rules-custom', 'incoming-custom', 'waiting-custom', 'cancelled-custom', 'incoming-guarded', 'incoming-crossed-guarded']) for (const locale of ['de', 'en']) for (const width of [360, 1280]) {
  test(`2328 chosen challenge rules layout ${state} (${locale} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openVerifiedFrame(page, 'friend-challenge', state, 'noon', { locale });
    const host = page.locator('#friend-challenge'), board = host.locator('.board');
    const box = (await board.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(800);
    expect(await board.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (state.startsWith('rules-')) {
      await expect(page.locator('#fc-send')).toBeVisible();
      await expect(page.locator('#fc-cancel')).toBeVisible();
      if (state === 'rules-custom') {
        await expect(page.locator('#rules-fccu- [role=tab]')).toHaveCount(3);
        await page.locator('#tab-fccu-environment').click();
        await expect(page.locator('#fccu-grav [role=combobox]')).toBeVisible();
      }
    } else {
      await expect(page.locator('#fc-rules .pill')).toHaveCount(10);
      await expect(page.locator('#fc-rules .pill').first()).toHaveCSS('border-radius', '999px');
      await expect(page.locator('#fc-rules .pill').first()).toHaveCSS('border-top-style', 'solid');
      await expect(page.locator('#fc-editor')).toBeHidden();
      if (state === 'incoming-guarded' || state === 'incoming-crossed-guarded') await expect(page.locator('#fc-accept')).toHaveCSS('opacity', '0.45');
    }
    await page.screenshot({ path: test.info().outputPath(`challenge-${state}-${locale}-${width}.png`), animations: 'disabled' });
  });
}

test('2328 chooser keeps drafts, sends chosen Custom rules and cancels without sending', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'rules-standard', 'noon', { locale: 'en' });
  await page.locator('#fc-rule-speed button').last().click();
  const sets = page.locator('#fc-rule-sets button').last();
  await sets.press('Enter');
  await page.locator('#fc-rule-rules button').last().click();
  const points = page.locator('#fccu-points [role=combobox]');
  await points.press('Enter'); await points.press('Home'); await points.press('Enter');
  await page.locator('#fc-rule-rules button').first().click();
  await expect(page.locator('#fc-rule-speed [aria-pressed=true]')).toContainText('Turbo');
  await expect(sets).toHaveText('Best of 5'); await expect(sets).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#fc-rule-rules button').last().click();
  await expect(points).toHaveText('to 5');
  await page.locator('#fc-send').click();
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'waiting');
  await expect(page.locator('#fc-rules')).toContainText('to 5');
  await expect(page.locator('#fc-rules')).not.toContainText('Turbo');
  await page.locator('#fc-cancel').click();
  await expect(page.locator('#friend-challenge')).toBeHidden();
});

async function replaceChooser(page: Page): Promise<void> {
  await page.locator('#fc-fixture-incoming').evaluate((node: HTMLButtonElement) => node.click());
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
  await expect(page.locator('#fc-message')).toBeFocused();
}
async function setClock(page: Page, elapsed: number): Promise<void> {
  await page.locator('#fc-fixture-tick').evaluate((node: HTMLButtonElement, now) => { node.dataset.now = String(now); node.click(); }, elapsed);
}
async function afterGuard(page: Page): Promise<void> {
  await setClock(page, 1000);
  await expect(page.locator('#fc-accept')).toBeEnabled();
}
async function installKeyboard(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const path = '/src/ui/keyboard-nav.ts', routerPath = '/src/ui/router.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ path) as typeof import('../../src/ui/keyboard-nav');
    const { ScreenRouter } = await import(/* @vite-ignore */ routerPath) as typeof import('../../src/ui/router');
    const background = document.createElement('div'); background.id = 'm-step1'; document.getElementById('cardwrap')!.append(background);
    const router = new ScreenRouter(); router.register({ id: 'm-step1', group: 'menu' }, background);
    const keyboard = createMenuKeyboard(document.getElementById('menu')!, router);
    document.getElementById('menu')!.addEventListener('keydown', keyboard.menuKey);
    Reflect.set(window, '__challengeKeyboard', keyboard);
  });
}

for (const key of ['Enter', 'Space']) {
  test(`2328 chooser replacement does not accept a held ${key} and allows a deliberate keyboard answer`, async ({ page }) => {
    await openVerifiedFrame(page, 'friend-challenge', 'rules-standard');
    await page.locator('#fc-rule-rules button').first().focus();
    await page.keyboard.down(key);
    await replaceChooser(page);
    await afterGuard(page);
    await page.keyboard.down(key); await page.keyboard.up(key);
    await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
    await page.keyboard.press('Tab');
    await expect(page.locator('#fc-accept')).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'accepted');
  });
}

test('2328 chooser replacement keeps delayed gamepad refocus neutral and allows explicit navigation', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'rules-standard');
  await page.evaluate(async () => {
    const path = '/src/ui/keyboard-nav.ts', routerPath = '/src/ui/router.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ path) as typeof import('../../src/ui/keyboard-nav');
    const { ScreenRouter } = await import(/* @vite-ignore */ routerPath) as typeof import('../../src/ui/router');
    const background = document.createElement('div'); background.id = 'm-step1'; document.getElementById('cardwrap')!.append(background);
    const router = new ScreenRouter(); router.register({ id: 'm-step1', group: 'menu' }, background);
    const keyboard = createMenuKeyboard(document.getElementById('menu')!, router);
    Reflect.set(window, '__challengeKeyboard', keyboard);
    keyboard.menuAction('confirm');
    document.getElementById('fc-fixture-incoming')!.click();
  });
  await afterGuard(page);
  const started = await page.evaluate(() => performance.now());
  await page.waitForFunction(time => performance.now() - time >= 40, started);
  await expect(page.locator('#fc-message')).toBeFocused();
  await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('confirm'));
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
  await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('down'));
  await expect(page.locator('#fc-accept')).toBeFocused();
  await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('confirm'));
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'accepted');
});

test('2328 chooser replacement blocks a stale pointer release and accepts a fresh pointer action', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'rules-standard');
  await page.locator('#fc-send').hover(); await page.mouse.down();
  await replaceChooser(page); await page.mouse.up();
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
  await afterGuard(page); await page.locator('#fc-accept').click();
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'accepted');
});


for (const state of ['incoming-guarded', 'incoming-crossed-guarded']) test(`2328 replacement Accept ${state} is disabled for pointer keyboard and pad at 999 ms, enabled at 1000 ms`, async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', state);
  await installKeyboard(page);
  const accept = page.locator('#fc-accept');
  await expect(accept).toBeDisabled(); await expect(page.locator('#fc-decline')).toBeEnabled();
  await setClock(page, 999);
  await expect(accept).toBeDisabled();
  const box = (await accept.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Enter');
  await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('confirm'));
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'incoming');
  await setClock(page, 1000); await expect(accept).toBeEnabled();
  await accept.click();
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'accepted');
});

test('2328 replacement Decline works immediately for pointer keyboard and pad during the Accept lock', async ({ page }) => {
  for (const input of ['pointer', 'Enter', 'Space', 'pad']) {
    await openVerifiedFrame(page, 'friend-challenge', 'incoming-guarded');
    await expect(page.locator('#fc-accept')).toBeDisabled();
    if (input === 'pointer') await page.locator('#fc-decline').click();
    else if (input === 'pad') {
      await installKeyboard(page);
      await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('down'));
      await expect(page.locator('#fc-decline')).toBeFocused();
      await page.evaluate(() => (Reflect.get(window, '__challengeKeyboard') as { menuAction(action: string): void }).menuAction('confirm'));
    } else {
      await page.keyboard.press('Tab'); await expect(page.locator('#fc-decline')).toBeFocused();
      await page.keyboard.press(input);
    }
    await expect(page.locator('#friend-challenge')).toBeHidden();
  }
});

test('2328 real keyboard arrows move between chooser rows and child controls retain their arrows', async ({ page }) => {
  await openVerifiedFrame(page, 'friend-challenge', 'rules-standard', 'noon', { locale: 'en' });
  await installKeyboard(page);
  const standard = page.locator('#fc-rule-rules button').first();
  await standard.focus(); await page.keyboard.press('ArrowDown');
  await expect(page.locator('#fc-rule-speed button').first()).toBeFocused();
  // The 1v1/2v2 row stands above the rules (#3248): the arrows reach it in visual order, and it is the dialog's first stop.
  const single = page.locator('#fc-format button').first();
  const team = page.locator('#fc-format button').last();
  await standard.focus(); await page.keyboard.press('ArrowUp'); await expect(team).toBeFocused();
  await page.keyboard.press('ArrowLeft'); await expect(single).toBeFocused();
  await page.keyboard.press('ArrowRight'); await expect(team).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(standard).toBeFocused();
  await page.locator('#fc-cancel').focus(); await page.keyboard.press('Tab'); await expect(single).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(page.locator('#fc-cancel')).toBeFocused();
  await page.locator('#fc-rule-rules button').last().click();
  const points = page.locator('#fccu-points [role=combobox]');
  await points.focus(); await page.keyboard.press('ArrowDown');
  await expect(points).toBeFocused(); await expect(points).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#friend-challenge')).toHaveAttribute('data-state', 'choosing');
  await page.locator('#tab-fccu-basic').focus(); await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-fccu-environment')).toBeFocused();
  await expect(page.locator('#tab-fccu-environment')).toHaveAttribute('aria-selected', 'true');
});

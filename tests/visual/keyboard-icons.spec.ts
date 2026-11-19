import { expect, test, type Locator } from '@playwright/test';
import { PRESETS } from './presets';

async function keyboardIsReadable(button: Locator): Promise<void> {
  const icon = button.locator('svg');
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(icon).toHaveAttribute('focusable', 'false');
  await expect(button.getByRole('img')).toHaveCount(0);
  const layout = await button.evaluate(el => {
    const svg = el.querySelector('svg')!;
    const icon = svg.getBoundingClientRect(), button = el.getBoundingClientRect();
    const text = document.createRange(); text.selectNodeContents(el.lastChild!);
    const label = text.getBoundingClientRect();
    return {
      width: icon.width, height: icon.height,
      inside: icon.left >= button.left && icon.right <= button.right && icon.top >= button.top && icon.bottom <= button.bottom,
      labelInside: label.left >= icon.right && label.right <= button.right && label.bottom <= button.bottom,
      stroke: getComputedStyle(svg).stroke, color: getComputedStyle(el).color,
      inViewport: button.left >= 0 && button.right <= innerWidth,
    };
  });
  expect(layout.width).toBeGreaterThanOrEqual(20);
  expect(layout.height).toBeGreaterThanOrEqual(16);
  expect(layout.inside).toBe(true);
  expect(layout.labelInside).toBe(true);
  expect(layout.inViewport).toBe(true);
  expect(layout.stroke).toBe(layout.color);
}

for (const width of [1280, 390, 320]) for (const locale of ['de-DE', 'en-US']) test.describe(`${width}px ${locale}`, () => {
  test.use({ viewport: { width, height: 800 }, locale });

  test('keyboard options stay readable, selectable and keyboard accessible @desktop', async ({ page, browserName }, info) => {
    await page.goto('/dist/index.html');
    await page.evaluate(preset => {
      localStorage.clear();
      for (const [key, value] of Object.entries(preset)) localStorage.setItem(key, value);
    }, PRESETS.player);
    await page.reload();
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    const picker = page.locator('#c-devs');
    for (const [label, other] of [['WASD', '← ↑ →'], ['← ↑ →', 'WASD']]) {
      const button = picker.getByRole('button', { name: label, exact: true });
      const rival = picker.getByRole('button', { name: other, exact: true });
      await rival.click(); // exactly one device is active: the other keyboard option is the current one
      await expect(rival).toHaveAttribute('aria-pressed', 'true');
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(button).not.toHaveClass(/\bon\b/);
      await keyboardIsReadable(button);
      const unselectedBackground = await button.evaluate(el => getComputedStyle(el).backgroundColor);
      await button.focus(); await expect(button).toBeFocused();
      await page.keyboard.press('Space');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(button).toHaveClass(/\bon\b/);
      await expect(rival).toHaveAttribute('aria-pressed', 'false');
      await keyboardIsReadable(button);
      expect(await button.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(unselectedBackground);
    }
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await picker.getByRole('button', { name: 'WASD', exact: true }).focus();
    await page.keyboard.press(tab);
    await expect(picker.getByRole('button', { name: '← ↑ →', exact: true })).toBeFocused();
    // Without a connected pad the Gamepad chip keeps its plain label, looks disabled, does not select, and a click explains why.
    const pad = picker.getByRole('button', { name: /Gamepad/ });
    await expect(pad).toHaveText('Gamepad');
    await expect(pad).toHaveAttribute('aria-disabled', 'true');
    await expect(pad).toHaveClass(/\boff\b/);
    await expect(pad).toHaveAttribute('aria-pressed', 'false');
    const tip = picker.getByRole('tooltip');
    await expect(tip).toBeHidden();
    await expect(pad).toHaveAttribute('aria-description', /Verbinde ein Gamepad|Connect a gamepad/);
    await pad.click({ force: true }); // Playwright's actionability check treats aria-disabled as disabled
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(/Verbinde ein Gamepad|Connect a gamepad/);
    await expect(pad).toHaveAttribute('aria-pressed', 'false');
    // The tooltip sits at the chip (above or below it, horizontally overlapping) and inside the viewport.
    const geo = await pad.evaluate(el => {
      const c = el.getBoundingClientRect(), p = document.querySelector('#c-devs [role=tooltip]')!.getBoundingClientRect();
      return { near: p.bottom <= c.top + 4 ? c.top - p.bottom : p.top - c.bottom, overlapX: p.left < c.right && p.right > c.left,
        inside: p.left >= 0 && p.right <= innerWidth && p.top >= 0 && p.bottom <= innerHeight };
    });
    expect(geo.near).toBeLessThan(24); expect(geo.overlapX).toBe(true); expect(geo.inside).toBe(true);
    // Opening another tip (the Purist "?") closes this one.
    // The Purist "?" lives on the General tab, so reaching it also hides the Input panel.
    await page.click('#settings-tab-general');
    await page.locator('.helpbtn[data-i18n-aria-label="screens.settings.puristQuestion"]').click();
    await expect(tip).toBeHidden();
    await page.click('#settings-tab-input');
    await pad.click({ force: true });
    await expect(tip).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await pad.focus(); await page.keyboard.press('Enter');
    await expect(tip).toBeVisible();
    await pad.click({ force: true });
    await expect(tip).toBeHidden();
    await info.attach('keyboard-options', { body: await picker.screenshot(), contentType: 'image/png' });
  });
});

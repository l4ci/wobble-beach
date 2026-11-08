import { expect, test, type Locator } from '@playwright/test';
import { PRESETS } from './presets';

async function keyboardIsReadable(button: Locator): Promise<void> {
  const icon = button.locator('svg');
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(icon).toHaveAttribute('focusable', 'false');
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
    const picker = page.locator('#c-devs');
    for (const [label, other] of [['⌨ WASD', '⌨ ← ↑ →'], ['⌨ ← ↑ →', '⌨ WASD']]) {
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
    await picker.getByRole('button', { name: '⌨ WASD', exact: true }).focus();
    await page.keyboard.press(tab);
    await expect(picker.getByRole('button', { name: '⌨ ← ↑ →', exact: true })).toBeFocused();
    // Without a connected pad the Gamepad option is listed, disabled and says why; it is not a tab stop.
    const pad = picker.getByRole('button', { name: /Gamepad/ });
    await expect(pad).toBeDisabled();
    await expect(pad).toContainText(/nicht verbunden|not connected/);
    await info.attach('keyboard-options', { body: await picker.screenshot(), contentType: 'image/png' });
  });
});

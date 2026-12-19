import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

test.describe.configure({ mode: 'parallel' });

const screens = [
  ['solo', 'setup-custom-rules', 'custom-rules', 'cu-'],
  ['tournament', 'tournament-rules-popup', 'open', 'tcu-'],
  ['online', 'online-lobby', 'custom-rules', 'olcu-'],
] as const;

test('solo help coverage has seventeen explanations', async ({ page }) => {
  await openVerifiedFrame(page, 'setup-custom-rules', 'custom-rules');
  const facts = await page.locator('#m-game').evaluate(el => ({ tips: el.querySelectorAll('.cu .helpbtn').length, tabs: el.querySelectorAll('[role=tab]').length }));
  console.log('BASE/BRANCH RULE COVERAGE', facts);
  expect(facts.tips).toBe(17);
});

for (const [screen, id, state, prefix] of screens) {
  test(`${screen} has three rule tabs, seventeen help tips and preserves picks`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const root = page.locator(`#rules-${prefix}`);
    await expect(root.getByRole('tab')).toHaveCount(3);
    await expect(root.getByRole('tab', { name: /^Basic/ })).toHaveAttribute('aria-selected', 'true');
    await expect(root.locator('.helpbtn')).toHaveCount(17);
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(5);
    const points = page.locator(`#${prefix}points [role=combobox]`);
    await points.press('Enter'); await points.press('End'); await points.press('Enter');
    await expect(points).toContainText('25');
    const basic = root.getByRole('tab', { name: /^Basic/ });
    await expect(basic).toHaveAttribute('data-changed', 'true');
    await basic.press('ArrowRight');
    await expect(root.getByRole('tab', { name: /^Environment/ })).toBeFocused();
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(8);
    await root.getByRole('tab', { name: /^Special/ }).click();
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(4);
    const help = page.locator(`#r-${prefix}catchup .helpbtn`);
    const toggle = page.locator(`#${prefix}catchup .chip.on`);
    const before = await toggle.textContent();
    await help.hover(); await expect(root.getByRole('tooltip', { includeHidden: false })).toBeVisible();
    await page.mouse.move(0, 0);
    await help.press('Enter');
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(root.getByRole('tooltip', { includeHidden: false })).toContainText('leading');
    await help.press('Escape');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveText(before!);
    await basic.click(); await expect(points).toContainText('25');
  });
}

for (const [screen, id, state, prefix] of screens) for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']) {
  test(`${screen} rule tabs and tips fit 320px with 130% text in ${locale}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, id, state, 'noon', { locale });
    await page.evaluate(prefix => {
      const sizes = [...document.querySelectorAll<HTMLElement>(`#rules-${prefix} *`)].map(el => [el, parseFloat(getComputedStyle(el).fontSize)] as const);
      for (const [el, size] of sizes) el.style.fontSize = `${size * 1.3}px`;
    }, prefix);
    const root = page.locator(`#rules-${prefix}`);
    if (locale === 'de') {
      await root.locator('.tabrow').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${screen}-tabs-320-text130.png`) });
    }
    for (const tab of await root.getByRole('tab').all()) {
      await tab.click();
      expect(await tab.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      for (const help of await root.locator('[role=tabpanel]:visible .helpbtn').all()) {
        await help.click();
        const tip = root.locator('[role=tooltip]:visible');
        await expect(tip).toBeVisible();
        expect(await tip.textContent()).not.toContain('menu.setup.');
        const box = (await tip.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        await help.press('Escape');
      }
    }
    expect(await page.locator('html').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    if (locale === 'de') await page.screenshot({ path: info.outputPath(`${screen}-320-text130.png`) });
  });
}

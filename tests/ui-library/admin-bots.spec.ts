import { expect, test } from '@playwright/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

const STATES = ['data', 'sparse', 'none', 'unavailable', 'period-30', 'level-filter'] as const;

for (const locale of ['de', 'en']) {
  test(`2159 bot statistics: each production catalog state verifies in ${locale}`, async ({ page }) => {
    for (const state of STATES) {
      await openVerifiedFrame(page, 'admin-bots', state, 'noon', { locale });
      await expect(page.locator('#admin-bots')).not.toContainText(/admin\./);
      if (state === 'sparse') {
        const cell = page.locator('[data-bots-cell="wall-1"]');
        await expect(cell).toContainText('3');
        await expect(cell).not.toContainText('%');
        await expect(page.locator('#admin-bots-values tbody')).toContainText('3');
        await expect(page.locator('#admin-bots-values tbody')).not.toContainText('%');
      }
    }
  });

  test(`2159 bot statistics: level narrows chart only and survives period and refresh in ${locale}`, async ({ page }) => {
    const frame = await openCase(page, 'admin-bots', { query: `verify=off&locale=${locale}` });
    const tableCell = frame.locator('[data-bots-cell="classic-0"]');
    await expect(tableCell).toContainText('50');
    const chart = frame.locator('#admin-bots-chart');
    const valueTable = frame.locator('#admin-bots-values table');
    const values = () => valueTable.locator('tbody').innerText();
    const allValues = await values();
    await expect(chart.locator('.sr-only table tbody')).toContainText('75');
    await expect(chart.locator('.sr-only table tbody')).toContainText('25');
    for (const level of [0, 1, 2]) {
      const button = frame.locator(`#admin-bots-level-${level}`);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(button).toBeFocused();
      await expect(tableCell).toContainText('50');
      expect(await values()).not.toBe(allValues);
      const finalDay = valueTable.locator('tbody tr').last();
      if (level === 0) {
        await expect(finalDay.locator('td').first()).toContainText('25 %');
        await expect(finalDay.locator('td').nth(2)).not.toContainText('%');
      } else if (level === 1) {
        await expect(valueTable.locator('tbody')).not.toContainText('%');
        await expect(chart.locator('path.chart-line')).toHaveCount(0);
      } else {
        await expect(finalDay.locator('td').first()).not.toContainText('%');
        await expect(finalDay.locator('td').nth(2)).toContainText('40 %');
      }
    }
    await expect(chart.locator('path.chart-line')).not.toHaveCount(0);
    await frame.locator('#admin-period-30').click();
    await expect(frame.locator('#admin-period-30')).toHaveAttribute('aria-pressed', 'true');
    await expect(frame.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(tableCell).toContainText('67');
    expect(await valueTable.locator('tbody tr').count()).toBe(5);
    const beforeRefresh = await tableCell.elementHandle();
    await frame.locator('#admin-refresh').click();
    await expect(page.locator('#events li', { hasText: 'admin.refresh' }).first()).toBeVisible();
    await expect.poll(() => beforeRefresh!.evaluate(cell => cell.isConnected)).toBe(false);
    await expect(frame.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(frame.locator('#admin-period-30')).toHaveAttribute('aria-pressed', 'true');
    await frame.locator('#admin-period-7').click();
    await expect(frame.locator('#admin-bots-level-2')).toHaveAttribute('aria-pressed', 'true');
    expect(await valueTable.locator('tbody tr').count()).toBe(7);
    await frame.locator('#admin-bots-level-all').click();
    expect(await values()).toBe(allValues);
  });

  test(`2159 bot statistics: table, filters and chart fit a 320px screen in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openVerifiedFrame(page, 'admin-bots', 'data', 'noon', { locale });
    const overflow = await page.locator('#admin-bots').evaluate(root => {
      const issues: string[] = [];
      if (document.body.scrollWidth > innerWidth + 1) issues.push('page scrolls horizontally');
      if (root.scrollWidth > root.clientWidth + 1) issues.push('bot section scrolls horizontally');
      const bounds = root.getBoundingClientRect();
      for (const node of root.querySelectorAll('button, svg text, .chart-legend li, [data-bots-cell]')) {
        const box = node.getBoundingClientRect();
        if (box.width && (box.left < bounds.left - 1 || box.right > bounds.right + 1)) issues.push(node.textContent ?? '');
        if (node instanceof HTMLElement && !node.closest('.sr-only') && node.scrollWidth > node.clientWidth + 1) issues.push(`text overflows: ${node.textContent}`);
      }
      return issues;
    });
    expect(overflow).toEqual([]);
    await expect(page.locator('#admin-bots-values table')).toBeAttached();
  });
}

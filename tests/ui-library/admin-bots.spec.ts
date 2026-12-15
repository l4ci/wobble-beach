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
        // #2406: a rate from fewer than 10 matches is shown and marked, in text as well as colour.
        const small = locale === 'de' ? 'kleine Stichprobe' : 'small sample';
        const cell = page.locator('[data-bots-cell="wall-1"]');
        await expect(cell).toContainText(`33 %, ${small}`);
        await expect(cell).toHaveClass(/admin-bots-small/);
        await expect(page.locator('#admin-bots-chart .sr-only tbody')).toContainText(`33 %, ${small}`);
        await expect(page.locator('#admin-bots-chart circle.chart-mark')).toHaveCount(1);
        await expect(page.locator('#admin-bots')).not.toContainText(/zu wenige|too few|(^|[^0-9])0 %/);
      }
    }
  });

  test(`2159 bot statistics: level narrows chart only and survives period and refresh in ${locale}`, async ({ page }) => {
    const frame = await openCase(page, 'admin-bots', { query: `verify=off&locale=${locale}` });
    const tableCell = frame.locator('[data-bots-cell="classic-0"]');
    await expect(tableCell).toContainText('50');
    const chart = frame.locator('#admin-bots-chart');
    const valueTable = frame.locator('#admin-bots-chart .sr-only table');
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
        await expect(valueTable.locator('tbody')).toContainText('33 %');
        await expect(chart.locator('circle.chart-mark')).toHaveCount(1);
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
    // #2406 AC-8: the small-sample cell keeps 4.5:1 against its own tint; the unmarked cell has none.
    const contrast = await page.locator('#admin-bots').evaluate(root => {
      const rgb = (css: string) => css.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      const lum = (css: string) => { const [r, g, b] = rgb(css).map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (cell: Element) => { const s = getComputedStyle(cell), a = lum(s.color), b = lum(s.backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
      const small = root.querySelector('td.admin-bots-small')!, plain = root.querySelector('[data-bots-cell="classic-0"]')!;
      return { ratio: ratio(small), smallBg: getComputedStyle(small).backgroundColor, plainBg: getComputedStyle(plain).backgroundColor };
    });
    console.log(`AC-8 small-sample cell contrast (${locale}):`, contrast.ratio.toFixed(2));
    expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
    expect(contrast.smallBg).not.toBe(contrast.plainBg);
    const chart = page.locator('#admin-bots-chart');
    await expect(chart.locator('.sr-only table')).toBeAttached();
    await chart.scrollIntoViewIfNeeded();
    const svg = chart.locator(':scope > svg');
    const box = (await svg.boundingBox())!;
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
    const tip = chart.locator('.chart-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(/20 [Mm]atches · 25 %/);
    const bounds = await chart.evaluate(host => {
      const chart = host.getBoundingClientRect(), tip = host.querySelector('.chart-tip')!.getBoundingClientRect();
      return { chart: { left: chart.left, right: chart.right, top: chart.top, bottom: chart.bottom }, tip: { left: tip.left, right: tip.right, top: tip.top, bottom: tip.bottom } };
    });
    expect(bounds.tip.left).toBeGreaterThanOrEqual(bounds.chart.left - 1);
    expect(bounds.tip.right).toBeLessThanOrEqual(bounds.chart.right + 1);
    expect(bounds.tip.top).toBeGreaterThanOrEqual(bounds.chart.top - 1);
    expect(bounds.tip.bottom).toBeLessThanOrEqual(bounds.chart.bottom + 1);
  });
}

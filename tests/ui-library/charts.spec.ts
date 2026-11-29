import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { LINE_STATES, PIE_STATES } from '../../tools/ui-library/cases/charts.decl';

// Line and pie charts (#1633): every catalog state verifies, and no label leaves its chart in any of the eight languages.
const LANGS = ['de', 'en', 'da', 'es', 'fr', 'it', 'pl', 'tr'] as const;

for (const [id, states] of [['line-chart', LINE_STATES], ['pie-chart', PIE_STATES]] as const) {
  test(`${id}: every catalog state verifies`, async ({ page }) => {
    for (const state of states) await openVerifiedFrame(page, id, state);
  });
}

/** Every text and legend item of the state's cell, outside the cell box or wider than the cell. */
const escapes = (page: Page, state: string) => page.locator(`[data-state="${state}"]`).evaluate(cell => {
  const box = cell.getBoundingClientRect(), out: string[] = [];
  for (const el of cell.querySelectorAll<Element>('svg text, .chart-legend li, .chart-state')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1)) out.push(`${el.textContent} ${Math.round(r.left)}..${Math.round(r.right)} of ${Math.round(box.left)}..${Math.round(box.right)}`);
  }
  if (cell.scrollWidth > cell.clientWidth + 1) out.push(`cell scrolls: ${cell.scrollWidth} > ${cell.clientWidth}`);
  return out;
});

for (const locale of LANGS) {
  test(`charts keep every label inside the chart at phone width and with long labels in ${locale}`, async ({ page }) => {
    for (const [id, state] of [['line-chart', 'phone'], ['line-chart', 'long-labels'], ['line-chart', 'toggles'], ['pie-chart', 'phone'], ['pie-chart', 'long-labels']] as const) {
      await openVerifiedFrame(page, id, state, 'noon', { locale });
      expect(await escapes(page, state), `${id} ${state}`).toEqual([]);
    }
  });
}

test('a pointer on a day shows its date and values inside the chart', async ({ page }) => {
  await openVerifiedFrame(page, 'line-chart', 'readout');
  const facts = await page.locator('[data-state="readout"] .chart').evaluate(host => {
    const tip = host.querySelector<HTMLElement>('.chart-tip')!, h = host.getBoundingClientRect(), r = tip.getBoundingClientRect();
    return { hidden: tip.hidden, inside: r.left >= h.left - 1 && r.right <= h.right + 1, lines: tip.children.length, guide: host.querySelector('.chart-guide')!.getAttribute('visibility') };
  });
  expect(facts).toEqual({ hidden: false, inside: true, lines: 3, guide: 'visible' });
  // At the right edge the readout turns to the left of the day instead of leaving the chart.
  const svg = page.locator('[data-state="readout"] .chart > svg');
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  const edge = await page.locator('[data-state="readout"] .chart').evaluate(host => {
    const h = host.getBoundingClientRect(), r = host.querySelector('.chart-tip')!.getBoundingClientRect();
    return r.right <= h.right + 1 && r.left >= h.left - 1;
  });
  expect(edge).toBe(true);
});

test('admin charts stack in one column at phone width and keep their labels inside the cards', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openVerifiedFrame(page, 'admin-tracking', 'charts');
  const facts = await page.locator('.admin-charts').evaluate(grid => {
    const cards = [...grid.querySelectorAll<HTMLElement>(':scope > .admin-chart')], out: string[] = [];
    for (const card of cards) {
      const box = card.getBoundingClientRect();
      for (const el of card.querySelectorAll('svg text, .chart-legend li')) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(el.textContent ?? '');
      }
    }
    return { cards: cards.length, lefts: new Set(cards.map(c => Math.round(c.getBoundingClientRect().left))).size, out };
  });
  expect(facts).toEqual({ cards: 5, lefts: 1, out: [] });
});

// Focus stays on the control the user pressed after the screen redraws (#1660): a legend mode and the rooms switch.
test('a legend mode toggle and the rooms switch keep the focus after the redraw', async ({ page }) => {
  await openVerifiedFrame(page, 'admin-tracking', 'mode-line');
  const legend = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return { toggle: el?.dataset.chartToggle, pressed: el?.getAttribute('aria-pressed'), chart: el?.closest('.chart')?.id };
  });
  expect(legend).toEqual({ toggle: 'solo', pressed: 'true', chart: 'admin-chart-matches' });
  await openVerifiedFrame(page, 'admin-system', 'rooms-table');
  const rooms = await page.evaluate(() => ({ id: document.activeElement?.id, pressed: document.activeElement?.getAttribute('aria-pressed') ?? null, table: !!document.querySelector('#admin-figures table caption') }));
  expect(rooms).toEqual({ id: 'admin-rooms-switch', pressed: null, table: true });
});

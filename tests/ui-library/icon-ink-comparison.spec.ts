import { expect, test } from '@playwright/test';

const surfaces = ['selected-chip', 'control-hint', 'night-panel'];
const treatments = ['a', 'b', 'c'];
const ids = ['device:mouse', 'device:keyboard', 'rule:rocket', 'achievement:deadball'];

test('ink comparison verifies all four approved drawings across nine fixture-only treatments', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1400 });
  await page.goto('/tools/ui-library/index.html?case=icon-ink-comparison&view=whole&verify=on');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  await expect(frame.locator('[data-ink-state]')).toHaveCount(9);
  await expect(frame.locator('[data-icon] svg')).toHaveCount(36);
  const bounds = await frame.locator('#library-specimen').evaluate(root => ({ bottom: root.getBoundingClientRect().bottom, viewport: innerHeight,
    clipped: [...root.querySelectorAll('[data-icon]')].some(node => { const drawing = node.getBoundingClientRect(), cell = node.closest('[data-ink-state]')!.getBoundingClientRect(); return drawing.left < cell.left || drawing.right > cell.right || drawing.top < cell.top || drawing.bottom > cell.bottom; }) }));
  expect(bounds.viewport).toBeGreaterThanOrEqual(bounds.bottom);
  expect(bounds.clipped).toBe(false);
  for (const surface of surfaces) for (const treatment of treatments) {
    const cell = frame.locator(`[data-ink-state="${surface}-${treatment}"]`);
    for (const id of ids) {
      const drawing = cell.locator(`[data-icon="${id}"]`);
      await expect(drawing.locator('svg')).toBeVisible();
      await expect(drawing.locator('svg')).toHaveAttribute('aria-hidden', 'true');
      const white = drawing.locator('[fill="#fff"]').first();
      await expect(white).toHaveCSS('fill', treatment === 'b' ? 'rgba(0, 0, 0, 0)' : 'rgb(255, 255, 255)');
      if (treatment === 'c') {
        await expect(drawing).toHaveCSS('color', 'rgb(29, 35, 64)');
        await expect(drawing).toHaveCSS('border-radius', '4px');
        expect(await drawing.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
        const covered = await drawing.evaluate(node => {
          const backing = node.getBoundingClientRect(), glyph = node.querySelector('svg')!.getBoundingClientRect();
          // Fixture C adds a 4px light spread: keyboard deliberately paints beyond its production text slot.
          return { shadow: getComputedStyle(node).boxShadow, inside: glyph.left >= backing.left - 4 && glyph.right <= backing.right + 4 && glyph.top >= backing.top - 4 && glyph.bottom <= backing.bottom + 4 };
        });
        expect(covered.shadow).toContain('0px 0px 0px 4px');
        expect(covered.inside).toBe(true);
      } else {
        await expect(drawing).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        const parentInk = await drawing.evaluate(node => getComputedStyle(node.parentElement!).color);
        await expect(drawing).toHaveCSS('color', parentInk);
      }
    }
    if (surface === 'selected-chip') await expect(cell.locator('.chip.on')).toHaveCount(4);
    if (surface === 'control-hint') await expect(cell.locator('.key')).toHaveCount(4);
  }
  // Each treatment preserves artwork attributes; only catalog CSS changes paint and backing spacing.
  for (const surface of surfaces) for (const id of ids) {
    const markup = await frame.locator(`[data-surface="${surface}"] [data-icon="${id}"] svg`).evaluateAll(nodes => nodes.map(node => node.outerHTML));
    expect(new Set(markup).size).toBe(1);
  }
  await expect(page.locator('#expectations [data-status="pass"]')).toHaveCount(9);
  await expect(page.locator('#expectations [data-status="fail"], #expectations [data-status="no-expectation"]')).toHaveCount(0);
  const frameBox = await page.locator('iframe[title="Production UI preview"]').boundingBox();
  expect(frameBox!.y + frameBox!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  const review = test.info().outputPath('icon-ink-comparison.png');
  await frame.locator('#library-specimen').screenshot({ path: review });
  await test.info().attach('icon-ink-comparison', { path: review, contentType: 'image/png' });
});

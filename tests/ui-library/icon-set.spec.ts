import { readFile, writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { ICON_GLYPH_GROUPS, ICON_SHEET_STATES } from '../../tools/ui-library/obligations';
import { ACH } from '../../src/data/achievements';
import { COUNTRY_CODES } from '../../src/data/countries';

const LEDGER = new URL('./catalog-classification.txt', import.meta.url);

test('icon-set contact sheet covers the inventory at all sizes and surfaces', async ({ page }) => {
  // Keep the complete iframe painted: WebKit throttles stability frames for offscreen SVG sheets.
  await page.setViewportSize({ width: 1600, height: 9000 });
  await page.goto('/tools/ui-library/index.html?case=icon-set&verify=on');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  // Each case holds one line `<id> <class>` in the ledger, so two PRs that add cases edit different lines (and `merge=union` keeps both).
  // A case added, removed or reclassified without a matching ledger edit fails here, naming the case.
  const derived = await page.evaluate(async path => {
    const { cases } = await import(path) as { cases: { id: string; presentation?: string; atomLayout?: string }[] };
    return cases.map(item => `${item.id} ${item.presentation !== 'atom' ? 'composition' : item.atomLayout === 'single-sheet' ? 'single-sheet-atom' : 'per-state-atom'}`);
  }, '/tools/ui-library/manifest.ts');
  const derivedPath = test.info().outputPath('catalog-classification.txt');
  await writeFile(derivedPath, `${(await readFile(LEDGER, 'utf8')).split('\n').filter(line => line.startsWith('#')).join('\n')}\n${[...derived].sort().join('\n')}\n`);
  await test.info().attach('catalog-classification', { path: derivedPath, contentType: 'text/plain' });
  const ledger = (await readFile(LEDGER, 'utf8')).split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const ids = ledger.map(line => line.split(' ')[0]);
  const drift = {
    unlisted: derived.filter(line => !ledger.includes(line)),
    absent: ledger.filter(line => !derived.includes(line)),
    duplicates: ids.filter((id, index) => ids.indexOf(id) !== index),
  };
  expect(drift, 'catalog cases and tests/ui-library/catalog-classification.txt disagree: add `unlisted` lines, remove `absent` lines, keep one line per id (the attached catalog-classification.txt is the derived ledger)').toEqual({ unlisted: [], absent: [], duplicates: [] });
  await expect(page.locator('#expectations li')).toHaveCount(ICON_SHEET_STATES.length);
  await expect(page.locator('#expectations li:not([data-status="pass"])')).toHaveCount(0);
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  const bounds = await frame.locator('#library-specimen').evaluate(root => ({ bottom: root.getBoundingClientRect().bottom, viewport: innerHeight }));
  expect(bounds.viewport, 'the complete approval sheet must fit inside its preview frame').toBeGreaterThanOrEqual(bounds.bottom);
  for (const [group, count] of [...Object.entries(ICON_GLYPH_GROUPS).map(([group, ids]) => [group, ids.length] as const), ['achievement', ACH.length] as const]) {
    await expect(frame.locator(`[data-glyph^="${group}:"]`)).toHaveCount(count);
  }
  const drawingCount = Object.entries(ICON_GLYPH_GROUPS).filter(([group]) => group !== 'flag').reduce((sum, [, ids]) => sum + ids.length, ACH.length);
  for (const surface of ['sand', 'day', 'night']) {
    for (const size of [16, 24, 32]) {
      const drawings = frame.locator(`[data-surface="${surface}"] [data-size="${size}"] svg`);
      await expect(drawings).toHaveCount(drawingCount);
      const geometry = await drawings.evaluateAll(els => els.map(el => ({
        width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height,
        box: el.getAttribute('viewBox'), hidden: el.getAttribute('aria-hidden'),
        stroke: el.getAttribute('stroke-width'), effectiveStroke: getComputedStyle(el).strokeWidth, achievement: el.closest('[data-glyph]')!.getAttribute('data-glyph')!.startsWith('achievement:'),
      })));
      for (const item of geometry) {
        expect(item).toMatchObject({ width: size, height: size, box: '0 0 32 32', hidden: 'true' });
        expect(item.effectiveStroke).toBe('2.2px');
        if (!item.achievement) expect(item.stroke).toBe('2.2');
      }
    }
    for (const size of [16, 24, 32]) {
      const images = frame.locator(`[data-glyph^="flag:"] [data-surface="${surface}"] img[width="${size}"]`);
      await expect(images).toHaveCount(COUNTRY_CODES.length);
      await expect.poll(() => images.evaluateAll(els => els.every(el => {
        const image = el as HTMLImageElement;
        return image.complete && image.naturalWidth > 0 && !!image.alt && image.width === Number(image.getAttribute('width')) && image.height === image.width * 3 / 4;
      }))).toBe(true);
    }
  }
  const nightSamples = frame.locator('[data-icon-state="night-panel"] .glyph-sample');
  await expect(nightSamples).toHaveCount(drawingCount);
  const night = await nightSamples.evaluateAll(samples => samples.map(sample => ({
    backing: getComputedStyle(sample).backgroundColor,
    ink: getComputedStyle(sample).color,
    panel: getComputedStyle(sample.parentElement!).backgroundColor,
  })));
  for (const sample of night) {
    expect(sample.backing, 'night samples must expose the dark panel directly').toBe('rgba(0, 0, 0, 0)');
    expect(sample.ink).toBe('rgb(29, 35, 64)');
    expect(sample.panel).toBe('rgb(32, 50, 79)');
  }
  const luminance = (rgb: string): number => rgb.match(/\d+/g)!.slice(0, 3).map(channel => Number(channel) / 255).map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4).reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index]!, 0);
  const contrast = (luminance(night[0]!.panel) + .05) / (luminance(night[0]!.ink) + .05);
  expect(contrast).toBeCloseTo(1.193073165, 6);
  const legibilityPath = test.info().outputPath('night-panel-legibility.json');
  await writeFile(legibilityPath, JSON.stringify({ samples: night.length, ...night[0], inkContrast: contrast, limitation: 'Dark ink remains on the unbacked dark panel; this sheet exposes the legibility gap without changing approved drawings.' }, null, 2));
  await test.info().attach('night-panel-legibility', { path: legibilityPath, contentType: 'application/json' });
  for (const state of ['night-text', 'night-chip']) {
    const samples = frame.locator(`[data-icon-state="${state}"] .glyph-sample`);
    await expect(samples).toHaveCount(drawingCount);
    const paints = await samples.evaluateAll(elements => elements.map(element => ({
      color: getComputedStyle(element.querySelector('svg')!).color,
      stroke: getComputedStyle(element.querySelector('svg')!).stroke,
      backing: getComputedStyle(element).backgroundColor,
    })));
    for (const paint of paints) {
      expect(paint.color).toBe(state === 'night-text' ? 'rgb(255, 247, 224)' : 'rgb(29, 35, 64)');
      expect(paint.stroke).toBe(paint.color);
      expect(paint.backing === 'rgba(0, 0, 0, 0)').toBe(state === 'night-text');
    }
    if (state === 'night-text') {
      const inheritedContrast = (luminance(paints[0]!.color) + .05) / (luminance(night[0]!.panel) + .05);
      expect(inheritedContrast).toBeGreaterThan(11);
    }
  }
  await expect(frame.locator('[data-flag-licence]')).toContainText('Copyright (c) 2013 Panayiotis Lipiridis');
  // The atoms live alone; no cloned screen or live production controls sit behind the sheet.
  await expect(frame.locator('#library-specimen button, #library-specimen select')).toHaveCount(0);
  for (const group of ['device', 'rule', 'cosmetic', 'mark', 'reaction', 'achievement', 'flag', 'night-panel', 'night-text', 'night-chip']) {
    await frame.locator(`[data-icon-group="${group}"]`).screenshot({ path: test.info().outputPath(`icon-${group}.png`) });
  }
  await frame.locator('#library-specimen').screenshot({ path: test.info().outputPath('icon-contact-sheet.png') });
});

for (const viewport of ['320x568', '844x390']) {
  for (const [id, state] of [['setup-custom-rules', 'custom-rules'], ['settings-default', 'tab-input'], ['onboarding', 'default'], ['online-lobby', 'custom-rules'], ['pause-overview', 'custom-rules']]) {
    test(`device and rule screen preview ${id} ${viewport}`, async ({ page }) => {
      const [width, height] = viewport.split('x').map(Number);
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, id, state);
      await expect(page.locator('.inline-icon svg[aria-hidden="true"]:visible').first()).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`${id}-${state}-${viewport}.png`) });
    });
  }
}

/** Flag-bearing screens at the small viewports: the drawn flag decodes, shows and does not widen the page (#1107). */
for (const viewport of ['320x568', '844x390']) {
  for (const [id, state] of [['profile-settings', 'settings'], ['setup-bot', 'profile-slot'], ['online-status-views', 'found-host']]) {
    test(`flag-bearing screen ${id} ${viewport}`, async ({ page }) => {
      const [width, height] = viewport.split('x').map(Number);
      await page.setViewportSize({ width, height });
      await openVerifiedFrame(page, id, state);
      const flag = page.locator('.flag-icon img:visible').first();
      await expect(flag).toBeVisible();
      await expect.poll(() => flag.evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}

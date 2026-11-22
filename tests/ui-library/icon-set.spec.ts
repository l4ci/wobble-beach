import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { ICON_GLYPH_GROUPS, ICON_SHEET_STATES } from '../../tools/ui-library/obligations';
import { ACH } from '../../src/data/achievements';
import { COUNTRY_FLAGS } from '../../src/data/countries';

test('icon-set contact sheet covers the inventory at all sizes and surfaces', async ({ page }) => {
  // Keep the complete iframe painted: WebKit throttles stability frames for offscreen SVG sheets.
  await page.setViewportSize({ width: 1600, height: 9000 });
  await page.goto('/tools/ui-library/index.html?case=icon-set&verify=on');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const classification = await page.evaluate(async path => {
    const { cases } = await import(path) as { cases: { presentation?: string; atomLayout?: string }[] };
    const atoms = cases.filter(item => item.presentation === 'atom');
    const singleSheet = atoms.filter(item => item.atomLayout === 'single-sheet').length;
    return { total: cases.length, atoms: atoms.length, stateFrames: atoms.length - singleSheet, singleSheet, compositions: cases.length - atoms.length };
  }, '/tools/ui-library/manifest.ts');
  // 262/192: #1238 added the composition case `wardrobe-rarity-help` (the header opens the rarity legend; a card badge opened it before #1353).
  // 263/71/24: #1337 added the single-sheet atom case `canvas-patterns` (the 18 pattern skins).
  // 264/193: #1330 added the status case `online-status-ranked` (the Ranked search, with its Quick match offer after 30 s).
  // 269/198: #1342 added the composition cases `profile-board`, `profile-board-hidden`, `profile-board-loading`, `profile-board-error` and `profile-board-signed-out` (leaderboard rows in profile settings).
  // 271/200: #1241 added the composition cases `replays-one` and `replays-long` (on main 265/194, without the #1342 cases).
  // 265/194: #1241 added the composition cases `replays-one` and `replays-long`.
  // 269/198: #1282 added the composition cases `shop-sets`, `shop-sets-complete`, `shop-sets-too-expensive` and `shop-sets-out-of-season`.
  // 271/200: #1282 added the composition cases `wardrobe-sets` and `wardrobe-sets-none`.
  // 272/72/48: #1359 added the atom case `reaction-picker-touch` (closed, open, locked).
  // 278/206: merge of main into milestone/M02 after the ranked queue (#1330); counts taken from the real catalog.
  // 281/209: #1334 added the composition cases `leaderboard`, `leaderboard-hidden` and `profile-rank`.
  expect(classification).toEqual({ total: 281, atoms: 72, stateFrames: 48, singleSheet: 24, compositions: 209 });
  const classificationPath = test.info().outputPath('catalog-classification.json');
  await writeFile(classificationPath, JSON.stringify(classification, null, 2));
  await test.info().attach('catalog-classification', { path: classificationPath, contentType: 'application/json' });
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
      await expect(images).toHaveCount(COUNTRY_FLAGS.length);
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

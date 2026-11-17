import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { contrast, parseColor } from '../support/contrast';

// Stats grouped by subject (#1129): large values stay inside their tile at 390px, and the label and chip colours reach 4.5:1.
const BUILD = '/dist/index.html';

async function openStats(page: Page, stats: Record<string, unknown>, locale: string): Promise<void> {
  const seed = { ...PRESETS.player };
  const [profile] = JSON.parse(seed['bv.profiles']) as Record<string, unknown>[];
  seed['bv.profiles'] = JSON.stringify([{ ...profile, stats }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(([preset, lang]) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(preset as Record<string, string>)) localStorage.setItem(k, v);
    Object.defineProperty(navigator, 'language', { get: () => lang as string });
  }, [seed, locale] as const);
  await page.goto(BUILD + '#/profile/stats');
  await expect(page.locator('#pf-stats .stat').first()).toBeVisible();
}

const BIG = { games: 123456, wins: 123456, losses: 123456, bestStreak: 123456, points: 12345, pointsAgainst: 12034, touches: 123456, smashes: 123456, faults: 123456, longestRally: 123456,
  botWins: [1234, 1234, 1234], tournaments: 12345, tournamentWins: 12345, seconds: 999 * 3600, gold: 123456 };

for (const locale of ['de-DE', 'en-US']) {
  test(`large stat values stay inside their tile at 390px (${locale}) @desktop`, async ({ page }) => {
    await openStats(page, BIG, locale);
    // The text run itself (not the box) must end clear of the box edge: a value that only just fits would collide with the tile border.
    const tiles = await page.locator('#pf-stats .stat').evaluateAll(els => els.map(el => {
      const tile = el.getBoundingClientRect(), b = el.querySelector('b')!, box = b.getBoundingClientRect();
      const run = document.createRange(); run.selectNodeContents(b);
      return { id: (el as HTMLElement).dataset.stat, text: b.textContent, textWidth: run.getBoundingClientRect().width, boxWidth: box.width, inside: box.right <= tile.right - 2 };
    }));
    expect(tiles).toHaveLength(14);
    for (const t of tiles) {
      expect(t.inside, `${t.id} box leaves its tile`).toBe(true);
      expect(t.textWidth, `${t.id} "${t.text}" is ${t.textWidth}px in a ${t.boxWidth}px box`).toBeLessThanOrEqual(t.boxWidth - 4);
    }
  });
}

test('stat labels and icon chips reach 4.5:1 on their own backgrounds @desktop', async ({ page }) => {
  await openStats(page, BIG, 'de-DE');
  const pairs = await page.locator('#pf-stats .stat, #pf-stats .sg-ic').evaluateAll(els => els.map(el => {
    const cs = getComputedStyle(el), label = el.querySelector('.sl');
    return { name: (el as HTMLElement).dataset.stat ?? 'group chip', text: label ? getComputedStyle(label).color : cs.color, bg: cs.backgroundColor, chip: el.querySelector('.si') ? getComputedStyle(el.querySelector('.si')!) .backgroundColor : null, chipText: el.querySelector('.si') ? getComputedStyle(el.querySelector('.si')!).color : null };
  }));
  expect(pairs.length).toBe(18);
  for (const p of pairs) {
    expect(contrast(parseColor(p.text), parseColor(p.bg)), `${p.name} text on tile`).toBeGreaterThanOrEqual(4.5);
    if (p.chip && p.chipText) expect(contrast(parseColor(p.chipText), parseColor(p.chip)), `${p.name} icon on chip`).toBeGreaterThanOrEqual(4.5);
  }
  const heads = await page.locator('#pf-stats .sg-h').evaluateAll(els => els.map(el => ({ text: getComputedStyle(el).color, bg: getComputedStyle(el).backgroundColor })));
  for (const h of heads) expect(contrast(parseColor(h.text), parseColor(h.bg))).toBeGreaterThanOrEqual(4.5);
});

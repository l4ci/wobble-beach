import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { contrast, parseColor } from '../support/contrast';
import { editProfiles } from './seed-save';
import { LANGS } from '../../src/i18n/registry';

// The statistics on the beach (#2881): in every language and size all texts stay whole and apart, also with six digits.
const SIZES = [[1280, 800], [390, 844], [844, 390]] as const;

async function openStats(page: Page, stats: Record<string, unknown>, lang: string): Promise<void> {
  const seed = editProfiles(PRESETS.player, profile => ({ ...profile, stats }));
  await page.setViewportSize({ width: 390, height: 844 });
  await seedPage(page, { preset: seed, clear: true });
  await page.goto(`/dist/${lang}/index.html#/profile/stats`);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('#pf-stats .beach-figure canvas[data-ready]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const BIG = { games: 246912, wins: 123456, losses: 123456, bestStreak: 123456, points: 123456, pointsAgainst: 120345, touches: 9183000, smashes: 482100, longestRally: 123456,
  botWins: [123456, 123456, 123456], onlineWins: 123456, tournaments: 12345, tournamentWins: 12345, seconds: 9999 * 3600 + 59 * 60 };
const NORMAL = { games: 42, wins: 25, losses: 17, bestStreak: 6, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, longestRally: 17, botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400 };

/** Every text that leaves its box, and every pair of texts or text and wobble that touch. */
const faults = (page: Page) => page.evaluate(() => {
  const host = document.querySelector<HTMLElement>('#pf-stats')!, out: string[] = [];
  const run = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const boxes = [...host.querySelectorAll<HTMLElement>('.st-main > p, .st-chip, .stat, .st-head, .st-win, .st-none, .st-none-text, #st-play')];
  const name = (el: Element) => `${el.className || el.id} ${(el as HTMLElement).dataset?.stat ?? ''} "${el.textContent}"`;
  const wide = host.getBoundingClientRect();
  for (const box of boxes) {
    const outer = box.getBoundingClientRect();
    if (outer.left < wide.left - 1 || outer.right > wide.right + 1) out.push(`${name(box)} leaves the card`);
    const texts = [...box.querySelectorAll('b, span')].filter(el => !el.children.length && el.getClientRects().length);
    for (const text of texts.length ? texts : [box]) {
      const r = run(text);
      if (r.left < outer.left - .5 || r.right > outer.right + .5 || r.bottom > outer.bottom + 3 || r.top < outer.top - 6) out.push(`${name(text)} is cut by ${name(box)}: ${r.left}-${r.right} in ${outer.left}-${outer.right}`);
    }
    // Texts side by side or one above the other keep apart.
    texts.forEach((a, i) => texts.slice(i + 1).forEach(b => {
      const x = run(a), y = run(b), over = [Math.min(x.right, y.right) - Math.max(x.left, y.left), Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top)];
      if (over[0] > .5 && over[1] > 6) out.push(`${name(a)} overlaps ${name(b)}`);
    }));
  }
  // The wobble canvas is wider than the wobble: its middle 76% hold the body.
  const canvas = host.querySelector('.beach-figure')!.getBoundingClientRect(), inset = canvas.width * .12;
  for (const text of host.querySelectorAll('.st-main > *')) {
    const r = text.getBoundingClientRect();
    if (r.left < canvas.right - inset && r.right > canvas.left + inset && r.bottom > canvas.top + canvas.height * .1) out.push(`${name(text)} touches the wobble`);
  }
  if (host.scrollWidth > host.clientWidth) out.push('the statistics scroll sideways');
  return out;
});

for (const lang of LANGS) {
  test(`statistics keep every text whole and apart in all sizes (${lang}) @desktop`, async ({ page }) => {
    for (const [kind, stats] of [['high', BIG], ['normal', NORMAL], ['empty', {}]] as const) {
      await openStats(page, stats, lang);
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        expect.soft(await faults(page), `${kind} ${width}x${height}`).toEqual([]);
      }
    }
  });
}

test('statistics texts and icon chips reach 4.5:1 on their own backgrounds @desktop', async ({ page }) => {
  await openStats(page, BIG, 'de');
  const pairs = await page.locator('#pf-stats').evaluate(host => {
    const pair = (text: string, bg: string) => [...host.querySelectorAll(text)].map(el => ({ name: text, text: getComputedStyle(el).color, bg: getComputedStyle(el.closest(bg)!).backgroundColor }));
    return [...pair('.stat .sl', '.stat'), ...pair('.stat .si', '.si'), ...pair('.st-chip', '.st-chip'), ...pair('.st-win > span', '.st-win'), ...pair('.st-head', '.st-head')];
  });
  expect(pairs).toHaveLength(4 + 4 + 3 + 5 + 2);
  for (const p of pairs) expect(contrast(parseColor(p.text), parseColor(p.bg)), p.name).toBeGreaterThanOrEqual(4.5);
});

test('a player without a match goes from the statistics to the Play menu @desktop', async ({ page }) => {
  await openStats(page, {}, 'de');
  await expect(page.locator('#pf-stats [data-stat]')).toHaveCount(0);
  await page.click('#st-play');
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-stats')).toBeHidden();
});

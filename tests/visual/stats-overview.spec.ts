import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { contrast, parseColor } from '../support/contrast';
import { editProfiles } from './seed-save';
import { PLAYER_NAME_MAX } from '../../packages/shared/src/protocol/player-name';
import { LANGS } from '../../src/i18n/registry';

// My profile with the statistics (#2881, #3076): in every language and size all texts stay whole and apart, also with six digits and the longest name.
const SIZES = [[1280, 800], [390, 844], [320, 568], [844, 390]] as const;
const LONG_NAME = 'Maximiliane Wobbelmann-Strandhausen'.slice(0, PLAYER_NAME_MAX);

async function openStats(page: Page, stats: Record<string, unknown>, lang: string): Promise<void> {
  const seed = editProfiles(PRESETS.player, profile => ({ ...profile, name: LONG_NAME, stats }));
  await page.setViewportSize({ width: 390, height: 844 });
  await seedPage(page, { preset: seed, clear: true });
  await page.goto(`/dist/${lang}/index.html#/profile/stats`);
  await page.reload();   // the same page with another # does not load again, so it would keep the numbers of the last player
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('#me-body .beach-figure canvas[data-ready]')).toBeVisible();
  await expect(page.locator('#pf-stats [data-stat="wins"] b')).toHaveText(String(stats.wins ?? 0));
  await page.evaluate(() => document.fonts.ready);
}

const BIG = { games: 246912, wins: 123456, losses: 123456, bestStreak: 123456, points: 123456, pointsAgainst: 120345, touches: 9183000, smashes: 482100, longestRally: 123456,
  botWins: [123456, 123456, 123456], onlineWins: 123456, tournaments: 12345, tournamentWins: 12345, seconds: 9999 * 3600 + 59 * 60 };
const NORMAL = { games: 42, wins: 25, losses: 17, bestStreak: 6, points: 612, pointsAgainst: 540, touches: 1830, smashes: 96, longestRally: 17, botWins: [9, 6, 3], onlineWins: 5, tournaments: 3, tournamentWins: 1, seconds: 5400 };

/** Every text that leaves its box, every pair of texts that touch, and a wobble that touches a text or leaves its picture. */
const faults = (page: Page) => page.evaluate(() => {
  const card = document.querySelector<HTMLElement>('#m-me')!, out: string[] = [];
  const run = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const name = (el: Element) => `${el.className || el.id} ${(el as HTMLElement).dataset?.stat ?? ''} "${el.textContent}"`;
  const wide = card.querySelector('#pf-stats')!.getBoundingClientRect();
  const check = (box: Element, texts: Element[]) => {
    const outer = box.getBoundingClientRect();
    if (outer.left < wide.left - 1 || outer.right > wide.right + 1) out.push(`${name(box)} leaves the card`);
    for (const text of texts) {
      const r = run(text);
      if (r.left < outer.left - .5 || r.right > outer.right + .5 || r.bottom > outer.bottom + 3 || r.top < outer.top - 6) out.push(`${name(text)} is cut by ${name(box)}: ${r.left}-${r.right} in ${outer.left}-${outer.right}`);
    }
    // Texts side by side or one above the other keep apart.
    texts.forEach((a, i) => texts.slice(i + 1).forEach(b => {
      const x = run(a), y = run(b), over = [Math.min(x.right, y.right) - Math.max(x.left, y.left), Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top)];
      if (over[0] > .5 && over[1] > 6) out.push(`${name(a)} overlaps ${name(b)}`);
    }));
  };
  for (const tile of card.querySelectorAll('.st-tile')) check(tile, [...tile.children]);
  check(card.querySelector('.st-record')!, [...card.querySelectorAll('.st-record [data-stat]')]);
  for (const text of card.querySelectorAll('.sect-title, .me-tag, #st-play')) check(text, [text]);
  const hero = card.querySelector('.me-hero')!, picture = hero.getBoundingClientRect(), who = [...hero.querySelectorAll('.me-name, .me-tag, .me-xp')];
  check(hero, who);
  // The hat is part of the canvas: a canvas inside the picture cuts nothing. Its middle 76% hold the body.
  const canvas = hero.querySelector('.beach-figure')!.getBoundingClientRect(), inset = canvas.width * .12;
  if (canvas.top < picture.top || canvas.bottom > picture.bottom || canvas.left + inset < picture.left) out.push(`the wobble leaves its picture: ${canvas.top}-${canvas.bottom} in ${picture.top}-${picture.bottom}`);
  for (const text of who) if (run(text).left < canvas.right - inset) out.push(`${name(text)} touches the wobble`);
  if (card.scrollWidth > card.clientWidth) out.push('the card scrolls sideways');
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

test('statistics texts reach 4.5:1 on their own backgrounds @desktop', async ({ page }) => {
  await openStats(page, BIG, 'de');
  const pairs = await page.locator('#pf-stats').evaluate(host => {
    const pair = (text: string, bg: string) => [...host.querySelectorAll(text)].map(el => ({ name: text, text: getComputedStyle(el).color, bg: getComputedStyle(el.closest(bg)!).backgroundColor }));
    return [...pair('.st-tile b', '.st-tile'), ...pair('.st-tile span', '.st-tile'), ...pair('.st-record [data-stat]', '.st-record')];
  });
  expect(pairs).toHaveLength(9 + 9 + 6);
  for (const p of pairs) expect(contrast(parseColor(p.text), parseColor(p.bg)), p.name).toBeGreaterThanOrEqual(4.5);
});

test('a player without a match goes from the statistics to the Play menu @desktop', async ({ page }) => {
  await openStats(page, {}, 'de');
  await expect(page.locator('#pf-stats [data-stat="wins"] b')).toHaveText('0');
  await page.click('#st-play');
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-me')).toBeHidden();
});

// #3076 AC-2: the picture was 172, 206, 256 and 146 px high here.
test('the picture of My profile is low in every size @desktop', async ({ page }) => {
  await openStats(page, NORMAL, 'en');
  for (const [width, height, limit] of [[1280, 800, 150], [390, 844, 175], [320, 568, 185], [844, 390, 125]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const facts = await page.locator('#m-me .me-hero').evaluate(el => ({ high: (el as HTMLElement).offsetHeight, tag: (el.querySelector('.me-tag') as HTMLElement).offsetHeight }));
    console.log(`HERO ${width}x${height}: ${facts.high} px, badge ${facts.tag} px`);
    expect(facts.high, `${width}x${height}`).toBeLessThanOrEqual(limit);
    expect(facts.tag, 'badge height').toBe(24);
  }
});

// The panel was 4 px too low for its rows, so the last tiles stood under the scroll fade.
test('all numbers of My profile fit on a desktop without a scroll @desktop', async ({ page }) => {
  for (const lang of LANGS) {
    await openStats(page, NORMAL, lang);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('#m-me'), lang).toHaveAttribute('data-fade', '');
    expect(await page.locator('#m-me').evaluate(el => el.scrollHeight - el.clientHeight), lang).toBe(0);
  }
});

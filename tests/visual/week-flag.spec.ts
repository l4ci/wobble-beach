import { readFileSync } from 'node:fs';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { OPEN_WEEKS } from '../../src/data/theme-weeks';
import { focusMark } from '../support/focus-mark';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { BALL_R0 } from '../../src/config/constants';
import { homeLayout } from './home-scene';
import { umbrellaRects } from '../../src/render/menu-signpost';

/** #2950: the menu flag of a theme week covers nothing, on any size and in any language, and opens the wardrobe at the week. */
const LANGS = ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr'];
const SLOGANS = Object.fromEntries(LANGS.map(lang => {
  const source = readFileSync(new URL(`../../src/i18n/lang/${lang}/menu.ts`, import.meta.url), 'utf8');
  return [lang, [...source.matchAll(/['"]menu\.main\.tagline\.\w+['"]\s*:\s*(?:"([^"]*)"|'((?:[^'\\]|\\.)*)')/g)].map(m => (m[1] ?? m[2]!).replaceAll("\\'", "'"))];
}));
/** The names of all open weeks: the flag must keep clear with each of them, not only with that of the week in the test. */
const NAMES = Object.fromEntries(LANGS.map(lang => {
  const source = readFileSync(new URL(`../../src/i18n/lang/${lang}/menu.ts`, import.meta.url), 'utf8');
  return [lang, [...source.matchAll(/"menu\.week\.week\w+": ("[^"]*")/g)].map(m => JSON.parse(m[1]!) as string)];
}));
/** `full`: ball, name and end; else only the ball. */
const SIZES = [
  { width: 390, height: 844, full: true }, { width: 375, height: 667, full: false }, { width: 360, height: 640, full: false }, { width: 320, height: 568, full: false },
  { width: 844, height: 390, full: true }, { width: 740, height: 360, full: false }, { width: 568, height: 320, full: false }, { width: 768, height: 1024, full: true }, { width: 1280, height: 800, full: true },
];

async function openHome(page: Page, date: string, lang = 'de', purist = false): Promise<void> {
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await seedPage(page, { preset: PRESETS.playerGold }, ({ lang, purist }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), lang, purist }));
  }, { lang, purist });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#m-playbig')).toBeVisible();
}

for (const lang of LANGS) test(`the flag covers nothing on any size, ${lang} @desktop`, async ({ page }) => {
  await openHome(page, '2027-04-22', lang);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  expect(SLOGANS[lang]).toHaveLength(16);
  expect(NAMES[lang]).toHaveLength(OPEN_WEEKS.length);
  for (const { width, height, full } of SIZES) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await expect(page.locator('#m-week'), size).toBeVisible();
    await expect(page.locator('#m-week-name'), size).toBeVisible({ visible: full });
    await expect.poll(() => page.evaluate(({ slogans, names }) => names.flatMap(name => {
      const label = document.getElementById('m-week-name')!, before = label.textContent;
      label.textContent = name;
      const flag = document.getElementById('m-week')!.getBoundingClientRect(), found: string[] = [];
      const check = (name: string, q: DOMRect, gap = 0) => { if (q.width && q.left < flag.right + gap && q.right > flag.left - gap && q.top < flag.bottom + gap && q.bottom > flag.top - gap) found.push(`${name} ${Math.round(q.left - flag.right)}`); };
      document.querySelectorAll('#m-step1 button:not(.week-flag), #app-controls button').forEach(b => check(b.id || b.className, b.getBoundingClientRect()));
      document.querySelectorAll('#m-brand .logo .L, #m-brand .logo-ball').forEach(l => check(`logo ${l.textContent?.trim()}`, l.getBoundingClientRect(), 2));
      // The slogan is random: each one of the language must keep clear.
      const slogan = document.getElementById('m-main-tagline')!, shown = slogan.textContent, line = document.createRange();
      for (const text of slogans) { slogan.textContent = text; line.selectNodeContents(slogan); for (const q of line.getClientRects()) check(`slogan "${text}"`, q); }
      slogan.textContent = shown;
      for (const id of ['m-week-name', 'm-week-end']) { const e = document.getElementById(id)!; if (e.scrollWidth > e.clientWidth + 1) found.push(`${id} is cut`); }
      if (flag.left < 0 || flag.bottom > innerHeight) found.push('outside the screen');
      label.textContent = before;
      return found.map(what => `${name}: ${what}`);
    }), { slogans: SLOGANS[lang]!, names: NAMES[lang]! }), size).toEqual([]);
  }
});

test('the flag opens the wardrobe at the week @desktop @mobile', async ({ page }) => {
  await openHome(page, '2027-04-22');
  await expect(page.locator('#m-week-end')).toHaveText('bis Sonntag');
  await page.locator('#m-week').click();
  await expect(page.locator('#inv-cats [data-chip="seasons"].on')).toBeVisible();
  await expect(page.locator('#inv-grid [data-part="ball:frogking"]')).toBeVisible();
});

test('the flag says "last day" on Sunday @desktop', async ({ page }) => {
  await openHome(page, '2027-04-25');
  await expect(page.locator('#m-week-end')).toHaveText('letzter Tag');
});

for (const [name, date] of [['the day before', '2027-04-18'], ['the day after', '2027-04-26']] as const)
  test(`the flag of spring, not of the week: ${name} @desktop`, async ({ page }) => {
    await openHome(page, date);
    await expect(page.locator('#m-week')).toHaveAttribute('data-week', 'spring');
  });
test('no flag: Purist @desktop', async ({ page }) => {
  await openHome(page, '2027-04-22', 'de', true);
  await expect(page.locator('#m-week')).toBeHidden();
});

for (const [name, from, before, after] of [
  ['comes at the start of the week', '2027-04-18T23:59:50', 'noch 44 Tage', 'bis Sonntag'],
  ['says "last day" from midnight on', '2027-04-24T23:59:50', 'bis Sonntag', 'letzter Tag'],
  ['goes at the end of the week', '2027-04-25T23:59:50', 'letzter Tag', 'noch 36 Tage'],
] as const) test(`the flag ${name} while the menu stays open @desktop`, async ({ page }) => {
  await openHome(page, from.slice(0, 10));
  await page.clock.setFixedTime(new Date(from));
  const shows = (text: string) => expect(page.locator('#m-week-end')).toHaveText(text);
  await shows(before);
  await page.clock.setFixedTime(new Date(new Date(from).getTime() + 15_000));
  await shows(after);
});

test('Back from the wardrobe returns to the flag @desktop', async ({ page }) => {
  await openHome(page, '2027-04-22');
  await page.locator('#m-week').click();
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-week')).toBeFocused();
});

/** A day of each holiday (#3142), and a day of each long season with a long count (#3143). */
const HOLIDAYS = { newYear: '2026-12-27', valentine: '2027-02-01', stPatrick: '2027-03-04', easter: '2027-03-18', midsummer: '2027-06-14', halloween: '2027-10-18', christmas: '2026-12-13', winter: '2026-12-01', spring: '2027-04-10', summer: '2027-06-01', autumn: '2027-09-01' };
for (const lang of LANGS) test(`the name and the days of each holiday fit on the flag, ${lang} @desktop`, async ({ page }) => {
  await openHome(page, HOLIDAYS.newYear, lang);
  for (const [season, date] of Object.entries(HOLIDAYS)) {
    await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
    await expect(page.locator('#m-week')).toHaveAttribute('data-week', season);
    await expect(page.locator('#m-week-end')).toHaveText(/\d/);
    for (const { width, height, full } of SIZES) {
      if (!full) continue;
      await page.setViewportSize({ width, height });
      // The painted text, not the box: a word that is too long sticks out of a box that keeps its size.
      const cut = await page.evaluate(() => {
        const flag = document.getElementById('m-week')!.getBoundingClientRect(), line = document.createRange(), found: string[] = [];
        for (const id of ['m-week-name', 'm-week-end']) {
          line.selectNodeContents(document.getElementById(id)!);
          const rows = [...line.getClientRects()];
          if (rows.length > 3) found.push(`${id} has ${rows.length} lines`);
          for (const q of rows) if (q.left < flag.left + 3 || q.right > flag.right - 3) found.push(`${id} "${line.toString()}" ${Math.round(q.width)} of ${Math.round(flag.width - 6)} px`);
        }
        return found;
      });
      expect.soft(cut, `${season} ${width}x${height}`).toEqual([]);
    }
  }
});

for (const [name, date, purist, shown] of [
  ['Christmas goes before New Year on 26 December', '2026-12-26', false, 'letzter Tag'], ['New Year from 27 December', '2026-12-27', false, 'noch 13 Tage'],
  ['Winter from 9 January', '2027-01-09', false, 'noch 51 Tage'], ['none in Purist', '2027-01-09', true, null], ['Spring from 1 March', '2027-03-01', false, 'noch 92 Tage'], ['Spring on its last day', '2027-05-31', false, 'letzter Tag'], ['Summer from 1 June', '2027-06-01', false, 'noch 92 Tage'], ['Autumn from 1 September', '2027-09-01', false, 'noch 91 Tage'],
] as const) test(`holiday flag: ${name} @desktop`, async ({ page }) => {
  await openHome(page, date, 'de', purist);
  if (shown === null) await expect(page.locator('#m-week')).toBeHidden();
  else await expect(page.locator('#m-week-end')).toHaveText(shown);
});

test('the flag of a holiday opens its category, and Back returns to the flag @desktop', async ({ page }) => {
  await openHome(page, '2027-01-20');
  await page.locator('#m-week').click();
  await expect(page.locator('#m-inventory')).toBeVisible();
  await expect(page.locator('#inv-cats [aria-selected="true"]')).toHaveAttribute('data-chip', 'seasons');   // the button of all running seasons: only winter on this day
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-week')).toBeFocused();
});

/** #3309: a flag for each running season, out of the left border. `least`: how many of three stand at least in every language; long texts on the first one take the room of the others. */
const BORDER_SIZES = [
  { width: 320, height: 568, insets: [0, 0, 0, 0], least: 3 }, { width: 390, height: 844, insets: [0, 0, 0, 0], least: 1 }, { width: 430, height: 932, insets: [47, 0, 34, 0], least: 1 },
  { width: 844, height: 390, insets: [0, 47, 21, 47], least: 1 }, { width: 466, height: 678, insets: [0, 84, 34, 0], least: 2 }, { width: 951, height: 669, insets: [0, 84, 34, 0], least: 2 },
  { width: 620, height: 480, insets: [0, 0, 0, 0], least: 1 }, { width: 768, height: 1024, insets: [0, 0, 0, 0], least: 1 }, { width: 1280, height: 800, insets: [0, 0, 0, 0], least: 3 }, { width: 1920, height: 1080, insets: [0, 0, 0, 0], least: 3 },
];
/** The days with three seasons, two and one; 26 December is a Saturday, so the weekend medal stands there too. */
const DAYS = [['2026-12-26', 3], ['2027-03-16', 3], ['2027-04-24', 2], ['2027-01-20', 1]] as const;
for (const lang of LANGS) test(`the flags of up to three seasons cover nothing, ${lang} @desktop`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'the insets are set over CDP');
  test.slow();
  await openHome(page, DAYS[0][0], lang);
  const cdp = await page.context().newCDPSession(page);
  for (const [day, seasons] of DAYS) {
    await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
    await expect(page.locator('.week-flag:not([hidden])')).toHaveCount(seasons);
    for (const { width, height, insets: [top, right, bottom, left], least } of BORDER_SIZES) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } });
      await page.setViewportSize({ width, height });
      const size = `${day} ${width}x${height}`;
      await expect.poll(async () => {
        const { view, placement } = await homeLayout(page), { ball } = placement, at = placement.transform!, radius = BALL_R0 * at.s;
        const scene = { umbrella: umbrellaRects(width, view)[0], ball: { x: at.ox + ball.x * at.s, y: at.oy + ball.y * at.s, radius } };
        return page.evaluate(({ scene, slogans, inset, least }) => {
          const found: string[] = [], flags = [...document.querySelectorAll('.week-flag')].filter(f => f.checkVisibility()).map(f => ({ id: f.id, r: f.getBoundingClientRect(), f }));
          if (flags.length < least) found.push(`${flags.length} flags`);
          const line = document.createRange(), slogan = document.getElementById('m-main-tagline')!, before = slogan.textContent;
          const others: [string, { left: number; top: number; right: number; bottom: number }][] = [];
          document.querySelectorAll('#m-step1 button:not(.week-flag), #app-controls button, #m-sign, #m-brand .logo .L, #m-brand .logo-ball').forEach(o => { if (o.checkVisibility({ visibilityProperty: true })) others.push([o.id || o.className, o.getBoundingClientRect()]); });
          for (const text of slogans) { slogan.textContent = text; line.selectNodeContents(slogan); for (const q of line.getClientRects()) others.push([`slogan "${text}"`, q]); }
          slogan.textContent = before;
          others.push(['ball', { left: scene.ball.x - scene.ball.radius, right: scene.ball.x + scene.ball.radius, top: scene.ball.y - scene.ball.radius, bottom: scene.ball.y + scene.ball.radius }]);
          flags.forEach(({ id, r, f }, at) => {
            if (Math.abs(r.left) > .5) found.push(`${id} starts at ${r.left}`);
            const covers = (name: string, q: typeof others[number][1]) => { if (q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) found.push(`${id} on ${name}`); };
            others.forEach(([name, q]) => { covers(name, q); });
            if (at) {
              covers('umbrella', scene.umbrella);
              const last = flags[at - 1]!.r;
              if (r.top < last.bottom) found.push(`${id} on ${flags[at - 1]!.id}`);
              if (r.height >= flags[0]!.r.height) found.push(`${id} is not smaller`);
            }
            for (const part of f.querySelectorAll('img, b, small')) {
              if (!part.checkVisibility()) continue;
              line.selectNodeContents(part);
              for (const q of part.matches('img') ? [part.getBoundingClientRect()] : line.getClientRects()) if (q.left < inset + 2 || q.right > r.right - 3 || q.top < r.top + 2 || q.bottom > r.bottom - 2) found.push(`${id}: ${part.textContent || 'picture'} leaves the cloth`);
            }
          });
          return found;
        }, { scene, slogans: SLOGANS[lang]!, inset: left, least: Math.min(least, seasons) });
      }, { message: size }).toEqual([]);
    }
  }
});

test('the arrow keys reach each flag, and each opens its own season @desktop', async ({ page }) => {
  await openHome(page, '2026-12-26');
  await expect(page.locator('.week-flag:visible')).toHaveCount(3);
  await page.keyboard.press('Tab');
  await page.locator('#m-profile1').focus();
  for (const id of ['m-week', 'm-week-2', 'm-week-3']) {
    await page.keyboard.press('ArrowDown'); await expect(page.locator(`#${id}`)).toBeFocused();
    expect(await focusMark(page.locator(`#${id}`)), `${id}: focus mark (#3349)`).toBe('edge');
  }
  for (const id of ['m-week-2', 'm-week']) { await page.keyboard.press('ArrowUp'); await expect(page.locator(`#${id}`)).toBeFocused(); }
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-week-2')).toBeFocused();
});

test('without motion the flags stand at once @desktop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00'));
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  const flag = page.locator('#m-week-3');
  await expect(flag).toBeVisible();
  const { duration, delay } = await flag.evaluate(el => { const s = getComputedStyle(el); return { duration: parseFloat(s.animationDuration), delay: parseFloat(s.animationDelay) }; });
  expect(duration).toBeLessThan(.001); expect(delay).toBe(0);
});

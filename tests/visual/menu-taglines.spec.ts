import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type BrowserContext, type Page } from '../support/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { pickLang } from './settings-lang';
import { editProfiles } from './seed-save';

test.use({ locale: 'en-US' });

/**
 * The screens, and the tagline with them, are mounted before the boot has loaded storage and quests; only then does
 * `openMenu` show the home and start its `fly` entrance. Under load the old wait (tagline attached) let this run in
 * between, so the later read caught the hidden home or the first `fly` frame (rail 30.7 px, #1361). The boot marks
 * `#boot-loading` done right after `openMenu`, so wait for that before finishing the entrance.
 */
async function settle(page: Page): Promise<void> {
  await expect(page.locator('#boot-loading:not(.done)')).toHaveCount(0);
  await page.locator('#m-main-tagline').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await finishAnimations(page);
}

/**
 * Bounding box of an element once its layout stopped moving. The menu's entrance animations start when the menu
 * is revealed, which under load can be after `settle` ran, so a single read can catch Play mid-flight (#1070).
 * Finish what is running and poll until two reads, one poll interval apart, agree; the comparison stays exact.
 */
async function settledBox(page: Page, selector: string) {
  const el = page.locator(selector);
  await el.waitFor({ state: 'visible' });
  let previous = '';
  await expect.poll(async () => {
    await finishAnimations(page);
    const now = JSON.stringify(await el.boundingBox());
    const same = now === previous;
    previous = now;
    return same;
  }, { message: `${selector} keeps moving` }).toBe(true);
  return el.boundingBox();
}

async function readable(page: Page, selector: string): Promise<void> {
  // A tab's touch area reaches past its box (touch-hit.css), and past a tab under 44 px wide, so its scroll size says nothing about the text; `textFits` does.
  const tab = selector.startsWith('#play-tab-');
  const copy = page.locator(selector);
  await expect(copy).toBeVisible();
  // Measure after the entrance animation ended; the bounds checks below stay exact (#1070).
  await settledBox(page, selector);
  const bounds = await copy.evaluate((el, tab) => {
    const r = el.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      width: innerWidth, height: innerHeight, scroll: [el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight], fits: tab || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      textRect: { left: text.left, right: text.right, top: text.top, bottom: text.bottom },
      textFits: text.left >= r.left - 1 && text.right <= r.right + 1 && text.top >= r.top - 1 && text.bottom <= r.bottom + 1 };
  }, tab);
  expect(bounds.fits, `${selector} ${JSON.stringify(bounds)}`).toBe(true);
  expect(bounds.textFits).toBe(true);
  // The copy sits in the tilted, full-width brand: on a short landscape its box may overshoot the viewport by a pixel or two while
  // the text itself stays inside, so the viewport check measures the text.
  expect(bounds.textRect.left).toBeGreaterThanOrEqual(0);
  expect(bounds.textRect.right).toBeLessThanOrEqual(bounds.width);
  expect(bounds.textRect.top).toBeGreaterThanOrEqual(0);
  expect(bounds.textRect.bottom).toBeLessThanOrEqual(bounds.height);
}

/**
 * Closes Settings with its Back button. A toast lies over Back on a 320×568 phone, and a press that it arrives under is lost:
 * Settings stays open and Play hidden (#1461). No toast may stand there when Back is clicked.
 */
async function closeSettings(page: Page): Promise<void> {
  const toasts = await page.locator('#toast .toast-item').evaluateAll(items => items.map(item => (item as HTMLElement).dataset.title));
  expect(toasts, 'a toast covers Settings Back').toEqual([]);
  await page.click('#m-settings-back');
}

async function homeCopyClear(page: Page): Promise<void> {
  const geometry = await page.locator('#m-main-tagline').evaluate(el => {
    const overlaps = (selector: string, textOnly = false) => {
      // The brand is as wide as the screen on a short landscape: against the buttons only the painted text counts, not the empty line box.
      const range = document.createRange(); range.selectNodeContents(el);
      const copy = textOnly ? range.getBoundingClientRect() : el.getBoundingClientRect();
      return [...document.querySelectorAll(selector)].flatMap(target => {
        const r = target.getBoundingClientRect();
        return !r.width || !r.height || copy.right <= r.left || copy.left >= r.right || copy.bottom <= r.top || copy.top >= r.bottom ? [] : [{ target: target.id || target.textContent, copy: copy.toJSON(), targetBounds: r.toJSON() }];
      });
    };
    const buttonOverlaps = overlaps('#m-step1 button', true);
    // The common tilt makes screen-aligned rectangles overlap even when their
    // rotated boxes are separate. Compare logo/copy in their shared local frame.
    const brand = el.parentElement!;
    const transform = brand.style.getPropertyValue('transform');
    const priority = brand.style.getPropertyPriority('transform');
    brand.style.setProperty('transform', 'none', 'important');
    let logoOverlaps: ReturnType<typeof overlaps>;
    try {
      logoOverlaps = overlaps('#m-brand .logo .L, #m-logo-ball');
    } finally {
      if (transform) brand.style.setProperty('transform', transform, priority);
      else brand.style.removeProperty('transform');
    }
    const ball = document.getElementById('m-logo-ball')!;
    const style = getComputedStyle(ball);
    const b = ball.getBoundingClientRect();
    const w = ball.previousElementSibling!.getBoundingClientRect();
    const next = ball.nextElementSibling!.getBoundingClientRect();
    return { ballEm: parseFloat(style.width) / parseFloat(style.fontSize),
      overlapsW: b.left < w.right, overlapsB: b.right > next.left, buttonOverlaps, logoOverlaps };
  });
  // Preserve #303's 150% ball while keeping every translated tagline clear.
  expect(geometry.ballEm).toBeCloseTo(1.23, 2);
  expect(geometry.overlapsW).toBe(true);
  expect(geometry.overlapsB).toBe(true);
  expect(geometry.buttonOverlaps).toEqual([]);
  expect(geometry.logoOverlaps).toEqual([]);
}

// #1070: the Play box must be read only after its entrance animation ended, even when that animation starts late.
test('play box measurement waits for a late entrance animation @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seedPage(page, { preset: PRESETS.player }, () => {
    Math.random = () => 1 / 32;
  });
  await page.goto('/dist/index.html');
  await settle(page);
  const resting = await settledBox(page, '#m-playbig');
  // Replay the entrance as a late menu reveal would.
  await page.evaluate(() => {
    const play = document.getElementById('m-playbig')!;
    play.classList.remove('fly'); void play.offsetWidth; play.classList.add('fly');
  });
  expect(await settledBox(page, '#m-playbig')).toEqual(resting);
});

/**
 * The player preset with the hidden polyglot achievement already earned. The language switches below would earn it, and its
 * toast arrives 600 ms later over Settings Back on a 320×568 phone for 4 s (#1461). Stats come from the profile's own stats document.
 */
const POLYGLOT_PLAYER = editProfiles(PRESETS.player, p => ({ ...p, stats: { secret: { polyglot: 1 } } }));

for (const [random, en, de] of [
  [1 / 32, 'only for experienced LAN gamers', 'nur für erfahrene LAN-Gamer'],
  [3 / 32, 'free, except for your sleep', 'kostet nichts außer Schlaf'],
  [5 / 32, 'can’t stop won’t stop', 'kann nicht aufhören, will nicht aufhören'],
  [7 / 32, 'gg wp ez', 'gg wp ez'],
] as const) {
  test(`selected menu copy stays stable and translates (${random}) @desktop @mobile`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
    await seedPage(page, { preset: POLYGLOT_PLAYER }, ({ random }) => {
      Math.random = () => random;
    }, { random });
    await page.goto('/dist/index.html');
    await settle(page);
    const tagline = page.locator('#m-main-tagline');
    await expect(tagline).toHaveText(en);
    await readable(page, '#m-main-tagline');
    await homeCopyClear(page);
    // Any later accidental reroll must pick a different message.
    await page.evaluate(random => { Math.random = () => random < 0.5 ? 0.99 : 0; }, random);
    const playBefore = await settledBox(page, '#m-playbig');
    // A setting update rerenders the main menu, while a language change reapplies DOM i18n.
    await page.click('#settings-button');
    await pickLang(page, 'German / Deutsch');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await closeSettings(page);
    await settle(page);
    await expect(tagline).toHaveText(de);
    await readable(page, '#m-main-tagline');
    await homeCopyClear(page);
    await page.click('#settings-button');
    await pickLang(page, 'English');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await closeSettings(page);
    await settle(page);
    await expect(tagline).toHaveText(en);
    // The pointer stays where Back was. The shorter tabbed Settings card puts Back over Play, and
    // `.play:hover` scales it. Park the pointer so the box is the resting one again.
    await page.mouse.move(0, 0);
    expect(await settledBox(page, '#m-playbig')).toEqual(playBefore);
    await page.click('#m-playbig');
    await settle(page);
    // #3084: no title and no heading; the tabs name the groups, in the chosen language.
    await expect(page.locator('#m-sub :is(h1, h2, h3):not(.empty-title)')).toHaveCount(0);   // the title of the Local tab's message (#3329)
    await expect(page.locator('#play-tab-two')).toHaveText('Local');
    await readable(page, '#play-tab-two');
    const heading = await page.locator('#play-tabs').evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      const b = document.getElementById('m-sub-back')!.getBoundingClientRect();
      return { clear: r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom, title: r.toJSON(), back: b.toJSON() };
    });
    expect(heading.clear, JSON.stringify(heading)).toBe(true);
    const title = await page.locator('#play-tabs').boundingBox();
    const cards = await page.locator('#m-sub .play-tiles:not([hidden])').boundingBox();
    expect(title!.y + title!.height).toBeLessThanOrEqual(cards!.y);
    await page.click('#m-sub-back');
    await settle(page);
    await expect(tagline).toHaveText(en);
    await page.click('#settings-button');
    await pickLang(page, 'German / Deutsch');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await closeSettings(page);
    await page.click('#m-playbig');
    await settle(page);
    await expect(page.locator('#play-tab-two')).toHaveText('Lokal');
    await readable(page, '#play-tab-two');
    await clickTile(page, '.modebtn[data-mode="bot"]');
    await expect(page.locator('#m-play')).toBeVisible();
  });
}

// #510: on a 375×667 phone the profile pill sat inside the tagline. The Lobby home (#1126) has a top bar, a rail, a quick row and a bottom bar.
for (const lang of ['en', 'de'] as const) test.describe(`375×667 ${lang}`, () => {
  test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });
  test(`main menu clears tagline, top bar, quick row and bottom bar at 375×667 (${lang}) @mobile`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await seedPage(page, { preset: PRESETS.player }, () => {
      Math.random = () => 0.99;
    });
    await page.goto('/dist/index.html');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await settle(page);
    const boxes = await page.evaluate(() => {
      const b = (sel: string) => [...document.querySelectorAll(sel)].filter(e => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).position === 'fixed')
        .map(e => { const r = e.getBoundingClientRect(); return { sel, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; });
      return [
        ...b('#m-main-tagline'), ...b('#m-profile1'), ...b('#m-gold'), ...b('.home-rail button'),
        ...b('.home-quick button'), ...b('nav.home-nav button'),
        { vh: innerHeight },
      ];
    });
    const vh = (boxes.pop() as { vh: number }).vh;
    const items = boxes as { sel: string; left: number; right: number; top: number; bottom: number; w: number; h: number }[];
    expect(items.some(i => i.sel === 'nav.home-nav button'), 'bottom bar is painted').toBe(true);
    for (const item of items) {
      expect(item.bottom, item.sel).toBeLessThanOrEqual(vh);
      // Bottom-bar entries and Spielen keep 44px; the top bar, rail icons and quick chips are 32px controls.
      if (item.sel === 'nav.home-nav button') expect(item.h, item.sel).toBeGreaterThanOrEqual(44);
      else if (/^#m-(profile1|gold)$|^\.home-(rail|quick) button$/.test(item.sel)) expect(item.h, item.sel).toBeGreaterThanOrEqual(32);
    }
    const clear = (a: typeof items[number], b: typeof items[number]) =>
      a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      expect(clear(items[i]!, items[j]!), `${items[i]!.sel} vs ${items[j]!.sel}\n${JSON.stringify([items[i], items[j]])}`).toBe(true);
    }
  });
});

/**
 * Runs `check` once per tagline index in one browser context, each on a fresh page: the pinned `Math.random`
 * is an init script, so it is fixed per page and a new page is the way to vary it. Every index is its own
 * named step and every failure names its index; all indexes run even when one fails.
 */
async function forEachTagline(context: BrowserContext, indexes: readonly number[], size: { width: number; height: number },
  check: (page: Page, i: number) => Promise<void>): Promise<void> {
  const failures: string[] = [];
  for (const i of indexes) {
    try {
      await test.step(`tagline #${i}`, async () => {
        const page = await context.newPage();
        try {
          await page.setViewportSize(size);
          await seedPage(page, { preset: PRESETS.player }, ({ random }) => {
            Math.random = () => random;
          }, { random: (i + 0.5) / 16 });
          await page.goto('/dist/index.html');
          await settle(page);
          await check(page, i);
        } finally {
          await page.close();
        }
      });
    } catch (error) {
      failures.push(`tagline #${i}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) throw new Error(failures.join('\n\n'));
}

// #741: every home tagline (16 in total) stays clear of the profile pill at 375×667.
// Math.random picks index floor(r * 16); (i + 0.5) / 16 lands in the middle of slot i.
for (const lang of ['en', 'de'] as const) test.describe(`all home taglines 375×667 ${lang}`, () => {
  test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });
  test(`taglines #4 to #15 clear the profile pill (${lang}) @mobile`, async ({ context }) => {
    test.setTimeout(180_000);
    await forEachTagline(context, Array.from({ length: 12 }, (_, n) => n + 4), { width: 375, height: 667 }, async (page) => {
      await readable(page, '#m-main-tagline');
      const text = await page.locator('#m-main-tagline').innerText();
      await homeCopyClear(page);
      const pill = await page.locator('#m-profile1').evaluate(el => el.getBoundingClientRect().toJSON());
      const tag = await page.locator('#m-main-tagline').evaluate(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        return range.getBoundingClientRect().toJSON();
      });
      const clear = tag.right <= pill.left || tag.left >= pill.right || tag.bottom <= pill.top || tag.top >= pill.bottom;
      expect(clear, `${JSON.stringify(text)} tag=${JSON.stringify(tag)} pill=${JSON.stringify(pill)}`).toBe(true);
    });
  });
});

// #741: desktop widens the tagline line (42ch, centred). No tagline may wrap past two lines or touch the logo/buttons.
for (const [name, size] of [['1280x800', { width: 1280, height: 800 }], ['800x400 landscape', { width: 800, height: 400 }]] as const) {
  for (const lang of ['en', 'de'] as const) test.describe(`all home taglines ${name} ${lang}`, () => {
    test.use({ locale: lang === 'de' ? 'de-DE' : 'en-US' });
    test(`taglines #0 to #15 fit and clear the logo (${lang}) @desktop`, async ({ context }) => {
      test.setTimeout(240_000);
      await forEachTagline(context, Array.from({ length: 16 }, (_, n) => n), size, async (page) => {
        await readable(page, '#m-main-tagline');
        await homeCopyClear(page);
        const lines = await page.locator('#m-main-tagline').evaluate(el => Math.round((el as HTMLElement).offsetHeight / parseFloat(getComputedStyle(el).lineHeight)));
        expect(lines).toBeLessThanOrEqual(2);
      });
    });
  });
}

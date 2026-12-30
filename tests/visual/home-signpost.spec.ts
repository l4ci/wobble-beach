import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '@playwright/test';
import { seedPage } from './boot-page';
import { PRESETS, playedPreset } from './presets';
import { expectBooted } from './wait-for-state';
import { homeLayout } from './home-scene';
import { openPlay } from './menu-entry';
import { CAREER_LENGTH } from '../../src/data/career';
import { umbrellaRects } from '../../src/render/menu-signpost';
import type { Rect } from '../../src/render/menu-ball';

/** The signpost of the desktop home (#3083). The clock is a Thursday, so no weekend medal stands on the beach. */
const NOW = Date.parse('2026-11-19T12:00:00Z');
/** A weekday in a theme week, whose flag hangs on the home. */
const THEME_WEEK = Date.parse('2027-04-22T12:00:00Z');
const BOARDS = ['#m-sign-event', '#m-sign-career', '#m-sign-quests'];
interface Options { now?: number; lang?: string; purist?: boolean; preset?: Record<string, string> }

async function openHome(page: Page, width: number, height: number, { now = NOW, lang = 'en', purist = false, preset = playedPreset() }: Options = {}): Promise<void> {
  await page.clock.setFixedTime(now);
  await seedPage(page, { preset }, ({ lang, purist }) => {
    const st = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...st, lang, purist, lastPlayedMode: 'tournament', playCounts: { tournament: 5 } }));
  }, { lang, purist });
  await page.setViewportSize({ width, height });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator('#m-playbig')).toBeVisible();
}
const shownBoards = async (page: Page): Promise<string[]> => (await Promise.all(BOARDS.map(async id => await page.locator(id).isVisible() ? [id] : []))).flat();
/** Either the signpost or the event button, never both and never none. */
async function expectOne(page: Page, sign: boolean, at: string): Promise<void> {
  await expect(page.locator('#m-sign'), `${at}: signpost`).toBeVisible({ visible: sign });
  await expect(page.locator('#m-event'), `${at}: event button`).toBeVisible({ visible: !sign });
}
const apart = (a: Rect, b: Rect) => a.right <= b.left + .5 || a.left >= b.right - .5 || a.bottom <= b.top + .5 || a.top >= b.bottom - .5;

/** Common desktop windows with room, then those without. */
const ROOM = [[1280, 720], [1280, 800], [1366, 650], [1366, 768], [1440, 760], [1440, 900], [1536, 730], [1600, 900], [1920, 950], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160]] as const;
const ANY = [[901, 501], [1000, 600], [1024, 768], [1024, 1366], [1180, 820], [1280, 540], [2560, 700]] as const;

/** No drawn part of the signpost lies over a control, the logo, the slogan, the ball, the wobble or the umbrella. */
async function expectClear(page: Page, width: number, at: string): Promise<void> {
  const facts = await page.evaluate(() => {
    const c = document.querySelector('#c')!.getBoundingClientRect();
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { id: el.id || el.className, left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top }; };
    const drawn = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const text = document.createRange(); text.selectNodeContents(document.querySelector('#m-main-tagline')!);
    const t = text.getBoundingClientRect(), v = window.__wbDebug!.sceneView();
    return {
      sign: [...document.querySelectorAll('.sign-board, .sign-post')].filter(drawn).map(box),
      others: [...[...document.querySelectorAll('#m-step1 button:not(.sign-board), #app-controls button, #m-brand .logo .L, #m-brand .logo-ball')].filter(drawn).map(box), { id: 'tagline', left: t.left - c.left, top: t.top - c.top, right: t.right - c.left, bottom: t.bottom - c.top }],
      view: { s: v.s, ox: v.ox, oy: v.oy },
    };
  });
  const { placement } = await homeLayout(page), b = placement.transform!, r = 28 * b.s, x = placement.ball.x * b.s + b.ox, y = placement.ball.y * b.s + b.oy;
  const { s, ox, oy } = facts.view;
  const scene = [{ id: 'ball', left: x - r, right: x + r, top: y - r, bottom: y + r }, { id: 'wobble', left: ox + 346 * s, right: ox + 454 * s, top: oy + 342 * s, bottom: oy + 500 * s },
    ...umbrellaRects(width, facts.view).map(u => ({ id: 'umbrella', ...u }))];
  for (const part of facts.sign) {
    expect(part.left, `${at}: ${part.id} left`).toBeGreaterThanOrEqual(0); expect(part.top, `${at}: ${part.id} top`).toBeGreaterThanOrEqual(0);
    for (const other of [...facts.others, ...scene]) expect(apart(part, other), `${at}: ${part.id} over ${other.id}`).toBe(true);
  }
}

for (const [width, height, room] of [...ROOM.map(s => [...s, true] as const), ...ANY.map(s => [...s, null] as const)]) {
  test(`signpost ${width}x${height}: covers nothing and replaces the event button @desktop`, async ({ page }) => {
    await openHome(page, width, height);
    const shown = await page.locator('#m-sign').isVisible(), at = `${width}x${height}`;
    if (room) expect(shown, 'has room').toBe(true);
    await expectOne(page, shown, at);
    if (!shown) return;
    expect(await shownBoards(page)).toEqual(BOARDS);
    await expectClear(page, width, at);
  });
}

/** Walks one open home through every desktop window; returns in how many of them the signpost stood. */
async function walk(page: Page, check: (at: string) => Promise<void>): Promise<number> {
  let stood = 0;
  for (const [width, height] of [...ROOM, ...ANY]) {
    const at = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    // The layout settles in the resize handler and once more in a task after it.
    await page.evaluate(() => new Promise<void>(done => { requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => { done(); }), 50)); }));
    await check(at);
    const shown = await page.locator('#m-sign').isVisible();
    await expectOne(page, shown, at);
    if (shown) { stood++; await expectClear(page, width, at); }
  }
  return stood;
}
test('signpost: keeps clear of the flag of a theme week in every desktop window @desktop', async ({ page }) => {
  test.setTimeout(90_000);
  await openHome(page, 1280, 800, { now: THEME_WEEK });
  expect(await walk(page, async at => { await expect(page.locator('#m-week'), at).toBeVisible(); })).toBeGreaterThan(0);
});
test('signpost: keeps clear of the notice of an open match in every desktop window @desktop', async ({ page }) => {
  test.setTimeout(90_000);
  await openHome(page, 1280, 800);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  // Nobody plays the left side: the bot scores soon, and a match with a point is kept for later.
  await page.waitForFunction(() => { const m = window.__wbDebug!.session().match; return m.score[0] + m.score[1] >= 1 && m.phase === 'play'; }, undefined, { timeout: 45_000 });
  await page.goto('/dist/index.html?wbdebug=1');
  await expectBooted(page);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  const notice = page.locator('#m-step1 > .open-match');
  const stood = await walk(page, async at => { await expect(notice, at).toBeVisible(); });
  expect(stood, 'windows with the signpost beside the notice').toBeGreaterThan(0);
});
test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('signpost: a tap opens a board @desktop', async ({ page }) => {
    await openHome(page, 1280, 800);
    await page.locator('#m-sign-career').tap();
    await expect(page.locator('#m-career')).toBeVisible();
  });
});

test('signpost: phones keep the event button @desktop', async ({ page }) => {
  for (const [width, height] of [[390, 844], [320, 568], [844, 390], [900, 700]]) { await openHome(page, width, height); await expectOne(page, false, `${width}x${height}`); }
});
test('signpost: a window that shrinks and grows changes between signpost and event button, with the focus @desktop', async ({ page }) => {
  await openHome(page, 1280, 800);
  await page.locator('#m-sign-event').focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expectOne(page, false, 'small'); await expect(page.locator('#m-event')).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectOne(page, true, 'large'); await expect(page.locator('#m-sign-event')).toBeFocused();
});
for (const [name, options, boards] of [
  ['a new player has only the quests', { preset: PRESETS.playerGold }, ['#m-sign-quests']],
  ['a complete career has no board', { preset: playedPreset(PRESETS.playerGold, CAREER_LENGTH) }, ['#m-sign-event', '#m-sign-quests']],
  ['Purist has only the event', { purist: true }, ['#m-sign-event']],
] as const) test(`signpost: ${name} @desktop`, async ({ page }) => {
  await openHome(page, 1280, 800, options);
  await expectOne(page, true, name);
  expect(await shownBoards(page)).toEqual(boards);
});

test('signpost: each board opens its screen, and Back returns to it @desktop', async ({ page }) => {
  await openHome(page, 1280, 800);
  await page.locator('#m-sign-career').click();
  await expect(page.locator('#m-career')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-sign-career')).toBeFocused();
  await page.locator('#m-sign-quests').click();
  await expect(page.locator('#m-quests-screen [role=tab][aria-selected=true]')).toHaveAttribute('data-tab', 'daily');
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-sign-quests')).toBeFocused();
  await page.locator('#m-sign-quests').click();
  await page.goBack();
  await expect(page.locator('#m-sign-quests'), 'the browser Back too').toBeFocused();
  await page.locator('#m-sign-event').click();
  await expect(page.locator('#weekly-event-details')).toBeVisible();
  await expect(page.locator('#m-sub'), 'the details stand on the home screen (#3084)').toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#weekly-event-details')).toBeHidden();
  await expect(page.locator('#m-sign-event')).toBeFocused();
});
test('signpost: it goes while the PLAY panel is open and comes back after it (#3084) @desktop', async ({ page }) => {
  await openHome(page, 1280, 800);
  await expect(page.locator('#m-sign')).toBeVisible();
  await page.locator('#m-playbig').click();
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-sign')).toBeHidden();
  for (const id of BOARDS) await expect(page.locator(id)).toBeHidden();
  await page.locator('#m-sub-back').click();
  await expect(page.locator('#m-sign')).toBeVisible();
});
test('signpost: arrow keys walk the boards and Enter opens one, with the focus colour on the plank @desktop', async ({ page }) => {
  await openHome(page, 1280, 800);
  await page.locator('#m-sign-event').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#m-sign-career')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#m-sign-quests')).toBeFocused();
  const [edge, focus] = await page.locator('#m-sign-quests').evaluate(el => {
    const probe = document.createElement('i'); probe.style.color = 'var(--focus)'; el.append(probe);
    const focus = getComputedStyle(probe).color; probe.remove();
    return [getComputedStyle(el.querySelector('.sign-edge')!).stroke, focus];
  });
  expect(edge).toBe(focus);
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-quests-screen')).toBeVisible();
});

for (const lang of ['de', 'en', 'da', 'fr', 'es', 'it', 'pl', 'tr']) test(`signpost: no text is cut off (${lang}) @desktop`, async ({ page }) => {
  for (const [width, height] of [[1280, 800], [1920, 1080]]) {
    await openHome(page, width, height, { lang });
    const cut = await page.evaluate(async () => {
      const w = window as unknown as { __signTexts?: string[] };
      const frames = () => new Promise<void>(done => { requestAnimationFrame(() => requestAnimationFrame(() => { done(); })); });
      await frames();
      const out: string[] = w.__signTexts ?? [];
      for (const el of document.querySelectorAll<HTMLElement>('.sign-text > b, .sign-text > small:not(.sign-when)')) if (el.scrollWidth > el.clientWidth + 1) out.push(el.textContent!);
      const when = document.querySelector<HTMLElement>('.sign-when')!, time = when.querySelector('.time-left')!.getBoundingClientRect(), line = when.getBoundingClientRect();
      if (time.right > line.right + 1 || time.bottom > line.bottom + 2) out.push(`time ${when.textContent!}`);
      const title = document.querySelector('#m-sign-event-title')!.getBoundingClientRect();
      if (title.top < line.bottom - 1 && title.right > line.right + 1) out.push(`title ${when.textContent!}`);   // whole on the line, or wrapped out of sight
      return out;
    });
    expect(cut, `${width}x${height}`).toEqual([]);
  }
});

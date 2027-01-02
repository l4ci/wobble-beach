import { COMPLETE_LANGS } from '../../src/i18n/registry';
import { expect, test, type Page } from '../support/test';
import { stubApi } from '../support/cloud-api';
import { seedPage } from './boot-page';
import { playedPreset } from './presets';
import { winMatch } from './win-match';
import { HOME_THINGS, type HomeCause, type HomeThing } from '../../src/ui/home-arrangement';
import { HOME_FIGURE } from '../../src/game/camera';

/** #3294: every sensible combination of the things on the home screen, in each window shape: what the table hides is away, and no button is covered. */
const SHAPES = [
  { name: 'phone upright', width: 390, height: 844, insets: [0, 0, 34, 0] },
  { name: 'phone on its side', width: 844, height: 390, insets: [0, 47, 21, 47] },
  { name: 'desktop', width: 1280, height: 800, insets: [0, 0, 0, 0] },
  { name: 'Duo browser', width: 871, height: 553, insets: [0, 0, 34, 0] },
  { name: 'Duo home-screen app, opened', width: 867, height: 669, insets: [0, 0, 34, 0] },
  { name: 'Duo home-screen app, opened, system bar over the page', width: 951, height: 669, insets: [0, 84, 34, 0] },
  { name: 'Duo home-screen app, front display', width: 466, height: 678, insets: [0, 84, 34, 0] },
  // The other window sizes the medal's place was seen in (#3308).
  { name: 'short browser', width: 620, height: 480, insets: [0, 0, 0, 0] },
  { name: 'tablet upright', width: 768, height: 1024, insets: [0, 0, 0, 0] },
  { name: 'small desktop', width: 1000, height: 620, insets: [0, 0, 0, 0] },
  { name: 'laptop', width: 1366, height: 768, insets: [0, 0, 0, 0] },
  { name: 'small phone upright', width: 360, height: 640, insets: [0, 0, 0, 0] },
  // No sky over the pencil and no room beside the wobble: the medal keeps the right edge and its size, and overlaps both a little.
  { name: 'lowest phone upright', width: 320, height: 568, insets: [0, 0, 0, 0], crowded: true },
  { name: 'short phone upright', width: 375, height: 667, insets: [0, 0, 0, 0] },
  { name: 'large phone upright', width: 430, height: 932, insets: [47, 0, 34, 0] },
] as const;
/** A Saturday in a theme week: the medal and the flag are there. */
const NOW = new Date('2027-04-24T12:00:00Z');
/** What comes and goes. The bar, the top row, the event and Again always stand; the signpost comes where it has room. */
const TOGGLED = ['flag', 'medal', 'hint', 'openMatch', 'ratingCard', 'panel'] as const satisfies HomeThing[];
const causes = (thing: HomeThing, how: 'goes' | 'hides' | 'waits'): readonly HomeCause[] => { const way = HOME_THINGS[thing].givesWay; return way === 'never' ? [] : way[how] ?? []; };
const COMBINATIONS = Array.from({ length: 2 ** TOGGLED.length }, (_, bits) => TOGGLED.filter((_, i) => bits >> i & 1))
  // A thing that waits is not there with what it waits for.
  .filter(on => !on.some(thing => causes(thing, 'waits').some(cause => (on as readonly string[]).includes(cause))));

/** The home after the tenth match, so the real rating card stands on it. */
async function openHome(page: Page, { width, height, insets: [top, right, bottom, left] }: typeof SHAPES[number], lang = 'en'): Promise<void> {
  await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } });
  await page.clock.setFixedTime(NOW);
  await seedPage(page, { preset: playedPreset() }, ([now, lang]) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), lang, lastPlayedMode: 'bot', playCounts: { bot: 5 }, accountNudgeLastShown: now }));
    localStorage.setItem('bv.ratingAsk.v1', JSON.stringify({ matches: 9, days: 1, last: '2026-1-1', asked: null }));
  }, [NOW.getTime(), lang] as const);
  await stubApi(page, { rest: 200 });
  await page.route('**/api/feedback', route => route.fulfill({ json: { on: true } }));
  await page.setViewportSize({ width, height });
  await page.goto('/dist-cloud/index.html?wbdebug=1#/career');
  // The notices of the match go by themselves and are no part of the home.
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } #toast { display: none !important; }' });
  await page.locator('#m-career .career-opp[data-state="next"] button[data-career]').click();
  await winMatch(page);
  await page.locator('#go-exit').click();
  await expect(page.locator('.ra-card')).toBeVisible();
  await expect(page.locator('#m-step1 .weekend-bonus')).toBeAttached();
  await expect(page.locator('#m-figure svg')).toBeAttached();
  // From here the test alone says what is there: the redraws of the menu no longer write `hidden`.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('.week-flag, #m-step1 .weekend-bonus, #m-account-nudge, #m-step1 > .open-match')) Object.defineProperty(el, 'hidden', { get: () => el.hasAttribute('hidden'), set() {} });
    const text = (selector: string, value: string) => { document.querySelector(selector)!.textContent = value; };
    text('#m-account-nudge', 'Keep your progress: create an account!');
    text('#m-step1 > .open-match [data-om-title]', 'Match in progress'); text('#m-step1 > .open-match [data-om-line]', 'Coconut Carl · Sets 1:1 · Points 14:13'); text('#m-step1 > .open-match [data-om-time]', 'Continue within 23 hours 59 minutes');
    text('#m-step1 > .open-match [data-om-continue]', 'Continue'); text('#m-step1 > .open-match [data-om-giveup]', 'Give up');
  });
}

/** Puts the things there, lets the layout settle and looks. */
async function look(page: Page, on: readonly string[], at: Record<string, string>): Promise<{ shown: string[]; covered: string[]; outside: string[]; unknown: string[]; clash: string[] }> {
  const open = await page.locator('#m-sub').isVisible();
  if (open !== on.includes('panel')) { await page.evaluate(id => { document.getElementById(id)!.click(); }, open ? 'm-sub-back' : 'm-playbig'); await expect(page.locator('#m-sub')).toBeVisible({ visible: !open }); }
  return page.evaluate(async ({ on, at, reach }) => {
    for (const [thing, selector] of [['medal', '#m-step1 .weekend-bonus'], ['hint', '#m-account-nudge'], ['openMatch', '#m-step1 > .open-match']] as const) document.querySelector(selector)!.toggleAttribute('hidden', !on.includes(thing));
    document.querySelectorAll('.week-flag[data-week]').forEach(flag => { flag.toggleAttribute('hidden', !on.includes('flag')); });
    const kept = window as unknown as { card?: Element }, card = kept.card ??= document.querySelector('.ra-line')!;
    if (on.includes('ratingCard')) document.querySelector('.home-quick')!.prepend(card); else card.remove();
    // The layout settles in a task after the observers, and the signpost can then change the row.
    for (let i = 0; i < 2; i++) await new Promise<void>(done => { requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => { done(); }), 30)); });

    const drawn = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
    const shown = Object.keys(at).filter(thing => [...document.querySelectorAll(at[thing]!)].some(el => drawn(el) && (thing !== 'hint' || drawn(el.firstElementChild!))));
    const buttons = [...document.querySelectorAll<HTMLElement>('#m-step1 button, #app-controls button, #m-purist, #m-sub button')].filter(el => drawn(el) && !el.closest('[inert]'));
    const name = (el: Element) => el.id || el.className || el.textContent!;
    const covered: string[] = [], outside: string[] = [];
    for (const el of buttons) {
      const r = el.getBoundingClientRect();
      if (r.left < -.5 || r.top < -.5 || r.right > innerWidth + .5 || r.bottom > innerHeight + .5) outside.push(name(el));
      // The figure is a large soft target under the others: its middle counts. Of every other button the middle and points near the edge, inside a round one.
      const xs = el.id === 'm-figure' ? [.5] : [.2, .5, .8], ys = el.id === 'm-figure' ? [.5] : [.2, .5, .8];
      for (const x of xs) for (const y of ys) {
        const top = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
        if (top && !el.contains(top) && top.closest('button, .ra-card, .open-match, .play-board')) { const line = `${name(el)} under ${name(top.closest('button') ?? top)}`; if (!covered.includes(line)) covered.push(line); }
      }
    }
    // #3308: the medal, its ribbon ends included, keeps off the widest outfit and the pencil, and stays in the window.
    const clash: string[] = [], medal = document.querySelector('.weekend-bonus')!;
    if (drawn(medal)) {
      // On an upright phone it keeps about its size and stays off the logo, its line, the flag and the row's icons.
      const size = medal.getBoundingClientRect();
      if (innerHeight > innerWidth && innerWidth <= 430 && size.width < 88) clash.push(`medal small: ${Math.round(size.width)}`);
      for (const other of document.querySelectorAll('#m-brand .logo .w, #m-brand .menu-subtitle, .week-flag, #app-controls button')) {
        if (!drawn(other)) continue;
        const range = document.createRange(); range.selectNodeContents(other);
        const o = other.matches('.menu-subtitle, .w') ? range.getBoundingClientRect() : other.getBoundingClientRect();
        if (o.left < size.right && size.left < o.right && o.top < size.bottom && size.top < o.bottom) clash.push(`medal on ${other.id || other.className}`);
      }
      const box = (el: Element) => el.getBoundingClientRect(), ribbon = box(medal.querySelector('.wk-ribbon')!), burst = box(medal.querySelector('.wk-burst')!);
      const end = 8.5 * ribbon.height / 24, parts = [burst, new DOMRect(ribbon.left - end, ribbon.top, ribbon.width + 2 * end, ribbon.height)];
      const figure = box(document.getElementById('m-figure')!), middle = (figure.left + figure.right) / 2, half = figure.width * reach;
      const wobble = new DOMRect(middle - half, figure.top, 2 * half, figure.height), pencil = box(document.querySelector('#m-figure>span')!);
      const meet = (a: DOMRect, b: DOMRect) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
      if (parts.some(part => meet(part, wobble))) clash.push('medal on wobble');
      if (parts.some(part => meet(part, pencil))) clash.push('medal on pencil');
      if (parts.some(part => part.left < -.5 || part.right > innerWidth + .5)) clash.push('medal out of the window');
    }
    // Every part of the home and of its row is in the table; popups and text for screen readers are no things.
    const unknown = [...document.querySelectorAll('#m-step1 > *, .home-quick > *')].filter(el => !el.matches('dialog, [role=dialog], .modal-pop, .sr-only') && !Object.values(at).some(selector => el.matches(selector))).map(name);
    return { shown, covered, outside, unknown, clash };
  }, { on, at, reach: HOME_FIGURE.reach / (2 * HOME_FIGURE.halfWidth) });
}

const AT = Object.fromEntries(Object.entries(HOME_THINGS).map(([thing, { at }]) => [thing, at]));
for (const shape of SHAPES) test.describe(shape.name, () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'the insets are set over CDP');
  test(`home things: nothing covers a button, ${shape.name} @desktop`, async ({ page }) => {
    test.setTimeout(120_000);
    await openHome(page, shape);
    const wrong: Record<string, unknown> = {};
    for (const on of COMBINATIONS) {
      const { shown, clash, ...rest } = await look(page, on, AT), sign = shown.includes('sign');
      const faults = { ...rest, clash: 'crowded' in shape ? clash.filter(c => c !== 'medal on wobble' && c !== 'medal on pencil') : clash };
      const there = (cause: string) => cause === 'sign' ? sign : (on as readonly string[]).includes(cause);
      const expected = [...on, 'figure', 'event'].filter(thing => ![...causes(thing as HomeThing, 'goes'), ...causes(thing as HomeThing, 'hides')].some(there) && !(['medal', 'ratingCard', 'event'].includes(thing) && there('panel')));
      const missing = expected.filter(thing => !shown.includes(thing)), extra = shown.filter(thing => [...TOGGLED, 'figure', 'event'].includes(thing as HomeThing) && !expected.includes(thing));
      const found = Object.fromEntries(Object.entries({ ...faults, missing, extra }).filter(([, list]) => list.length));
      if (Object.keys(found).length) wrong[on.join(' + ') || 'nothing'] = found;
    }
    expect(wrong).toEqual({});
  });
});

/** #3300: in the strip at the right of this window stand News and Watch. */
for (const lang of COMPLETE_LANGS) test(`home things: the rating card leaves the strip of the Duo front display free (${lang}) @desktop`, async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the insets are set over CDP');
  const shape = SHAPES.find(({ name }) => name === 'Duo home-screen app, front display')!;
  await openHome(page, shape, lang);
  const { covered } = await look(page, ['ratingCard'], AT);
  expect(covered).toEqual([]);
  const card = await page.evaluate(() => {
    const el = document.querySelector('.ra-card')!, { left, right } = el.getBoundingClientRect();
    return {
      left, right, lang: document.documentElement.lang,
      small: [...el.querySelectorAll('button')].filter(b => b.offsetWidth < 44 || b.offsetHeight < 44).map(b => b.id),
      cut: [...el.querySelectorAll<HTMLElement>('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map(e => e.id || e.className),
    };
  });
  await info.attach('card', { body: await page.screenshot(), contentType: 'image/png' });
  expect(card).toMatchObject({ lang, small: [], cut: [] });
  expect(card.left).toBeGreaterThanOrEqual(0);
  expect(card.right).toBeLessThanOrEqual(shape.width - shape.insets[1]);
});

import { expect, test, type Page } from '../support/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';
import { openCase } from './open-case';

// One size and place for cards, controls, badges and panels in all menus (#3078); the rules are in docs/ui-library.md, "Menu style".
const VIEWPORTS = [[1280, 800], [390, 844], [844, 390]] as const;
const RED_TEXT = 'rgb(168, 38, 21)', WHITE = 'rgb(255, 255, 255)';
type Shown = readonly [id: string, state: string];
const PANELS: readonly Shown[] = [
  ['settings-default', 'default'], ['profile-board', 'board-visible'], ['profile-settings', 'settings'], ['profile-new', 'draft'], ['friends', 'friends-list'], ['leaderboard', 'few'],
  ['replays-list', 'playable'], ['career-fresh', 'fresh'], ['tournament-setup', 'default'], ['team-setup', 'solo'], ['team-room', 'waiting'], ['team-room', 'joined'], ['cup-room-host', 'picked'], ['credits', 'default'], ['news-steps', 'default'], ['feedback-form', 'empty'], ['bonus-run-card', 'only-cards'],
];
const BOARDS: readonly Shown[] = [['pause-actions', 'give-up'], ['tournament-running', 'title'], ['cup-end', 'podium'], ['mode-select', 'tab-solo']];

/** Runs `check` at every size; the menu rescales a frame after a resize. */
async function everywhere(page: Page, check: (size: string) => Promise<void>): Promise<void> {
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    await check(`${width}x${height}`);
  }
}

/** Every fault of the open screen against the size rules, as readable lines. Lengths are before the menu's zoom. */
const faults = (page: Page) => page.evaluate(() => {
  const out: string[] = [], shown = (el: Element) => el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && el.getClientRects().length > 0;
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${[...el.classList].join('.')}`;
  const root = [...document.querySelectorAll('.cardwrap,.board,.play-board')].filter(shown);
  // A joined strip and a tab row count as one control; icon tabs of the categories and the small switches have their own sizes.
  for (const el of root.flatMap(r => [...r.querySelectorAll<HTMLElement>('.btn,.actions button:not(.strip-opt),select,input:not([type=range],[type=checkbox],[type=radio]),.dd-btn,.strip,.tabrow')])) {
    // Two heights of their own (#3253): a tab row with icons, and the main button and icon buttons of a footer, except on a low window.
    const foot = el.matches(':is(.cardwrap > .cv,.cardwrap > .cv > .ob-body,.board) > .actions .primary')
      || el.matches('#m-pause #p-resume,#m-pause .pause-icons .btn')   // the pause board has no footer (#3259): Continue and its icons keep the footer's size
      || el.matches(':is(.actions:has(.primary:not([hidden])),.board:has(> .board-foot > .primary:not([hidden])) > .board-foot-start) [data-foot-icon]');
    const height = el.matches('.tabrow-icons') ? 42 : foot && !matchMedia('(max-height:450px)').matches ? 48 : 40;
    if (shown(el) && !el.closest('.helppanel') && el.offsetHeight !== height) out.push(`${name(el)} is ${el.offsetHeight}px high, not ${height}`);
  }
  for (const el of root.flatMap(r => [...r.querySelectorAll<HTMLElement>('.menu-card,.stat,.award,.achr,.rp-card,.cup-place,.cup-pick,.open-match,.tm-plate,.br-card,.slot,.sc-card,.rating,.olcard')])) {
    if (!shown(el)) continue;
    const css = getComputedStyle(el), edge = /\) 0px [1-9]\d*px 0px 0px/.test(css.boxShadow);
    const opens = !!el.closest('button,a') || el.matches('#replays-list .rp-card:not([data-unplayable])') || !!el.querySelector('.live-pic') || el.matches('.rp-row[data-live]');
    if (css.borderTopLeftRadius !== '16px') out.push(`${name(el)} has ${css.borderTopLeftRadius} corners`);
    if (edge !== opens) out.push(`${name(el)} ${edge ? 'has a lower edge' : 'has no lower edge'}`);
  }
  for (const el of root.flatMap(r => [...r.querySelectorAll<HTMLElement>('.rule-pills .pill,.br-who,.lvbadge,.rk-rank,.cup-badge,.cup-live,.fr-mark,.rp-tag,.live-count,.tm-label,.inv-lock.buyable,.career-boss')])) {
    if (shown(el) && (el.offsetHeight !== 24 || getComputedStyle(el).fontSize !== '13px')) out.push(`badge ${name(el)} is ${el.offsetHeight}px / ${getComputedStyle(el).fontSize}`);
  }
  for (const el of root.flatMap(r => [...r.querySelectorAll<HTMLElement>('*')])) {
    if (!shown(el) || el.closest('svg') || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())) continue;
    const size = Math.round(parseFloat(getComputedStyle(el).fontSize) * 100) / 100;   // Safari reports 14.999999px
    if (size > 0 && size < 15 && ![12, 13, 14].includes(size)) out.push(`text ${name(el)} is ${size}px`);
  }
  return [...new Set(out)];
});

for (const [id, state] of [...PANELS, ...BOARDS]) test(`${id} ${state} keeps the sizes of controls, cards, badges and small text`, async ({ page }) => {
  await openVerifiedFrame(page, id, state, 'noon', { locale: 'de' });
  await everywhere(page, async size => { expect(await faults(page), size).toEqual([]); });
});

test('every menu panel opens at one height, without the logo', async ({ page }) => {
  const tops = new Map<string, Map<number, string[]>>();
  for (const [id, state] of PANELS) {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'de' });
    await everywhere(page, async size => {
      const { top, logo } = await page.evaluate(() => { const brand = document.querySelector('#m-brand');
        return { top: Math.round(document.querySelector('#cardwrap')!.getBoundingClientRect().top), logo: !!brand && brand.getClientRects().length > 0 && brand.checkVisibility({ checkVisibilityCSS: true }) }; });
      expect(logo, `${id} ${size}: logo`).toBe(false);
      // With the menu button in its corner the panel opens below it (base.css), so that case is a place of its own on a low screen.
      if (await page.locator('#app-controls #menubtn:not(.hidden)').count()) return;
      const row = tops.get(size) ?? new Map<number, string[]>();
      tops.set(size, row.set(top, [...row.get(top) ?? [], id]));
    });
  }
  for (const [size, row] of tops) expect([...row.entries()], size).toHaveLength(1);
});

for (const [id, state] of [['settings-default', 'default'], ['friends', 'friends-list'], ['goals-tabs', 'today'], ['watch-list', 'matches']] as const)
  test(`the panel of ${id} stays in place when its tab changes`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'de' });
    const tabs = page.locator('#cardwrap [role="tab"]').filter({ visible: true });
    const place = () => page.evaluate(() => { const box = document.querySelector('#cardwrap')!.getBoundingClientRect(); return [Math.round(box.top), Math.round(box.left)]; });
    await everywhere(page, async size => {
      const before = await place(), count = await tabs.count();
      expect(count, size).toBeGreaterThan(1);
      for (let i = 0; i < count; i++) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
        expect(await place(), `${size}: tab ${i + 1}`).toEqual(before);
      }
    });
  });

test('the pause stays clear of the menu button', async ({ page }) => {
  await openVerifiedFrame(page, 'pause-actions', 'give-up', 'noon', { locale: 'de' });
  await everywhere(page, async size => {
    const gap = await page.evaluate(() => document.querySelector('#m-pause .ptitle')!.getBoundingClientRect().top - document.querySelector('#menubtn')!.getBoundingClientRect().bottom);
    const beside = await page.evaluate(() => document.querySelector('#menubtn')!.getBoundingClientRect().left - document.querySelector('#m-pause .board')!.getBoundingClientRect().right);
    expect(Math.max(gap, beside), size).toBeGreaterThanOrEqual(0);
  });
});

for (const [id, state, selector] of [
  ['profile-settings', 'settings', '#pf-del'], ['profile-board', 'board-visible', '#account-del'],
  ['profile-board', 'board-visible', '#account-others'], ['replays-list', 'refused-notice', '.replay-delete'], ['cup-room-host', 'picked', '[data-act="ban"]'],
] as const) test(`${selector} of ${id} is a white button with red text`, async ({ page }) => {
  await openVerifiedFrame(page, id, state, 'noon', { locale: 'de' });
  const button = page.locator(selector).first();
  await expect(button).toHaveCSS('color', RED_TEXT);
  await expect(button).toHaveCSS('background-color', WHITE);
  await expect(button).toHaveCSS('background-image', 'none');
});

test('Give up on the pause is a quiet red link (#3259)', async ({ page }) => {
  await openVerifiedFrame(page, 'pause-actions', 'give-up', 'noon', { locale: 'de' });
  const link = page.locator('#p-main');
  await expect(link).toHaveCSS('color', RED_TEXT);
  await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(link).toHaveCSS('text-decoration-line', 'underline');
});

for (const [id, state, selector] of [['pause-give-up', 'confirm', '[data-om-yes]'], ['friends', 'remove-confirm', '[data-act="remove-go"]']] as const)
  test(`the confirming button of ${id} is filled red`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'de' });
    await expect(page.locator(selector).first()).toHaveCSS('background-image', /rgb\(211, 67, 48\)/);
    await expect(page.locator(selector).first()).toHaveCSS('color', WHITE);
  });

for (const locale of LANGS) test(`wardrobe names have one size, two lines and fit their price (${locale})`, async ({ page }) => {
  await openCase(page, 'wardrobe-categories', { frame: true, query: `&locale=${locale}&verify=off` });
  for (const [width, height] of [...VIEWPORTS, [360, 800]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    const chips = await page.locator('#inv-cats [data-chip]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
    for (const chip of chips) {
      const found = await page.evaluate(async key => {
        document.querySelector<HTMLElement>(`#inv-cats [data-chip="${key}"]`)!.click();
        await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); });
        // Places where a line ends inside a word although the text has no hyphen or hyphenation point there.
        const splits = (el: HTMLElement): string => {
          const text = el.firstChild as Text, out: string[] = [], letter = document.createRange();
          let last: number | null = null;
          for (let i = 0; i < text.data.length; i++) {
            if (/[\s\u00ad]/.test(text.data[i]!)) continue;
            letter.setStart(text, i); letter.setEnd(text, i + 1);
            const top = [...letter.getClientRects()].at(-1)!.top;
            if (last !== null && top - last > 4 && !/[\s\u00ad-]/.test(text.data[i - 1]!)) out.push(`${text.data.slice(0, i)}/${text.data.slice(i)}`);
            last = top;
          }
          return out.join();
        };
        // The browser draws the hyphen of `hyphens: auto` itself. Such a break stays when a word may no longer split at any letter.
        const bare = (el: HTMLElement): string | false => {
          const before = splits(el);
          if (!before) return false;
          el.style.overflowWrap = 'normal';
          const after = splits(el);
          el.style.overflowWrap = '';
          return after !== before && `no hyphen at ${before}`;
        };
        return [...document.querySelectorAll<HTMLElement>('#inv-grid .inv-tile')].flatMap(tile => {
          const b = tile.querySelector<HTMLElement>('.cosmetic-name > b'), price = tile.querySelector<HTMLElement>('.inv-lock');
          if (!b || !tile.getClientRects().length) return [];
          const css = getComputedStyle(b), lines = Math.round(b.offsetHeight / parseFloat(css.lineHeight)), t = tile.getBoundingClientRect();
          const inside = (el: Element) => { const r = el.getBoundingClientRect(); return r.left >= t.left && r.right <= t.right + .5 && r.bottom <= t.bottom + .5; };
          return [css.fontSize !== '12px' && `size ${css.fontSize}`, lines > 2 && `${lines} lines`, (b.scrollWidth > b.clientWidth + 1 || !inside(b)) && 'cut', bare(b), price && !inside(price) && 'price outside']
            .filter(Boolean).map(fault => `${b.textContent}: ${fault}`);
        });
      }, chip);
      expect(found, `${chip} ${width}x${height}`).toEqual([]);
    }
  }
});

for (const locale of LANGS) test(`the badges of a tournament room show their whole text (${locale})`, async ({ page }) => {
  await openVerifiedFrame(page, 'cup-room-host', 'away', 'noon', { locale });
  for (const [width, height] of [...VIEWPORTS, [360, 740]] as const) {
    await page.setViewportSize({ width, height });
    const badges = await page.locator('.cup-badge:visible').evaluateAll(els => els.map(el => {
      const text = document.createRange(), box = el.getBoundingClientRect(), tile = el.closest('.cup-place')!.getBoundingClientRect();
      text.selectNodeContents(el);
      const t = text.getBoundingClientRect();
      return { name: el.textContent, whole: t.left >= box.left && t.right <= box.right && t.top >= box.top - 1 && t.bottom <= box.bottom + 1 && box.left >= tile.left && box.right <= tile.right && box.bottom <= tile.bottom };
    }));
    expect(badges.length, `${width}x${height}`).toBeGreaterThan(1);
    expect(badges.filter(b => !b.whole), `${width}x${height}`).toEqual([]);
  }
});

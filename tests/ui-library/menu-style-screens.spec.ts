import { expect, test, type Page } from '../support/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

// The menu style on the screens after Settings, Match Setup and My profile (#3077); the rules are in docs/ui-library.md.
const BLUE = 'rgb(39, 117, 214)', INK = 'rgb(29, 35, 64)';
const VIEWPORTS = [[1280, 800], [390, 844], [844, 390], [320, 568]] as const;
const open = (page: Page, id: string, state: string, locale = 'de') => openVerifiedFrame(page, id, state, 'noon', { locale });
/** Runs `check` at every size; the menu rescales a frame after a resize. */
async function everywhere(page: Page, check: (size: string) => Promise<void>): Promise<void> {
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    await check(`${width}x${height}`);
  }
}

test('the chosen visibility of the account is a blue part of a joined strip', async ({ page }) => {
  await open(page, 'profile-board', 'board-visible');
  await everywhere(page, async size => {
    const strip = page.locator('#account-vis.strip');
    expect(await strip.locator('.strip-opt').count(), size).toBe(3);
    await expect(strip.locator('[aria-pressed=true]'), size).toHaveCSS('background-color', BLUE);
    expect(await strip.evaluate(el => el.scrollWidth - el.clientWidth), size).toBe(0);
  });
});

for (const [id, state, host] of [['profile-board', 'board-visible', '#account-vis'], ['onboarding', 'default', '#ob-dev']] as const) test(`no word breaks inside the strip ${host} on a phone`, async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });
  await open(page, id, state);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    const strip = page.locator(`${host}.strip`);
    expect(await strip.locator('.strip-opt').count()).toBe(3);
    // One word per option: its text takes one line, and nothing leaves the option or the strip.
    expect(await strip.evaluate(el => [...el.querySelectorAll('.strip-opt')].filter(option => {
      const walker = document.createTreeWalker(option, NodeFilter.SHOW_TEXT); let lines = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent!.trim()) { const range = document.createRange(); range.selectNodeContents(node); lines = Math.max(lines, new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size); }
      return lines !== 1 || option.scrollWidth > option.clientWidth;
    }).map(option => option.textContent)), `${width}`).toEqual([]);
    expect(await strip.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await strip.evaluate((el: HTMLElement) => el.offsetHeight), `${width}`).toBe(40);
  }
  await page.close();
});

test('the chosen Bonus Run card is blue and its text stays readable', async ({ page }) => {
  await open(page, 'bonus-run-card', 'chosen');
  const card = page.locator('.br-card[aria-pressed=true]');
  await everywhere(page, async size => {
    await expect(card, size).toHaveCSS('background-color', BLUE);
    await expect(card.locator('.br-words > span').last(), size).toHaveCSS('color', 'rgb(255, 255, 255)');
  });
});

for (const [id, state, root, count] of [
  ['profile-board', 'board-visible', '#account-shown', 1], ['online-lobby-spectators', 'spectators-friends', '#m-online', 3], ['tournament-setup', 'default', '#m-tour', 2],
  ['tournament-running', 'title', '#tour', 2], ['tournament-finished', 'finished', '#tour', 2], ['cup-end', 'podium', '#m-cup', 3],
] as const) test(`the section headings of ${id} are plain dark comic text`, async ({ page }) => {
  await open(page, id, state);
  await everywhere(page, async size => {
    const heads = await page.locator(`${root} .section-head`).evaluateAll(all => all.map(el => {
      const css = getComputedStyle(el);
      return [css.color, css.fontFamily.includes('Luckiest'), css.webkitTextStrokeWidth, css.textShadow, css.backgroundColor, css.borderTopWidth, el.scrollWidth <= el.clientWidth].join(' ');
    }));
    expect(heads, size).toEqual(Array.from({ length: count }, () => `${INK} true 0px none rgba(0, 0, 0, 0) 0px true`));
    await expect(page.locator(`${root} .label`), size).toHaveCount(0);
  });
});

for (const locale of LANGS) for (const state of ['affordable', 'unaffordable'] as const) test(`Buy is right of Cancel and Cancel is an ordinary button in the wardrobe (${state}, ${locale})`, async ({ page }) => {
  await open(page, 'wardrobe-preview-purchase', state, locale);
  await everywhere(page, async size => {
    const facts = await page.evaluate(() => {
      const buy = document.getElementById('inv-buy')!, cancel = document.getElementById('inv-no')!, a = cancel.getBoundingClientRect(), b = buy.getBoundingClientRect(), css = getComputedStyle(cancel), main = getComputedStyle(buy);
      return {
        order: a.right <= b.left, line: Math.abs(a.top - b.top) < 1, dom: !!(cancel.compareDocumentPosition(buy) & Node.DOCUMENT_POSITION_FOLLOWING), visible: a.left >= 0 && b.right <= innerWidth, cut: [buy, cancel].some(el => el.scrollWidth > el.clientWidth + 1),
        // Cancel is an icon since #3262, so it has no text size to compare.
        same: (['borderTopWidth', 'boxShadow', 'height'] as const).filter(key => css[key] !== main[key]), fill: css.backgroundColor,
      };
    });
    expect(facts, size).toEqual({ order: true, line: true, dom: true, visible: true, cut: false, same: [], fill: 'rgb(255, 255, 255)' });
  });
});

for (const [id, state, button] of [['pause-actions', 'resume', '#p-resume'], ['tournament-setup', 'default', '#t-start'], ['tournament-running', 'start', '#t-go'], ['tournament-finished', 'again', '#t-go'], ['bonus-run-card', 'start', '#br-go']] as const) {
  test(`the main button ${button} of ${id} (${state}) has normal text and the normal size`, async ({ page }) => {
    await open(page, id, state);
    await everywhere(page, async size => {
      const [font, height] = await page.locator(button).evaluate((el: HTMLElement) => [Math.round(parseFloat(getComputedStyle(el).fontSize) * 100) / 100, el.offsetHeight] as const);
      // The pause card's "Continue" is the one large button of the small board (#3259): 22px display type, same heights.
      expect(font, size).toBe(button === '#p-resume' ? 22 : 15);   // Safari reports 14.999999px
      if (size === '320x568') expect(height, size).toBeGreaterThanOrEqual(48);   // a long text may take two lines there
      else expect(height, size).toBe(size === '844x390' ? 40 : 48);   // the footer's main button (#3253), flat on a low window
    });
  });
}

for (const [id, state, hosts] of [['online-lobby-spectators', 'spectators-friends', ['#ol-spectators']], ['cup-new', 'form', ['#cup-open', '#cup-places']]] as const) {
  for (const locale of ['de', 'fr', 'pl', 'tr']) test(`a choice of two or three options in ${id} is a joined strip in a card row (${locale})`, async ({ page }) => {
    await open(page, id, state, locale);
    await everywhere(page, async size => {
      for (const host of hosts) {
        const facts = await page.locator(host).evaluate(el => {
          const card = el.closest('.menu-card'), r = el.getBoundingClientRect(), c = card?.getBoundingClientRect();
          return { strip: el.classList.contains('strip'), height: (el as HTMLElement).offsetHeight, inside: !!c && r.left >= c.left && r.right <= c.right && r.bottom <= c.bottom, cut: el.scrollWidth - el.clientWidth > 1, on: getComputedStyle(el.querySelector('[aria-pressed=true]') ?? el).backgroundColor };
        });
        expect(facts, `${size} ${host}`).toEqual({ strip: true, height: 40, inside: true, cut: false, on: BLUE });
      }
    });
  });
}

// The sizes differ on purpose (#3224): a quest has room for a large reward, an achievement line carries a small one.
test('quests and achievements show the same coin, first and then the number', async ({ page }) => {
  const reward = (host: string) => page.locator(host).first().evaluate(el => {
    const coin = el.querySelector('svg')!, amount = el.querySelector('[aria-hidden=true]:not(svg)')!, r = coin.getBoundingClientRect();
    return { drawing: coin.innerHTML, color: getComputedStyle(coin).color, first: r.right <= amount.getBoundingClientRect().left + 0.5, amount: /^\+\d+$/.test(amount.textContent!) };
  });
  await open(page, 'goals-tabs', 'today');
  const quest = await reward('.quest-gold');
  expect(quest).toMatchObject({ first: true, amount: true, color: INK });
  await open(page, 'goals-tabs', 'achievements');
  expect(await reward('.ach-gold')).toEqual(quest);
});

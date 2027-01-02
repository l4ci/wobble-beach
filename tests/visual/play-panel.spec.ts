import { EVENT_CONTROL, clickTile, showTile } from '../support/play-panel';
import { focusMark } from '../support/focus-mark';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { allowLocalModes, openPlay, openSetup, settleHome } from './menu-entry';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

/** The built app with a player whose last match had `last` as its tile; `now` names another day than the test day. */
async function boot(page: Page, last: string | null = 'bot', { lang = 'en', hash = '', preset = PRESETS.player, now = '' } = {}): Promise<void> {
  if (now) await page.clock.setFixedTime(Date.parse(now));
  await seedPage(page, { preset }, last => {
    const st = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...st, lastPlayedMode: last ? 'bot' : null, lastPlayTile: last ?? undefined, playCounts: last ? { bot: 5 } : {} }));
  }, last);
  await page.goto(`/dist/${lang}/index.html${hash}`);
  if (!hash) await settleHome(page);
}
/** A press on PLAY sooner than this after the one before belongs to it (main-menu.ts). */
const DOUBLE_PRESS = 600;
const panel = (page: Page) => page.locator('#m-sub');
const tab = (page: Page, id: 'online' | 'solo' | 'two' | 'playtest') => page.locator(`#play-tab-${id}`);
const chosen = (page: Page) => page.locator('#m-sub [aria-current="true"]');

test('#3084 AC-1/AC-12: PLAY opens the panel above the bar; the bar stays, the signpost, the quick row and the logo go @desktop @mobile', async ({ page }) => {
  await boot(page);
  await expect(page.locator('.home-quick')).toBeVisible();
  await openPlay(page);
  await finishAnimations(page);
  await expect(page.locator('#m-playbig')).toHaveAttribute('aria-expanded', 'true');
  for (const id of ['.home-quick', '#m-brand', '#m-event', '#m-sign']) await expect(page.locator(id)).not.toBeVisible();
  const facts = await page.evaluate(() => {
    const board = document.querySelector('.play-board')!.getBoundingClientRect(), bar = document.querySelector('.home-nav')!.getBoundingClientRect();
    const hit = (id: string) => { const b = document.querySelector(id)!, r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
    return { above: board.bottom <= bar.top, inside: board.left >= 0 && board.right <= innerWidth && board.top >= 0, play: hit('#m-playbig'), wardrobe: hit('#m-inv1') };
  });
  expect(facts).toEqual({ above: true, inside: true, play: true, wardrobe: true });
  await expect(page.locator('#m-sub :is(h1, h2, h3):not(.empty-title)')).toHaveCount(0);
  await page.click('#m-inv1');
  await expect(page.locator('#m-inventory')).toBeVisible();
});

test('#3084 AC-5: the panel opens on the tab of the last mode; a player without a match finds Career @desktop', async ({ page }) => {
  await boot(page, 'tournament');
  await openPlay(page);
  await expect(tab(page, 'two')).toHaveAttribute('aria-selected', 'true');
  await expect(chosen(page)).toHaveAttribute('data-mode', 'tournament');
  await boot(page, null, { hash: '#/play' });
  await page.reload();
  await expect(panel(page)).toBeVisible();
  await expect(tab(page, 'solo')).toHaveAttribute('aria-selected', 'true');
  await expect(chosen(page)).toHaveAttribute('id', 'mode-career');
});

test('#3084 AC-8: PLAY, the close button, Escape, Back and a tap beside the panel close it, with the focus on PLAY @desktop @mobile', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  const ways: [string, () => Promise<unknown>][] = [
    ['PLAY', async () => { await page.waitForTimeout(DOUBLE_PRESS); await page.click('#m-playbig'); await page.waitForTimeout(DOUBLE_PRESS); }], ['close button', () => page.click('#m-sub-back')], ['Escape', () => page.keyboard.press('Escape')],
    ['Back', () => page.goBack()], ['tap beside', () => page.mouse.click(page.viewportSize()!.width / 2, 80)],
  ];
  for (const [name, close] of ways) {
    if (await panel(page).isHidden()) await page.click('#m-playbig');
    await expect(panel(page), name).toBeVisible();
    await finishAnimations(page);
    await close();
    await expect(panel(page), name).toBeHidden();
    await expect(page.locator('#m-step1'), name).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-playbig'), name).toBeFocused();
    await expect(page.locator('#m-playbig'), name).toHaveAttribute('aria-expanded', 'false');
  }
  // Five visits leave no entry behind: Forward opens the panel, one Back closes it.
  await page.goForward();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toBeHidden();
});

test('#3130: a double press on PLAY is one press, and a held Enter too @desktop @mobile', async ({ page, hasTouch }) => {
  await boot(page);
  const play = page.locator('#m-playbig'), box = (await play.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  const twice = async () => { if (hasTouch) { await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y); } else await page.mouse.dblclick(x, y); };
  await twice();
  await expect(panel(page)).toBeVisible();
  await expect(play).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(DOUBLE_PRESS);
  await twice();
  await expect(panel(page)).toBeHidden();
  await expect(play).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(DOUBLE_PRESS);
  await play.focus();
  await page.keyboard.down('Enter');
  await expect(chosen(page)).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.down('Enter');   // the key is still held when the focus stands on the yellow tile
  await page.keyboard.up('Enter');
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(panel(page)).toBeVisible();
  await expect(chosen(page)).toBeFocused();
});

for (const [name, opener, popup, now] of [
  ['weekly event', EVENT_CONTROL, '#weekly-event-details', ''],
  ['profile menu', '#m-profile1', '#m-profiles', ''],
  ['weekend medal', '#m-step1 .weekend-bonus', '#m-step1-weekend-details', '2026-11-21T12:00:00Z'],
] as const) test(`#3130: the ${name} of the home screen closes when Forward opens the panel @desktop @mobile`, async ({ page }) => {
  await boot(page, 'bot', { preset: PRESETS.playerSignpost, now });
  await openPlay(page);
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  await page.click(opener);
  await expect(page.locator(popup)).toBeVisible();
  await page.goForward();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator(popup)).toBeHidden();
  await expect(page.locator('.home-quick')).toHaveJSProperty('inert', true);
  await page.click('#play-tab-two');
  await expect(tab(page, 'two')).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(DOUBLE_PRESS);
  await page.click('#m-playbig');
  await expect(panel(page)).toBeHidden();
});

test('#3084 AC-9: Back from a setup, a lobby and a search opens the panel on the same tab and mode @desktop @mobile', async ({ page }) => {
  await page.routeWebSocket(/.*/, () => {});   // the search stays open
  await boot(page);
  await allowLocalModes(page);
  await openPlay(page);
  for (const [tile, screen, back, id] of [['.modebtn[data-mode="tournament"]', '#m-tour', '#t-back', 'two'], ['#oc-friend', '#m-online', '#ol-back', 'online'], ['.modebtn[data-mode="bots"]', '#m-step2', '#m-back', 'solo'], ['#mode-career', '#m-career', '#career-back', 'solo'], ['#oc-quick', '#m-online-status', '#os-back', 'online']] as const) {
    await clickTile(page, tile);
    await expect(page.locator(screen)).toBeVisible();
    await page.click(back);
    await expect(panel(page), tile).toBeVisible();
    await expect(tab(page, id), tile).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(`#m-sub [role="tabpanel"] ${tile}`), tile).toHaveAttribute('aria-current', 'true');
  }
});

test('#3084 AC-9: the browser\'s Back from a setup opens the panel on its tab, also after an address opened the setup @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await expect(page.locator('#m-tour')).toBeVisible();
  await page.goBack();
  await expect(tab(page, 'two')).toHaveAttribute('aria-selected', 'true');
  await expect(chosen(page)).toHaveAttribute('data-mode', 'tournament');
});

for (const hash of ['#/play', '#/play/ranked']) test(`#3084 AC-10: the address ${hash} opens the panel over the home screen @desktop`, async ({ page }) => {
  await boot(page, 'bot', { hash });
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-playbig')).toHaveAttribute('aria-expanded', 'true');
  await page.click('#m-playbig');
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('.home-quick')).toBeVisible();
  // No entry lies before an address: each other way closes the panel too.
  for (const close of [() => page.keyboard.press('Escape'), () => page.mouse.click(640, 80), () => page.click('#m-sub-back')]) {
    await page.goto(`/dist/en/index.html${hash}`); await page.reload();
    await expect(panel(page)).toBeVisible();
    await finishAnimations(page);
    await close();
    await expect(panel(page)).toBeHidden();
  }
});

test('#3084 AC-11: the event button opens the details on the home screen; the panel has no entry of it @desktop @mobile', async ({ page }) => {
  await boot(page, 'bot', { preset: PRESETS.playerSignpost });
  await page.click(EVENT_CONTROL);
  await expect(page.locator('#weekly-event-details')).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator(EVENT_CONTROL)).toBeFocused();
  await openPlay(page);
  await expect(page.locator('#m-sub [data-event-name], #weekly-event-toggle')).toHaveCount(0);
});

// AC-6 and AC-13: one height, the rows, no name cut or broken in a word, 44 px targets; in every language and on every device shape.
for (const [name, width, height, rows] of [['desktop', 1280, 800, 1], ['phone', 390, 844, 2], ['small phone', 320, 568, 2], ['landscape', 844, 390, 1], ['small landscape', 667, 375, 1], ['low landscape', 640, 360, 1], ['lowest landscape', 568, 320, 1]] as const) {
  test(`#3084 AC-6/AC-13: same height in every tab, ${rows} row(s), names whole in 8 languages on a ${name} ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const lang of ['en', 'de', 'es', 'fr', 'it', 'pl', 'da', 'tr']) {
      await boot(page, 'bot', { lang, hash: '#/play' });
      await expect(panel(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await finishAnimations(page);
      const heights: number[] = [];
      for (const id of ['online', 'solo', 'two', 'playtest'] as const) {
        await tab(page, id).click();
        const facts = await panel(page).evaluate(root => {
          const tiles = [...root.querySelectorAll<HTMLElement>('.play-tiles:not([hidden]) .modebtn:not([hidden])')], range = document.createRange();
          const broken = (e: HTMLElement) => [...e.textContent!.matchAll(/[^\s-]+/g)].some(m => { const text = document.createTreeWalker(e, NodeFilter.SHOW_TEXT).nextNode()!; range.setStart(text, m.index); range.setEnd(text, m.index + m[0].length); return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1; });
          const names = [...tiles.map(t => t.querySelector<HTMLElement>('.mode-name')!), ...root.querySelectorAll<HTMLElement>('#play-tabs button')];
          const board = root.querySelector('.play-board')!.getBoundingClientRect();
          return { height: Math.round(board.height), inside: board.top >= 0 && board.bottom <= innerHeight && board.left >= 0 && board.right <= innerWidth, rows: new Set(tiles.map(t => Math.round(t.getBoundingClientRect().top))).size,
            cut: names.filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 || broken(e)).map(e => e.textContent),
            small: [...tiles].filter(t => { const r = t.getBoundingClientRect(); return Math.min(r.width, r.height) < 44; }).length };
        });
        heights.push(facts.height);
        expect({ cut: facts.cut, small: facts.small, inside: facts.inside }, `${lang} ${id}`).toEqual({ cut: [], small: 0, inside: true });
        if (id === 'solo') expect(facts.rows, lang).toBe(rows);
      }
      expect(new Set(heights).size, `${lang}: ${heights.join(', ')}`).toBe(1);
    }
  });
}

test('#3084 AC-13: Enter on PLAY puts the focus on the yellow tile with a visible mark; Tab goes on inside the panel @desktop', async ({ page, browserName }) => {
  await boot(page);
  await page.locator('#m-playbig').focus();
  await page.keyboard.press('Enter');
  const bot = await showTile(page, '.modebtn[data-mode="bot"]');
  await expect(bot).toBeFocused();
  expect(await focusMark(bot)).toBeTruthy();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator('#mode-career')).toBeFocused();
});

test('#3000: the 2v2 tile of the tab Local starts a match of one person and three bots, and the panel opens on it again @desktop @mobile', async ({ page }) => {
  await boot(page);
  await allowLocalModes(page);
  await openPlay(page);
  await clickTile(page, '#mode-team');
  await expect(page.locator('#m-team')).toBeVisible();
  await expect(page.locator('.tm-place.bot')).toHaveCount(3);
  await page.locator('#tm-back').click();
  await expect(tab(page, 'two')).toHaveAttribute('aria-selected', 'true');
  await expect(chosen(page)).toHaveAttribute('id', 'mode-team');
  await page.locator('#mode-team').click();
  await page.locator('#tm-go').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).lastPlayTile)).toBe('2v2');
});

test('#3000: the 2v2 tile of the tab Solo opens on one person and three bots, whatever stood there before, and the panel opens on it again @desktop @mobile', async ({ page }) => {
  await boot(page);
  await allowLocalModes(page);
  await openPlay(page);
  await clickTile(page, '#mode-team');
  if (await page.evaluate(() => matchMedia('(any-pointer: fine)').matches)) {
    await page.locator('.tm-place.bot').first().click();   // a second person from an earlier line-up
    await page.locator('#tm-opts .chip', { hasText: 'WASD' }).click();
    await expect(page.locator('.tm-place.bot')).toHaveCount(2);
  }
  await page.locator('#tm-back').click();
  await clickTile(page, '#mode-team-solo');
  await expect(page.locator('.tm-place.me')).toHaveCount(1);
  await expect(page.locator('.tm-place.bot')).toHaveCount(3);
  await page.locator('#tm-go').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).lastPlayTile)).toBe('2v2-solo');
  await page.locator('#menubtn').click();
  await page.locator('#p-main').click();
  await expect(page.locator('#m-team')).toBeVisible();
  await page.locator('#tm-back').click();
  await expect(tab(page, 'solo')).toHaveAttribute('aria-selected', 'true');
  await expect(chosen(page)).toHaveAttribute('id', 'mode-team-solo');
});

test('#3329: a phone shows one message in the Local tab, and a controller or a keyboard brings the tiles at once @mobile', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await page.click('#play-tab-two');
  const tiles = page.locator('#mg-local > .modebtn:visible'), message = page.locator('#play-two-empty');
  await expect(message.locator('.empty-title')).toBeVisible();
  await expect(tiles).toHaveCount(0);
  const pad = (connected: boolean) => page.evaluate(on => {
    navigator.getGamepads = () => on ? [{ connected: true, index: 0, id: 'pad', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), timestamp: 0 } as unknown as Gamepad] : [];
    window.dispatchEvent(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'));
  }, connected);
  await pad(true);
  await expect(tiles).toHaveCount(3);
  await expect(message).toBeHidden();
  await page.locator('.modebtn[data-mode="2p"]').focus();
  await pad(false);
  await expect(message).toBeVisible();
  await expect(tab(page, 'two')).toBeFocused();
  await page.keyboard.press('a');
  await expect(tiles).toHaveCount(3);
});

// The first key of the session (#3349): every step before it is a click. Only letters, digits, arrows and Space show a keyboard.
async function focusedChoice(page: Page) {
  await boot(page);
  await openSetup(page, 'bot');
  const choice = page.locator('#c-diff button[aria-pressed=false]').first();
  const label = (await choice.textContent())!;
  await choice.focus();
  await expect(choice).toBeFocused();
  return { label, pressed: page.locator('#c-diff [aria-pressed=true]') };
}

for (const key of ['Space', 'Enter']) test(`#3349: the first key press, ${key} on a focused choice, takes it @desktop @mobile`, async ({ page }) => {
  const { label, pressed } = await focusedChoice(page);
  await page.keyboard.press(key);
  await expect(pressed).toHaveText(label);
});

test('#3349: the first key press, an arrow, moves the focus; a phone then shows the local modes @desktop @mobile', async ({ page }) => {
  const { label } = await focusedChoice(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#c-diff button:focus')).toBeVisible();
  await expect(page.locator('#c-diff button:focus')).not.toHaveText(label);
  await page.click('#m-back');   // back to the play screen
  await page.click('#play-tab-two');
  await expect(page.locator('#mg-local > .modebtn:visible')).toHaveCount(3);
});

test('#3349: a phone opens the local modes after the first key, Space on their tab, and keeps the focus there @mobile', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await tab(page, 'two').focus();
  await page.keyboard.press('Space');
  await expect(tab(page, 'two')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#mg-local > .modebtn:visible')).toHaveCount(3);
  await expect(tab(page, 'two')).toBeFocused();
});

test('#3349: on a computer the first key draws no panel again @desktop', async ({ page }) => {
  await boot(page);
  await openSetup(page, 'bot');
  const choice = (await page.locator('#c-diff button').first().elementHandle())!;
  await page.keyboard.press('a');
  await page.evaluate(() => new Promise(done => setTimeout(done)));
  expect(await choice.evaluate(el => el.isConnected)).toBe(true);
});

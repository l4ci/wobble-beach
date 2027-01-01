import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS, waitForStable } from './wait-for-state';
import { openPlay, settleHome, openSetup } from './menu-entry';
import { focusMark } from '../support/focus-mark';
import { installMenuPad, type MenuPad } from '../support/menu-pad';

async function boot(page: Page, preset = PRESETS.player): Promise<MenuPad> {
  await seedPage(page, { preset });
  const pad = await installMenuPad(page);
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  // The menu intro animates the controls for about half a second. Arrow navigation picks by geometry, so a press during it can land elsewhere than the same press after it.
  await waitForStable(page, () => [...document.querySelectorAll('#menu button')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join('|'), 'menu layout');
  return pad;
}
/** Setup: put the focus on Play and prove it landed. The focus call alone does not prove that the focus landed. */
async function focusPlay(page: Page) {
  const play = page.locator('#m-playbig');
  await expect(async () => { await play.focus(); await expect(play).toBeFocused({ timeout: 1000 }); }).toPass({ timeout: BOOT_TIMEOUT_MS });
}

test('B in settings returns to the main menu @desktop', async ({ page }) => {
  const pad = await boot(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toBeVisible();
  await pad.tap(1);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-playbig')).toBeVisible();
  await expect(page.locator('#settings-button')).toBeFocused();
  expect(await focusMark(page.locator('#settings-button'))).toBe('edge');
});

test('zoom bar (#1559): pad left/right step the slider, B cancels back to Settings without saving @desktop', async ({ page }) => {
  const pad = await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await page.click('#settings-zoom');
  const slider = page.locator('#zoom-slider');
  await expect(slider).toBeFocused();
  await pad.tap(14);
  await pad.tap(14);
  await expect(slider).toHaveValue('0.98');
  await pad.tap(15);
  await expect(slider).toHaveValue('0.99');
  await expect(slider).toBeFocused();
  await pad.tap(1);
  await expect(page.locator('#m-zoom')).toBeHidden();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-zoom')).toBeFocused();
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as { viewZoom?: number }).viewZoom)).toBeUndefined();
});

for (const origin of ['menu', 'pause'] as const) for (const end of ['cancel', 'save'] as const) test(`zoom bar (#1559) from the ${origin}: after ${end}, pad B leaves Settings @desktop`, async ({ page }) => {
  const pad = await boot(page);
  if (origin === 'pause') {
    await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
    await page.click('#menubtn'); await page.click('#p-settings');
  } else await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await page.click('#settings-zoom');
  await expect(page.locator('#zoom-slider')).toBeFocused();
  await pad.tap(14);
  if (end === 'save') await page.click('#zoom-save'); else await pad.tap(1);
  await expect(page.locator('#m-settings')).toBeVisible();
  await pad.tap(1);
  await expect(page.locator('#m-settings')).toBeHidden();
  if (origin === 'menu') { await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false); return; }
  await expect(page.locator('#m-pause')).toBeVisible();
  await page.click('#p-resume');
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
});

test('pad directions match arrows and pointer input hides the focus ring @desktop', async ({ page }) => {
  const pad = await boot(page);
  for (const [code, button] of [['ArrowDown', 13], ['ArrowUp', 12], ['ArrowLeft', 14], ['ArrowRight', 15]] as const) {
    await focusPlay(page);
    await page.keyboard.press(code);
    const expected = await page.evaluate(() => document.activeElement?.id);
    await focusPlay(page);
    await pad.tap(button);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(expected);
  }
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await page.click('#settings-button');
  await expect(page.locator('#menu')).not.toHaveClass(/\bkb\b/);
  await pad.tap(1);
  await page.locator('#m-playbig').focus();
  await pad.set([], [0, 1]);
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await expect(page.locator('#m-playbig')).not.toBeFocused();
  await pad.set([]);
});

// #2717: the menu repeats a held direction after 350 ms of performance.now(). A tap must stay one move even when its hold takes longer, as on a slow frame.
test('a pad tap moves the focus once even when the hold outlasts the repeat delay @desktop', async ({ page }) => {
  const pad = await boot(page);
  const focused = () => page.evaluate(() => document.activeElement?.id);
  await focusPlay(page);
  await page.keyboard.press('ArrowRight');
  const once = await focused();
  await page.keyboard.press('ArrowRight');
  expect(await focused()).not.toBe(once);   // a second move would land elsewhere, so the check below can see one
  await focusPlay(page);
  await pad.tap(15, { holdMs: 500 });
  expect(await focused()).toBe(once);
});

test('A activates the focus once while held @desktop', async ({ page }) => {
  const pad = await boot(page);
  await page.locator('#m-playbig').focus();
  await pad.set([0]);
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-sub :focus')).toHaveCount(1);
  await pad.set([0]);
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-step2')).toBeHidden();
  await pad.set([]);
});

test('Start pauses and resumes without held A activating the pause menu @desktop', async ({ page }) => {
  const pad = await boot(page);
  await settleHome(page);
  await openSetup(page);
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
  await pad.set([0, 9]);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await expect(page.locator('#p-resume')).toBeFocused();
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await pad.set([0, 9]);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await pad.set([]);
  await pad.tap(9);
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
});

for (const cause of ['pointer lock loss', 'pad disconnect'] as const) {
  test(`${cause} keeps pointer pause focus behavior @desktop`, async ({ page }) => {
    const pad = await boot(page);
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await page.locator('#c-devs').getByRole('button', { name: cause === 'pad disconnect' ? /Gamepad/ : /Maus|Mouse/ }).click();
    await page.click('#m-settings-back');
    await openSetup(page);
    await page.click('#m-play');
    await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
    if (cause === 'pad disconnect') await pad.disconnect();
    // Exercise the browser's loss handler without depending on native lock
    // support (WebKit) or an Escape key that would also pause via keyboard.
    else await page.evaluate(() => document.dispatchEvent(new Event('pointerlockchange')));
    await expect(page.locator('#p-resume')).toBeVisible();
    // kbRefocus is delayed by 30 ms; observe its effect as well as the pause.
    await page.waitForTimeout(100);   // negative: no refocus may follow the pause, so the elapsed time is the assertion
    await expect(page.locator('#menu')).not.toHaveClass(/\bkb\b/);
    await expect(page.locator('#p-resume')).not.toBeFocused();
  });
}

test('the tournament overlay receives pad focus and activation @desktop', async ({ page }) => {
  const pad = await boot(page);
  // The tournament quick button left the home (#1126): the play screen holds the mode card.
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await page.click('#t-add');
  await page.click('#t-start');
  await expect(page.locator('#t-go')).toBeVisible();
  await page.locator('#t-dev-0 button').filter({ hasText: 'WASD' }).click();
  await page.locator('#t-dev-1 button').filter({ hasText: '← ↑ →' }).click();
  await expect(page.locator('#t-go')).toBeEnabled();
  await pad.tap(13);
  await expect(page.locator('#t-go')).toBeFocused();
  expect(await focusMark(page.locator('#t-go'))).toBe('edge');
  await pad.tap(0);
  await expect(page.locator('#tour')).toHaveClass(/\bhidden\b/);
});


// #1667: Enter or pad A with the focus on the page body clicked the screen's primary (Start tournament) behind the open rules popup.
test('no key or pad button reaches the setup behind the open tournament rules popup @desktop', async ({ page }) => {
  const pad = await boot(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await page.click('#t-add');
  await page.click('#t-fold-head');
  await page.locator('#t-rules button').nth(1).click();   // Custom
  await expect(page.locator('#t-start')).toBeEnabled();
  for (const press of ['Enter', 'pad A'] as const) {
    await page.click('#t-rules-edit');
    await expect(page.locator('#t-rules-pop')).toBeVisible();
    await page.locator('#t-rules-pop-title').click();   // a tap on the title leaves the focus on the page body
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    if (press === 'Enter') await page.keyboard.press('Enter'); else await pad.tap(0);
    await expect(page.locator('#t-rules-pop'), `${press}: the popup stays open`).toBeVisible();
    await expect(page.locator('#tour'), `${press}: the run has not started`).toHaveClass(/\bhidden\b/);
    await expect(page.locator('#m-tour')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#t-rules-pop')).toBeHidden();
  }
});

test('Display settings keyboard and pad reach graphics, its switches, then Gimmicks and FPS @desktop', async ({ page }) => {
  const pad = await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  // Traverse each row with the same spatial navigation the controller uses. The own choice opens the five switches.
  const graphics = page.locator('#c-graphics button');
  await expect(graphics).toHaveCount(3);
  await graphics.nth(2).click();
  await expect(page.locator('#settings-fx')).toBeVisible();
  const down = async (input: 'keyboard' | 'pad') => { if (input === 'keyboard') await page.keyboard.press('ArrowDown'); else await pad.tap(13); };
  for (const input of ['keyboard', 'pad'] as const) {
    await graphics.first().focus();
    for (let index = 0; index < 3; index++) {
      await expect(graphics.nth(index)).toBeFocused();
      if (index < 2) {
        if (input === 'keyboard') await page.keyboard.press('ArrowRight');
        else await pad.tap(15);
      }
    }
    for (const id of ['c-fx-clouds', 'c-fx-sun', 'c-fx-sea', 'c-fx-shadows', 'c-fx-particles', 'c-fullscreen', 'c-shake', 'c-gimmicks', 'c-fps']) {
      await down(input);
      const sw = page.locator(`#${id} button`);
      await expect(sw).toBeFocused();
      if (id === 'c-fullscreen') continue;
      const before = await sw.getAttribute('aria-checked');
      if (input === 'keyboard') await page.keyboard.press('Space');
      else await pad.tap(0);
      await expect(sw).toHaveAttribute('aria-checked', String(before !== 'true'));
      await expect(sw).toBeFocused();
    }
  }
});

// Every card row (#3074) gets the focus in order: no row is skipped, whichever side its control is on.
for (const input of ['arrow keys', 'pad'] as const) for (const [width, height] of [[1280, 800], [390, 844]] as const)
  test(`Settings: down goes from the tab through every row and up comes back with ${input} at ${width}x${height} @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const pad = await boot(page);
    const move = async (way: 'Down' | 'Up') => { if (input === 'pad') await pad.tap(way === 'Down' ? 13 : 12); else await page.keyboard.press(`Arrow${way}`); };
    await page.click('#settings-button');
    for (const tab of ['general', 'input', 'display', 'sound']) {
      await page.click(`#settings-tab-${tab}`);
      const rows = await page.evaluate(tab => {
        const shown = [...document.querySelectorAll<HTMLElement>(`#s-${tab} .card-row`)].filter(row => row.offsetParent && row.querySelector('button:enabled,input,a'));
        shown.forEach((row, i) => { row.dataset.walk = String(i); });
        return shown.map(row => !!row.querySelector('.dd-btn,input'));
      }, tab);
      const at = () => page.evaluate(() => Number((document.activeElement?.closest('[data-walk]') as HTMLElement | null)?.dataset.walk ?? -1));
      expect(rows.length, tab).toBeGreaterThan(1);
      const walk = async (way: 'Down' | 'Up', from: number) => {
        const seen = [from];
        while (seen.at(-1)! !== (way === 'Down' ? rows.length - 1 : 0)) {
          // By keyboard, up and down belong to a dropdown (its list) and a slider (its value): go on from the row after it.
          if (input === 'arrow keys' && rows[seen.at(-1)!]) {
            const next = seen.at(-1)! + (way === 'Down' ? 1 : -1);
            await page.locator(`#s-${tab} [data-walk="${next}"] :is(button,input,a)`).last().focus(); seen.push(next); continue;
          }
          let row = seen.at(-1)!;
          for (let step = 0; step < 4 && row === seen.at(-1); step++) { await move(way); row = await at(); }   // a row can hold several lines
          seen.push(row);
          if (seen.length > rows.length) break;
        }
        return seen;
      };
      await page.locator(`#settings-tab-${tab}`).focus();
      await move('Down');
      expect(await at(), `${tab}: first row`).toBe(0);
      const order = rows.map((_, i) => i);
      expect(await walk('Down', 0), `${tab}: down`).toEqual(order);
      expect(await walk('Up', rows.length - 1), `${tab}: up`).toEqual([...order].reverse());
    }
  });

for (const way of ['X', 'Escape', 'pad B']) test(`tournament-setup X / Escape / pad B: ${way} reaches the registered back button; dropdown takes Back first @desktop`, async ({ page }) => {
  await page.addInitScript(() => document.addEventListener('click', event => {
    if ((event.target as Element).closest?.('#t-back')) document.documentElement.dataset.tourBack = String(Number(document.documentElement.dataset.tourBack ?? 0) + 1);
  }, true));
  const pad = await boot(page); await openPlay(page);
    await clickTile(page, '.modebtn[data-mode="tournament"]');
    await expect(page.locator('#t-back.pclose')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.tourBack = '0';
    });
    await page.click('#t-fold-head');
    await page.click('#t-tile-0');
    const combo = page.locator('#t-slot-device-0 [role=combobox]');
    await combo.evaluate(async el => { await Promise.all(el.closest('.cardwrap')!.getAnimations().map(a => a.finished.catch(() => {}))); });
    await combo.focus(); await combo.press('Enter');
    await expect(combo).toHaveAttribute('aria-expanded', 'true');
    await expect(combo).toBeFocused();
    if (way === 'pad B') await pad.tap(1); else await page.keyboard.press('Escape');
    await expect(combo).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#m-tour')).toBeVisible();
    await expect(page.locator('#t-player-pop')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-tour-back', '0');
    // Then the card of the player (#3257); the open fold behind it takes no Back of its own.
    if (way === 'X') await page.click('#t-player-close');
    else if (way === 'Escape') await page.keyboard.press('Escape');
    else await pad.tap(1);
    await expect(page.locator('#t-player-pop')).toBeHidden();
    await expect(page.locator('#m-tour')).toBeVisible();
    await expect(page.locator('#t-fold-head')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-tour-back', '0');
    if (way === 'X') await page.click('#t-back');
    else if (way === 'Escape') await page.keyboard.press('Escape');
    else await pad.tap(1);
    await expect(page.locator('#m-sub')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-tour-back', '1');
});

// #1439, #3084: the PLAY panel. From every control, every direction is tried; together they reach every tab, every tile of the open tab,
// the close button and the bar below, by arrow key and by pad. A tab opens with the confirm button.
for (const [width, height] of [[390, 844], [844, 390], [1280, 800]] as const) for (const input of ['arrows', 'pad'] as const) {
  test(`PLAY panel (#3084): ${input} reach every control at ${width}x${height} @desktop`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-26T12:00:00Z'));
    await page.setViewportSize({ width, height });
    const pad = await boot(page);
    await openPlay(page);
    // This build has no account service, so Ranked and the online tiles of the playtest stay hidden; the unit test pins their place in the order.
    for (const [tab, tiles] of [['solo', ['mode-bot', 'mode-career', 'mode-run', 'mode-team-solo', 'mode-bots']], ['online', ['oc-quick', 'oc-friend', 'oc-team', 'oc-cup']], ['two', ['mode-2p', 'mode-team', 'mode-tournament']], ['playtest', ['play-pt-bot', 'play-pt-moves']]] as const) {
      await page.locator(`#play-tab-${tab}`).focus();
      if (input === 'arrows') await page.keyboard.press('Enter'); else await pad.tap(0);
      await expect(page.locator(`#play-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
      await waitForStable(page, () => [...document.querySelectorAll('#m-sub button')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top].map(Math.round).join(); }).join('|'), 'panel layout');
      const all = await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#m-sub button')].filter(b => !b.disabled && b.getClientRects().length && !b.closest('[hidden], [inert]')).map(b => b.id || `mode-${b.dataset.mode}`));
      expect(all).toEqual(['m-sub-back', 'play-tab-online', 'play-tab-solo', 'play-tab-two', 'play-tab-playtest', ...tiles]);
      const idOf = () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? a.id || `mode-${a.dataset.mode ?? ''}` : ''; });
      // A tile has no id and is named by its mode; a control with its own id (`#mode-career`, `#mode-run`) is found by it.
      const select = (id: string) => id.startsWith('mode-') ? `#m-sub #${id}, #m-sub .modebtn[data-mode="${id.slice(5)}"]` : `#${id}`;
      const via = [...all, 'm-playbig'];
      const moves = input === 'arrows' ? ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'] as const : [13, 12, 14, 15] as const;
      const reached = new Set<string>([tiles[0]]), queue: string[] = [tiles[0]];
      while (queue.length) {
        const from = queue.shift()!;
        for (const move of moves) {
          // An arrow on the tab row changes the tab; the walk goes on in its own.
          if (await page.locator(`#play-tab-${tab}`).getAttribute('aria-selected') !== 'true') await page.locator(`#play-tab-${tab}`).click();
          await page.locator(select(from)).focus();
          if (typeof move === 'string') await page.keyboard.press(move); else await pad.tap(move);
          const to = await idOf();
          // The other buttons of the bar are steps on the way to PLAY.
          if ((via.includes(to) || await page.locator(`.home-nav #${to || 'none'}`).count()) && !reached.has(to)) { reached.add(to); queue.push(to); }
        }
      }
      // Arrows inside the tab bar choose the tab (the shared tab row), so the walk may end on another tab; the next round sets its own.
      expect([...reached].filter(id => via.includes(id)).sort(), `${tab} ${input} ${width}x${height}`).toEqual([...via].sort());
    }
  });
}

test('PLAY panel (#3084): the pad opens it, B closes it and the focus is on PLAY again @desktop', async ({ page }) => {
  const pad = await boot(page);
  await openPlay(page);
  await page.click('#m-sub-back');
  await page.locator('#m-playbig').focus();
  await pad.tap(0);
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#m-sub'))).toBe(true);
  await pad.tap(1);
  await expect(page.locator('#m-sub')).toBeHidden();
  await expect(page.locator('#m-playbig')).toBeFocused();
});

// #3083: the pad walks the signpost of a desktop from board to board, and A opens the one in focus.
test('signpost: the pad moves between the boards, A opens the career, B returns to its board @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T12:00:00Z'));
  await page.setViewportSize({ width: 1280, height: 800 });
  const pad = await boot(page, PRESETS.playerSignpost);
  await page.locator('#m-sign-event').focus();
  await pad.tap(13);
  await expect(page.locator('#m-sign-career')).toBeFocused();
  await pad.tap(13);
  await expect(page.locator('#m-sign-quests')).toBeFocused();
  await pad.tap(12);
  await expect(page.locator('#m-sign-career')).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#m-career')).toBeVisible();
  await pad.tap(1);
  await expect(page.locator('#m-sign-career')).toBeFocused();
});

// #1968: on a UTC weekend the home screen carries the Weekend Bonus badge; the pad reaches it, A opens its popup, B closes it.
test('Weekend Bonus badge: pad up reaches it, A opens the details, B returns the focus @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  const pad = await boot(page);
  const badge = page.locator('#m-step1-weekend');
  await expect(badge).toBeVisible();
  await page.locator('#m-event').focus();
  await pad.tap(12);
  await expect(badge).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#m-step1 .weekend-pop')).toBeVisible();
  await pad.tap(1);
  await expect(page.locator('#m-step1 .weekend-pop')).toHaveCount(0);
  await expect(badge).toBeFocused();
});

for (const [date, seasons] of [
  ['2026-07-01', ['summer']], ['2026-12-01', ['winter']], ['2026-12-20', ['christmas', 'winter']],
] as const) test(`wardrobe categories: default and pad navigation with ${seasons.length} active seasons on ${date} @desktop`, async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
  const pad = await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  // #2934: one column with every category, Seasons while one runs. Only Seasons with two running opens a row above the items.
  const expected = ['featured', ...seasons.length ? ['seasons'] : [], 'sets', 'ball', 'color', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
  await expect(page.locator('#inv-cats [data-chip]')).toHaveCount(expected.length);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'featured');
  await page.locator('#inv-cats [data-chip="featured"]').focus();
  for (const id of expected.slice(1)) {
    const chosen = await page.locator('#inv-cats .on').getAttribute('data-chip');
    await pad.tap(13);   // D-pad down moves to the next button and selects nothing yet.
    await expect(page.locator(`#inv-cats [data-chip="${id}"]`)).toBeFocused();
    await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', chosen!);
    await pad.tap(0);    // A selects it, through the real menu input route.
    await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', id);
    await expect(page.locator('.inv-tile .inv-countdown')).toHaveCount(0);
    const countdown = page.locator('#inv-grid #inv-countdown');
    await expect(countdown).toHaveCount(id === 'seasons' ? 1 : 0);
    if (id === 'seasons') await expect(countdown).toHaveAttribute('data-season', seasons[0]!);
    await expect(page.locator('#inv-subcats .chip')).toHaveCount(id === 'seasons' && seasons.length > 1 ? seasons.length : 0);
  }
});

test('wardrobe column: pad down stops at its end, right reaches the items, left returns to the chosen button, B leaves the wardrobe (#2934) @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-01T12:00:00Z'));
  const pad = await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.locator('#inv-cats [data-chip="body"]').focus();
  await pad.tap(13);   // D-pad down on the last button: the focus stays
  await expect(page.locator('#inv-cats [data-chip="body"]')).toBeFocused();
  await page.locator('#inv-cats [data-chip="hair"]').focus();
  await pad.tap(0);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'hair');
  await pad.tap(12);   // D-pad up moves the focus only
  await expect(page.locator('#inv-cats [data-chip="color"]')).toBeFocused();
  await pad.tap(15);   // D-pad right: into the items
  await expect(page.locator('#inv-grid :focus')).toHaveCount(1);
  await pad.tap(14);   // D-pad left from the leftmost item: the chosen button, not the nearest one
  await expect(page.locator('#inv-cats [data-chip="hair"]')).toBeFocused();
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'hair');
  await pad.tap(1);    // B leaves the wardrobe from the column
  await expect(page.locator('#m-inventory')).toBeHidden();
});

test('wardrobe season tab: pad focus reaches the set tiles before the items, in reading order (#2491) @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  const pad = await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.locator('#inv-cats [data-chip="seasons"]').focus();
  await pad.tap(0);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'seasons');
  await expect(page.locator('#inv-grid > #inv-season-sets')).toHaveCount(1);
  // Reading order in the DOM: every set button precedes every item button.
  const order = await page.locator('#inv-grid button').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.part ?? ''));
  const sets = order.filter(part => part.startsWith('set:'));
  expect(sets.length).toBeGreaterThan(0);
  expect(order.slice(0, sets.length)).toEqual(sets);
  // D-pad right enters the list at a set; down walks the set rows first, then the item rows, and never returns to a set.
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await pad.tap(i ? 13 : 15);
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.part ?? ''));
  }
  expect(seen[0]).toMatch(/^set:/);
  const firstItem = seen.findIndex(part => !part.startsWith('set:'));
  expect(firstItem).toBeGreaterThan(0);
  expect(seen.slice(firstItem).some(part => part.startsWith('set:'))).toBe(false);
});

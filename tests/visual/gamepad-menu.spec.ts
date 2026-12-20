import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS, waitForStable } from './wait-for-state';
import { openPlay, settleHome } from './menu-entry';
import { focusMark } from '../support/focus-mark';

type PadWindow = Window & { menuPad: { connected: boolean; axes: number[]; buttons: { pressed: boolean; value: number }[] } };
async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.player }, () => {
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { menuPad: pad });
    // The menu repeats a held direction after 350 ms of performance.now(). tap() freezes that clock so a slow frame cannot turn one tap into two moves.
    const realNow = performance.now.bind(performance);
    let frozen: number | null = null, skew = 0;
    performance.now = () => frozen ?? realNow() - skew;
    Object.assign(window, {
      freezeClock: () => { frozen = performance.now(); },
      thawClock: () => { if (frozen !== null) { skew = realNow() - frozen; frozen = null; } },
    });
    Object.defineProperty(navigator, 'getGamepads', { value: () => pad.connected ? [pad] : [] });
  });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  // The menu intro animates the controls for about half a second. Arrow navigation picks by geometry, so a press during it can land elsewhere than the same press after it.
  await waitForStable(page, () => [...document.querySelectorAll('#menu button')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join('|'), 'menu layout');
}
async function setPad(page: Page, buttons: number[], axes = [0, 0]) {
  await page.evaluate(({ buttons, axes }) => {
    const pad = (window as unknown as PadWindow).menuPad;
    pad.axes = axes;
    pad.buttons.forEach((b, i) => { b.pressed = buttons.includes(i); b.value = b.pressed ? 1 : 0; });
    return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, { buttons, axes });
}
/** A tap is one edge: the menu clock stands still between press and release, whatever the frame length. */
async function tap(page: Page, button: number) {
  await page.evaluate(() => (window as unknown as { freezeClock(): void }).freezeClock());
  try { await setPad(page, [button]); await setPad(page, []); }
  finally { await page.evaluate(() => (window as unknown as { thawClock(): void }).thawClock()); }
}
/** Setup: put the focus on Play and prove it landed. The focus call alone does not prove that the focus landed. */
async function focusPlay(page: Page) {
  const play = page.locator('#m-playbig');
  await expect(async () => { await play.focus(); await expect(play).toBeFocused({ timeout: 1000 }); }).toPass({ timeout: BOOT_TIMEOUT_MS });
}

test('B in settings returns to the main menu @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toBeVisible();
  await tap(page, 1);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-playbig')).toBeVisible();
  await expect(page.locator('#settings-button')).toBeFocused();
  expect(await focusMark(page.locator('#settings-button'))).toBe('edge');
});

test('zoom bar (#1559): pad left/right step the slider, B cancels back to Settings without saving @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await page.click('#settings-zoom');
  const slider = page.locator('#zoom-slider');
  await expect(slider).toBeFocused();
  await tap(page, 14);
  await tap(page, 14);
  await expect(slider).toHaveValue('0.98');
  await tap(page, 15);
  await expect(slider).toHaveValue('0.99');
  await expect(slider).toBeFocused();
  await tap(page, 1);
  await expect(page.locator('#m-zoom')).toBeHidden();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-zoom')).toBeFocused();
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('bv.settings') ?? '{}') as { viewZoom?: number }).viewZoom)).toBeUndefined();
});

for (const origin of ['menu', 'pause'] as const) for (const end of ['cancel', 'save'] as const) test(`zoom bar (#1559) from the ${origin}: after ${end}, pad B leaves Settings @desktop`, async ({ page }) => {
  await boot(page);
  if (origin === 'pause') {
    await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
    await page.click('#menubtn'); await page.click('#p-settings');
  } else await page.click('#settings-button');
  await page.click('#settings-tab-display');
  await page.click('#settings-zoom');
  await expect(page.locator('#zoom-slider')).toBeFocused();
  await tap(page, 14);
  if (end === 'save') await page.click('#zoom-save'); else await tap(page, 1);
  await expect(page.locator('#m-settings')).toBeVisible();
  await tap(page, 1);
  await expect(page.locator('#m-settings')).toBeHidden();
  if (origin === 'menu') { await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false); return; }
  await expect(page.locator('#m-pause')).toBeVisible();
  await page.click('#p-resume');
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
});

test('pad directions match arrows and pointer input hides the focus ring @desktop', async ({ page }) => {
  await boot(page);
  for (const [code, button] of [['ArrowDown', 13], ['ArrowUp', 12], ['ArrowLeft', 14], ['ArrowRight', 15]] as const) {
    await focusPlay(page);
    await page.keyboard.press(code);
    const expected = await page.evaluate(() => document.activeElement?.id);
    await focusPlay(page);
    await tap(page, button);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(expected);
  }
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await page.click('#settings-button');
  await expect(page.locator('#menu')).not.toHaveClass(/\bkb\b/);
  await tap(page, 1);
  await page.locator('#m-playbig').focus();
  await setPad(page, [], [0, 1]);
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await expect(page.locator('#m-playbig')).not.toBeFocused();
  await setPad(page, []);
});

test('A activates the focus once while held @desktop', async ({ page }) => {
  await boot(page);
  await page.locator('#m-playbig').focus();
  await setPad(page, [0]);
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-sub :focus')).toHaveCount(1);
  await setPad(page, [0]);
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(page.locator('#m-step2')).toBeHidden();
  await setPad(page, []);
});

test('Start pauses and resumes without held A activating the pause menu @desktop', async ({ page }) => {
  await boot(page);
  await settleHome(page);
  await page.click('[data-quick="bot"]');
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
  await setPad(page, [0, 9]);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await expect(page.locator('#p-resume')).toBeFocused();
  await expect(page.locator('#menu')).toHaveClass(/\bkb\b/);
  await setPad(page, [0, 9]);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await setPad(page, []);
  await tap(page, 9);
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
});

for (const cause of ['pointer lock loss', 'pad disconnect'] as const) {
  test(`${cause} keeps pointer pause focus behavior @desktop`, async ({ page }) => {
    await boot(page);
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await page.locator('#c-devs').getByRole('button', { name: cause === 'pad disconnect' ? /Gamepad/ : /Maus|Mouse/ }).click();
    await page.click('#m-settings-back');
    await page.click('[data-quick="bot"]');
    await page.click('#m-play');
    await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
    await page.evaluate(cause => {
      if (cause === 'pad disconnect') {
        (window as unknown as PadWindow).menuPad.connected = false;
      } else {
        // Exercise the browser's loss handler without depending on native lock
        // support (WebKit) or an Escape key that would also pause via keyboard.
        document.dispatchEvent(new Event('pointerlockchange'));
      }
    }, cause);
    await expect(page.locator('#p-resume')).toBeVisible();
    // kbRefocus is delayed by 30 ms; observe its effect as well as the pause.
    await page.waitForTimeout(100);   // negative: no refocus may follow the pause, so the elapsed time is the assertion
    await expect(page.locator('#menu')).not.toHaveClass(/\bkb\b/);
    await expect(page.locator('#p-resume')).not.toBeFocused();
  });
}

test('the tournament overlay receives pad focus and activation @desktop', async ({ page }) => {
  await boot(page);
  // The tournament quick button left the home (#1126): the play screen holds the mode card.
  await openPlay(page);
  await page.click('.modebtn[data-mode="tournament"]');
  await page.click('#m-tour .slot.add');
  await page.click('#t-start');
  await expect(page.locator('#t-go')).toBeVisible();
  await page.locator('#t-dev-0 button').filter({ hasText: 'WASD' }).click();
  await page.locator('#t-dev-1 button').filter({ hasText: '← ↑ →' }).click();
  await expect(page.locator('#t-go')).toBeEnabled();
  await tap(page, 13);
  await expect(page.locator('#t-go')).toBeFocused();
  expect(await focusMark(page.locator('#t-go'))).toBe('edge');
  await tap(page, 0);
  await expect(page.locator('#tour')).toHaveClass(/\bhidden\b/);
});


// #1667: Enter or pad A with the focus on the page body clicked the screen's primary (Start tournament) behind the open rules popup.
test('no key or pad button reaches the setup behind the open tournament rules popup @desktop', async ({ page }) => {
  await boot(page);
  await openPlay(page);
  await page.click('.modebtn[data-mode="tournament"]');
  await page.click('#m-tour .slot.add');
  await page.locator('#t-rules .chip').nth(1).click();   // Custom
  await expect(page.locator('#t-start')).toBeEnabled();
  for (const press of ['Enter', 'pad A'] as const) {
    await page.click('#t-rules-edit');
    await expect(page.locator('#t-rules-pop')).toBeVisible();
    await page.locator('#t-rules-pop-title').click();   // a tap on the title leaves the focus on the page body
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    if (press === 'Enter') await page.keyboard.press('Enter'); else await tap(page, 0);
    await expect(page.locator('#t-rules-pop'), `${press}: the popup stays open`).toBeVisible();
    await expect(page.locator('#tour'), `${press}: the run has not started`).toHaveClass(/\bhidden\b/);
    await expect(page.locator('#m-tour')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#t-rules-pop')).toBeHidden();
  }
});

test('Display settings keyboard and pad reach graphics then Gimmicks and FPS @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-display');
  // Traverse each row with the same spatial navigation the controller uses.
  const graphics = page.locator('#c-fx button');
  await expect(graphics).toHaveCount(5);
  for (const input of ['keyboard', 'pad'] as const) {
    await graphics.first().focus();
    for (let index = 0; index < 5; index++) {
      await expect(graphics.nth(index)).toBeFocused();
      if (index < 4) {
        if (input === 'keyboard') await page.keyboard.press('ArrowRight');
        else await tap(page, 15);
      }
    }
    for (const id of ['c-gimmicks', 'c-fps']) {
      if (input === 'keyboard') await page.keyboard.press('ArrowDown');
      else await tap(page, 13);
      const sw = page.locator(`#${id} button`);
      await expect(sw).toBeFocused();
      const before = await sw.getAttribute('aria-checked');
      if (input === 'keyboard') await page.keyboard.press('Space');
      else await tap(page, 0);
      await expect(sw).toHaveAttribute('aria-checked', String(before !== 'true'));
      await expect(sw).toBeFocused();
    }
  }
});

for (const way of ['X', 'Escape', 'pad B']) test(`tournament-setup X / Escape / pad B: ${way} reaches the registered back button; dropdown takes Back first @desktop`, async ({ page }) => {
  await page.addInitScript(() => document.addEventListener('click', event => {
    if ((event.target as Element).closest?.('#t-back')) document.documentElement.dataset.tourBack = String(Number(document.documentElement.dataset.tourBack ?? 0) + 1);
  }, true));
  await boot(page); await openPlay(page);
    await page.click('.modebtn[data-mode="tournament"]');
    await expect(page.locator('#t-back.pclose')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.tourBack = '0';
    });
    const combo = page.locator('#t-sets [role=combobox]');
    await combo.evaluate(async el => { await Promise.all(el.closest('.cardwrap')!.getAnimations().map(a => a.finished.catch(() => {}))); });
    await combo.focus(); await combo.press('Enter');
    await expect(combo).toHaveAttribute('aria-expanded', 'true');
    await expect(combo).toBeFocused();
    if (way === 'pad B') await tap(page, 1); else await page.keyboard.press('Escape');
    await expect(combo).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#m-tour')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-tour-back', '0');
    if (way === 'X') await page.click('#t-back');
    else if (way === 'Escape') await page.keyboard.press('Escape');
    else await tap(page, 1);
    await expect(page.locator('#m-sub')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-tour-back', '1');
});

// #1439: the grouped play menu. From every control, every direction is tried; together they reach every control, by arrow key and by pad.
// The clock is pinned: on a UTC weekend the play heading carries the Weekend Bonus badge (#1968), which arrows and the pad must reach too.
for (const [width, height] of [[390, 844], [844, 390]] as const) for (const input of ['arrows', 'pad'] as const) for (const day of ['weekday', 'weekend'] as const) {
  test(`play menu groups (#1439): ${input} reach every control at ${width}x${height} on a ${day} @desktop`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(day === 'weekend' ? '2026-11-28T12:00:00Z' : '2026-11-26T12:00:00Z'));
    await page.setViewportSize({ width, height });
    await boot(page);
    await openPlay(page);
    await waitForStable(page, () => [...document.querySelectorAll('#m-sub button')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.top].map(Math.round).join(); }).join('|'), 'play layout');
    const all = await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#m-sub button')].filter(b => !b.disabled && b.getClientRects().length && !b.closest('[hidden], [inert]')).map(b => b.id || `mode-${b.dataset.mode}`));
    const idOf = () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? a.id || `mode-${a.dataset.mode ?? ''}` : ''; });
    // A tile has no id and is named by its mode; a control with its own id (the career card `#mode-career`, #1818) is found by it.
    const select = (id: string) => id.startsWith('mode-') ? `#m-sub #${id}, #m-sub .modebtn[data-mode="${id.slice(5)}"]` : `#${id}`;
    // The shared gear is a stop on the way too: at 844x390 Up from the banner lands on it, and Right goes on to the Back X beside it (#2309).
    const via = [...all, 'settings-button'];
    const moves = input === 'arrows' ? ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'] as const : [13, 12, 14, 15] as const;
    const reached = new Set(['mode-bot']), queue = ['mode-bot'];
    while (queue.length) {
      const from = queue.shift()!;
      for (const move of moves) {
        await page.locator(select(from)).focus();
        if (typeof move === 'string') await page.keyboard.press(move); else await tap(page, move);
        const to = await idOf();
        if (via.includes(to) && !reached.has(to)) { reached.add(to); queue.push(to); }
      }
    }
    expect([...reached].filter(id => all.includes(id)).sort(), `${input} ${width}x${height}`).toEqual([...all].sort());
    // This build has no account service, so Ranked and Bestenliste stay hidden; the unit test pins their place in the order.
    expect(all).toEqual(['m-sub-back', ...(day === 'weekend' ? ['m-sub-weekend'] : []), 'weekly-event-toggle', 'oc-quick', 'oc-friend', 'mode-bot', 'mode-bots', 'mode-career', 'mode-2p', 'mode-tournament']);
  });
}

// #1968: on a UTC weekend the home and play screens carry the Weekend Bonus badge; the pad reaches it, A opens its popup, B closes it.
test('Weekend Bonus badge: pad up reaches it, A opens the details, B returns the focus @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  for (const [screen, start] of [['m-step1', '#m-event'], ['m-sub', '#weekly-event-toggle']] as const) {
    if (screen === 'm-sub') await openPlay(page);
    const badge = page.locator(`#${screen}-weekend`);
    await expect(badge).toBeVisible();
    await page.locator(start).focus();
    await tap(page, 12);
    await expect(badge).toBeFocused();
    await tap(page, 0);
    await expect(page.locator(`#${screen} .weekend-pop`)).toBeVisible();
    await tap(page, 1);
    await expect(page.locator(`#${screen} .weekend-pop`)).toHaveCount(0);
    await expect(badge).toBeFocused();
  }
});

for (const [date, seasons] of [
  ['2026-07-01', []], ['2026-12-01', ['winter']], ['2026-12-20', ['christmas', 'winter']],
] as const) test(`wardrobe level 1: default and pad navigation with ${seasons.length} active seasons @desktop`, async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
  await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  // #2608: New, Seasons (while one runs), Sets, Ball and Wobble. Only Wobble, and Seasons with two running, open a second row.
  const expected = ['featured', ...seasons.length ? ['seasons'] : [], 'sets', 'ball', 'wobble'];
  await expect(page.locator('#inv-cats [data-chip]')).toHaveCount(expected.length);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'featured');
  await page.locator('#inv-cats [data-chip="featured"]').focus();
  for (const id of expected.slice(1)) {
    await tap(page, 15);   // D-pad right moves to the neighbouring tab.
    await expect(page.locator(`#inv-cats [data-chip="${id}"]`)).toBeFocused();
    await tap(page, 0);    // A selects it, through the real menu input route.
    await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', id);
    await expect(page.locator('.inv-tile .inv-countdown')).toHaveCount(0);
    const countdown = page.locator('#inv-grid > .inv-countdown');
    await expect(countdown).toHaveCount(id === 'seasons' ? 1 : 0);
    if (id === 'seasons') await expect(countdown).toHaveAttribute('data-season', seasons[0]!);
    await expect(page.locator('#inv-subcats .chip')).toHaveCount(id === 'wobble' ? 8 : id === 'seasons' && seasons.length > 1 ? seasons.length : 0);
  }
});

test('wardrobe second row: pad down reaches it, right moves within it, B leaves the wardrobe (#2608) @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-01T12:00:00Z'));
  await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.locator('#inv-cats [data-chip="wobble"]').focus();
  await tap(page, 0);
  await expect(page.locator('#inv-subcats')).toBeVisible();
  await tap(page, 13);   // D-pad down: from Wobble to the row below it, in visual order
  expect(await page.evaluate(() => document.activeElement?.closest('#inv-subcats') !== null), 'focus is on the second row').toBe(true);
  await tap(page, 15);
  const focused = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.chip);
  await tap(page, 0);
  await expect(page.locator('#inv-subcats .on')).toHaveAttribute('data-chip', focused!);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'wobble');
  await tap(page, 12);   // D-pad up: back to level 1
  expect(await page.evaluate(() => document.activeElement?.closest('#inv-cats') !== null), 'focus is back on level 1').toBe(true);
  await tap(page, 1);    // B leaves the wardrobe from either row, as it does today
  await expect(page.locator('#m-inventory')).toBeHidden();
});

test('wardrobe season tab: pad focus reaches the set tiles before the items, in reading order (#2491) @desktop', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  await boot(page);
  await page.locator('#m-gold').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#m-inventory')).toBeVisible();
  await page.locator('#inv-cats [data-chip="seasons"]').focus();
  await tap(page, 0);
  await expect(page.locator('#inv-cats .on')).toHaveAttribute('data-chip', 'seasons');
  await expect(page.locator('#inv-grid > #inv-season-sets')).toHaveCount(1);
  // Reading order in the DOM: every set button precedes every item button.
  const order = await page.locator('#inv-grid button').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.part ?? ''));
  const sets = order.filter(part => part.startsWith('set:'));
  expect(sets.length).toBeGreaterThan(0);
  expect(order.slice(0, sets.length)).toEqual(sets);
  // D-pad down from the tab walks the set rows first, then the item rows; it never returns to a set.
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    await tap(page, 13);
    seen.push(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.part ?? ''));
  }
  expect(seen[0]).toMatch(/^set:/);
  const firstItem = seen.findIndex(part => !part.startsWith('set:'));
  expect(firstItem).toBeGreaterThan(0);
  expect(seen.slice(firstItem).some(part => part.startsWith('set:'))).toBe(false);
});

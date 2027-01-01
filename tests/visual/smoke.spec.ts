import { clickTile } from '../support/play-panel';
import { dismissDueFullscreenOffer } from '../support/first-match';
import { bootPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { diffPng } from './compare';
import { collectErrors } from '../support/page-errors';
import { de } from '../../src/i18n/lang/de';
import { en } from '../../src/i18n/lang/en';
import { es } from '../../src/i18n/lang/es';
import { pickLang } from './settings-lang';
import { expectBooted } from './wait-for-state';
import { allowLocalModes, dismissFullscreenOffer, openPlay, pickSetupInput, readSetupInputChoice, setupInputChoice, settleHome } from './menu-entry';
import { finishOnboarding, onboard, submitOnboarding } from '../support/onboarding';

// Smoke flow on the production build with the real clock (no determinism script).
// Fails on any uncaught page error or console error.
const BUILD = '/dist/index.html';

// Screens are zero-size containers, so Playwright visibility is unreliable: check the router's `hidden` flag.
const shown = (page: Page, sel: string) => expect(page.locator(sel)).toHaveJSProperty('hidden', false);
/** The match started by playThroughMenus (needs `?wbdebug=1`) has left the menu phase: the countdown runs. */
const matchStarted = (page: Page) => expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 15_000 }).toMatch(/^(countdown|serve|play)$/);
/** The 3-2-1 and the serve are over (needs `?wbdebug=1`). */
const inPlay = (page: Page) => expect.poll(() => page.evaluate(() => window.__wbDebug!.online.world().phase), { timeout: 15_000 }).toBe('play');

/** Icon labels use the styled tooltip; the accessible name remains on the control. */
async function expectIconTooltip(page: Page, id: string, label: string): Promise<void> {
  const button = page.locator(`#${id}`);
  await expect(button).toHaveAccessibleName(label);
  await expect(button).not.toHaveAttribute('title');
  // A pointer left over the icon by an earlier click keeps the tooltip open on hover after blur.
  await page.mouse.move(0, 0);
  await button.focus();
  await expect(page.getByRole('tooltip')).toHaveText(label);
  await expect(button).toHaveAccessibleDescription(label);
  await button.evaluate((node: HTMLElement) => node.blur());
  await expect(page.getByRole('tooltip')).toHaveCount(0);
}

async function playThroughMenus(page: Page, query = '', build = BUILD): Promise<void> {
  // Reset on the local shell before the requested build, without canceling cloud boot requests on reload.
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.goto(build + query);

  // onboarding -> profile -> main menu
  await expectBooted(page, '#m-onboard');
  await onboard(page, 'Smoke');
  await shown(page, '#m-step1');
  await expect(page.locator('#m-profile1')).toContainText('Smoke');

  // The first PLAY of a new player starts an Easy one-set match at once, without mode select or setup (#2160).
  await settleHome(page);
  await page.click('#m-playbig');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#m-sub')).toBeHidden();
}

// Build with VITE_API_ORIGIN=/api (pnpm build:cloud): the API is unreachable, the game must start and play as usual.
const CLOUD_BUILD = '/dist-cloud/index.html';

// The smoke script clicks German labels: browser language German (the „language“ test below sets English).
test.use({ locale: 'de-DE' });

test('input selection desktop keeps independent choices through reload @desktop', async ({ page }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await onboard(page, 'Inputs');
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  const picker = page.locator('#c-devs');
  const choice = () => page.evaluate(() => { const id = localStorage.getItem('bv.activeProfile'); return JSON.parse(localStorage.getItem('bv.settings') ?? '{}').inputPreferences?.choices['profile:' + id]; });
  await expect(picker.locator('.chip.on')).toHaveCount(1);
  await expect(picker.getByRole('button', { name: /WASD/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker).not.toContainText('Alle Geräte');
  await picker.getByRole('button', { name: /Maus/ }).click();
  await expect(picker.locator('.chip.on')).toHaveCount(1);
  await expect(picker.getByRole('button', { name: /Maus/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('button', { name: /WASD/ })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(choice).toEqual(['mouse']);
  await picker.locator('.chip.on').click(); // re-selecting the active device changes nothing
  await expect(picker.locator('.chip.on')).toHaveCount(1);
  await page.reload();
  await expectBooted(page, '#m-settings');
  await page.click('#settings-tab-input');
  await expect(picker.getByRole('button', { name: /Maus/ })).toHaveAttribute('aria-pressed', 'true');
  await page.click('#m-settings-back');
  await page.click('#m-profile1'); await page.click('#pm-new'); await page.click('#np-create');
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await expect(picker.locator('.chip.on')).toHaveCount(1);
  await expect(picker.getByRole('button', { name: /WASD/ })).toHaveAttribute('aria-pressed', 'true'); // a new profile gets the default, not the other profile's choice
  await picker.getByRole('button', { name: /← ↑ →/ }).click();
  await page.click('#m-settings-back');
  await page.click('#m-profile1'); await page.locator('#pm-board [data-pick]').filter({ hasText: 'Inputs' }).click();
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await expect(picker.getByRole('button', { name: /Maus/ })).toHaveAttribute('aria-pressed', 'true');
});

test('local setup starts valid, disables occupied choices and preserves solo preferences @desktop', async ({ page }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await onboard(page, 'Conflict');
  const preferences = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').inputPreferences);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="2p"]');
  const first = page.locator('#m-slots .slot').first();
  const second = page.locator('#m-slots .slot').nth(1);
  await expect.poll(() => readSetupInputChoice(first, /WASD/)).toEqual({ selected: true, disabled: false });
  await expect.poll(() => readSetupInputChoice(second, /← ↑ →/)).toEqual({ selected: true, disabled: false });
  const occupied = await setupInputChoice(second, /WASD/);
  await expect(occupied).toBeDisabled();
  // The dropdown's aria-disabled option is dimmed, as the old .off chip was.
  await expect(occupied).toHaveCSS('opacity', '0.4');
  const control = second.getByRole('combobox');
  await control.focus();
  await expect(control).toBeFocused();
  await occupied.evaluate(el => { (el as HTMLElement).focus(); (el as HTMLElement).click(); });
  await expect(occupied).not.toBeFocused();
  await expect(control).toBeFocused();
  // Enter opens the list; a second Enter reselects the highlighted arrow input.
  await control.press('Enter'); await control.press('Enter');
  await expect.poll(() => readSetupInputChoice(second, /WASD/)).toEqual({ selected: false, disabled: true });
  await expect.poll(() => readSetupInputChoice(second, /← ↑ →/)).toEqual({ selected: true, disabled: false });
  await expect(page.locator('#m-input-conflict')).toBeHidden();
  await expect(page.locator('#m-play')).toBeEnabled();
  await expect.poll(() => readSetupInputChoice(first, /Maus/)).toEqual({ selected: false, disabled: false });
  await expect.poll(() => readSetupInputChoice(first, /← ↑ →/)).toEqual({ selected: false, disabled: true }); // the second player holds the arrows
  await expect.poll(() => readSetupInputChoice(first, /WASD/)).toEqual({ selected: true, disabled: false });
  // Exercise pointer selection through the same helper as the other setup drivers.
  await pickSetupInput(first, /Maus/);
  await expect.poll(() => readSetupInputChoice(first, /Maus/)).toEqual({ selected: true, disabled: false });
  await pickSetupInput(first, /WASD/);
  await expect.poll(() => readSetupInputChoice(first, /WASD/)).toEqual({ selected: true, disabled: false });
  await expect(page.locator('#m-play')).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').inputPreferences)).toEqual(preferences);
  await page.click('#m-play');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.reload();
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await expect(page.locator('#c-devs .chip.on')).toHaveCount(1);
  await expect(page.locator('#c-devs').getByRole('button', { name: /WASD/ })).toHaveAttribute('aria-pressed', 'true'); // the solo preference stays WASD
});

test('home icon set inherits CSS color and keeps translated action names and states @desktop @mobile', async ({ page, browserName }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expectBooted(page, '#m-onboard');
  const home = page.locator('#m-step1');
  // The Lobby home (#1126): icons in the bottom bar and the top-right rail; the bar entries show their label, the rail icons rely on a tooltip.
  // Guests and players see Wardrobe, Play and Goals in the dock without the account service.
  await expect(home.locator('nav.home-nav button:not([hidden])')).toHaveCount(3);
  const inventory = page.locator('#m-inv1');
  await expect(page.locator('#m-shop1')).toHaveCount(0);
  await expect(inventory).toHaveAttribute('aria-disabled', 'true');
  await expect(inventory).toContainText('Umkleide');   // the menu is still hidden behind onboarding, so the name is read below
  await expect(inventory).toHaveAttribute('aria-describedby', 'm-inv1-reason');
  await expect(page.locator('#m-inv1-reason')).toHaveText('Umkleide: erst ein Profil anlegen');
  await expect(inventory).toHaveCSS('opacity', '0.5');
  await onboard(page, 'Icons');
  await shown(page, '#m-step1');
  await expect(page.locator('#m-admin1')).toHaveCount(0);   // the admin entry moved to Settings
  await expect(page.locator('#m-shop1')).toHaveCount(0);
  await expect(home.locator('nav.home-nav button:not([hidden])')).toHaveCount(3);
  await expect(inventory).toHaveAttribute('aria-disabled', 'false');
  await expect(page.locator('#m-inv1-reason')).toHaveText('');
  await expect(inventory).toHaveCSS('opacity', '1');
  await expectIconTooltip(page, 'm-replays1', 'Zuschauen');
  await expect(page.locator('#m-news-icon')).toHaveAccessibleName(/^News/);   // the name adds the unread count, so the tooltip text differs from it

  const names = async (labels: readonly (string | RegExp)[]) => {
    for (const [index, id] of ['settings-button', 'm-inv1', 'm-replays1', 'm-quests'].entries()) {
      const button = page.locator(`#${id}`);
      await expect(button).toHaveAccessibleName(labels[index]!);
      // Icon-only buttons carry the name as aria-label; bar entries take it from their visible label.
      if (['settings-button', 'm-replays1'].includes(id)) await expect(button).toHaveAttribute('aria-label', labels[index]!);
      // Goals carries a second icon, the gold coin, while a reward waits (#3176).
      const svgs = await button.locator('svg').all();
      expect(svgs.length).toBeGreaterThan(0);
      for (const svg of svgs) {
        await expect(svg).toHaveAttribute('aria-hidden', 'true');
        await expect(svg).toHaveAttribute('focusable', 'false');
      }
    }
    await expect(page.locator('#m-shop1')).toHaveCount(0);
  };
  // Goals names its open quests (#3176); their number follows the quest pool, not this test.
  await names(['Einstellungen', 'Umkleide', 'Zuschauen', /^Ziele · \d+ offene Quests$/]);
  await page.click('#settings-button');
  await pickLang(page, 'English');
  await page.click('#m-settings-back');
  await shown(page, '#m-step1');
  // The language change unlocks the hidden polyglot achievement, so its tier gold is open to claim and the entry name carries the count (#1406).
  await names(['Settings', 'Wardrobe', 'Watch', 'Goals · 1 reward to claim']);
  await expectIconTooltip(page, 'm-replays1', 'Watch');

  // Exercise CSS inheritance on every painted dock and rail shape; the gold coin on Goals keeps its own colours.
  const icons = home.locator('nav.home-nav button, .home-rail button');
  await icons.evaluateAll(buttons => {
    for (const button of buttons) (button as HTMLElement).style.color = 'rgb(189, 55, 71)';
  });
  const shapes = await icons.locator('svg:not(.gold-icon) :is(path, circle, rect)').evaluateAll(elements => elements.map(element => {
    const css = getComputedStyle(element);
    return { palette: element.classList.contains('ic-fill'), stroke: css.stroke, fill: css.fill };
  }));
  expect(shapes.length).toBeGreaterThanOrEqual(4);
  // The ink outline inherits the button colour; only the palette fills behind it carry their own colour.
  for (const shape of shapes) {
    expect(shape.stroke).toBe('rgb(189, 55, 71)');
    if (shape.palette) expect(shape.fill).toMatch(/^rgb\(/);
    else expect(shape.fill).toBe('none');
  }
  expect(shapes.some(shape => shape.palette)).toBe(true);

  // Tab follows the look (#3080): Watch then News in the row at the top, News then Watch from top to bottom in the column of an upright phone
  // (credits live in the settings, #1233); Umkleide, Spielen, Ziele in the bar.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await settleHome(page);   // the entrance turns the icons a little, and the places are measured
  const watch = page.locator('#m-replays1'), news = page.locator('#m-news-icon');
  const column = await page.evaluate(() => matchMedia('(max-width:600px) and (orientation:portrait)').matches);
  const [first, second] = column ? [news, watch] : [watch, news];
  const [a, b] = [(await first.boundingBox())!, (await second.boundingBox())!];
  expect(column ? b.y - (a.y + a.height) : b.x - (a.x + a.width), 'the first in Tab order stands before the second').toBeGreaterThan(0);
  await first.focus();
  await page.keyboard.press(tab);
  await expect(second).toBeFocused();
  await inventory.focus();
  await page.keyboard.press(tab);
  await expect(page.locator('#m-playbig')).toBeFocused();
  await page.locator('#m-quests').focus();
  await page.keyboard.press('Enter');
  await shown(page, '#m-quests-screen');
});

test.describe('language', () => {
  test.use({ locale: 'en-US' });
  test('language selection waits for a pending storage lock before publishing the change @desktop', async ({ page }) => {
    await page.goto(BUILD);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expectBooted(page, '#m-onboard');
    await onboard(page, 'Queued language');
    await shown(page, '#m-step1');
    await page.click('#settings-button');
    await shown(page, '#m-settings');
    await page.evaluate(() => new Promise<void>(acquired => {
      void navigator.locks.request('wobble-beach-storage', () => new Promise<void>(release => {
        (window as unknown as { releaseLanguageLock: () => void }).releaseLanguageLock = release;
        acquired();
      }));
    }));
    try {
      await pickLang(page, 'German / Deutsch');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await page.evaluate(() => (window as unknown as { releaseLanguageLock: () => void }).releaseLanguageLock());
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    } finally {
      await page.evaluate(() => (window as unknown as { releaseLanguageLock?: () => void }).releaseLanguageLock?.()).catch(() => {});
    }
  });

  test('English browser starts English; the switch applies at once and survives a reload @desktop', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(BUILD);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expectBooted(page, '#m-onboard');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle(/Beach Volleyball in Your Browser/);
    await onboard(page, 'Lang');
    await shown(page, '#m-step1');
    await page.click('#settings-button');
    await shown(page, '#m-settings');
    await pickLang(page, 'German / Deutsch');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page).toHaveTitle(/Beach-Volleyball im Browser/);
    await expect(page.locator('#m-title')).toHaveText('Einstellungen');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    expect(errors).toEqual([]);
  });
});

test.describe('Spanish browser', () => {
  test.use({ locale: 'es-ES' });
  test('starts in Spanish; a newer language picked in Settings survives a reload @desktop', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(BUILD);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expectBooted(page, '#m-onboard');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page).toHaveTitle(/Vóley playa en tu navegador/);
    await expect(page.locator('#ob-new')).toHaveText(es['screens.onboard.startNew']);   // a visible Spanish label on the first screen
    await onboard(page, 'Lang');
    await shown(page, '#m-step1');
    await page.click('#settings-button');
    await shown(page, '#m-settings');
    await pickLang(page, 'Italian / Italiano');
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'it');
    expect(errors).toEqual([]);
  });
});

test.describe('language across screens', () => {
  test.use({ locale: 'en-US' });
  test('first-run random names come from the English lists @desktop', async ({ page }) => {
    await page.goto(BUILD);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expectBooted(page, '#m-onboard');
    await onboard(page, 'Names');
    await shown(page, '#m-step1');
    await openPlay(page);
    await clickTile(page, '.modebtn[data-mode="2p"]');
    await shown(page, '#m-step2');
    const german = new Set((['name.adj', 'name.noun', 'name.title', 'name.fixed'] as const).flatMap(k => de[k].flatMap(n => n.split(' '))));
    for (const k of ['name.adj', 'name.noun', 'name.title', 'name.fixed'] as const) for (const n of en[k]) for (const w of n.split(' ')) german.delete(w);
    const typed = await page.locator('#n-name1').inputValue();
    for (const w of typed.split(' ').filter(Boolean)) expect(german.has(w), `#n-name1="${typed}"`).toBe(false);
    // Stored names are checked word by word on the parsed settings, not as substrings of the raw JSON ("Kraken" contains "Krake").
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings') ?? '{}').playerNames ?? []) as string[];
    for (const v of stored) for (const w of v.split(' ')) expect(german.has(w), `stored name "${v}"`).toBe(false);
  });
});

test.describe('language switch reaches hidden screens', () => {
  test('bot vs bot pause action ends the game in both languages @desktop @mobile', async ({ page }, testInfo) => {
    const errors = collectErrors(page);
    const press = (selector: string) => testInfo.project.use.hasTouch ? page.locator(selector).tap() : page.locator(selector).click();
    await playThroughMenus(page);
    await press('#menubtn');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('Aufgeben');
    await press('#p-main');
    await shown(page, '#m-step1');
    await dismissFullscreenOffer(page);   // back from the first match: the offer's turn (#2160)
    await settleHome(page);
    await page.click('#m-playbig');
    await clickTile(page, '.modebtn[data-mode="bots"]');
    await page.click('#m-play');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await press('#menubtn');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('Match beenden');
    await page.click('#p-settings');
    await pickLang(page, 'English');
    await page.click('#m-settings-back');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('End match');
    await press('#p-resume');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await press('#menubtn');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('End match');
    await press('#p-main');
    await shown(page, '#m-step1');
    expect(errors).toEqual([]);
  });
  test('pause and main menu show the new language when returned to @desktop', async ({ page }) => {
    await playThroughMenus(page, '?wbdebug=1');
    await matchStarted(page);
    await page.keyboard.press('Escape');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('Aufgeben');
    await page.click('#p-settings');
    await shown(page, '#m-settings');
    await pickLang(page, 'English');
    await page.click('#m-settings-back');
    await shown(page, '#m-pause');
    await expect(page.locator('#p-main')).toHaveText('Give up');
    await expect(page.locator('#p-resume')).toHaveText(en['menu.pause.resume']);
  });
  test('main-menu tooltips follow a switch made in settings @desktop', async ({ page }) => {
    await page.goto(BUILD);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await onboard(page, 'Tip');
    await shown(page, '#m-step1');
    await expectIconTooltip(page, 'm-replays1', 'Zuschauen');
    await page.click('#settings-button');
    await shown(page, '#m-settings');
    await pickLang(page, 'English');
    await page.click('#m-settings-back');
    await shown(page, '#m-step1');
    await expectIconTooltip(page, 'm-replays1', 'Watch');
  });
});

test.describe('smoke', () => {
  // The real clock makes timing-dependent flows occasionally unstable on a loaded machine.
  test.describe.configure({ retries: 1 });

  test('menus, pause, settings, profile @desktop @mobile', async ({ page }) => {
    const errors = collectErrors(page);
    await playThroughMenus(page, '?wbdebug=1');
    await inPlay(page); // let the bot match run

    // Escape -> pause -> resume
    await page.keyboard.press('Escape');
    await shown(page, '#m-pause');
    await page.click('#p-resume');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);

    // Escape -> pause -> settings -> toggle sound -> back
    await page.keyboard.press('Escape');
    await shown(page, '#m-pause');
    await page.click('#p-settings');
    await shown(page, '#m-settings');
    await page.click('#settings-tab-sound');
    await page.locator('#c-sound .swt').click();
    await expect(page.locator('#c-sound .swt')).toHaveAttribute('aria-checked', 'false');
    await page.click('#m-settings-back');
    await shown(page, '#m-pause');

    // give up -> main menu -> profile menu -> own card with the statistics: no finished game yet
    await page.click('#p-main');
    await shown(page, '#m-step1');
    await dismissFullscreenOffer(page);   // back from the first match: the offer's turn (#2160)
    await settleHome(page);
    await page.click('#m-profile1'); await page.click('#pm-me');
    await shown(page, '#m-me');   // the first row of the profile menu opens the own card
    await page.click('#me-edit');
    await shown(page, '#m-profile');
    await expect(page.locator('#pf-stats')).toHaveCount(1);
    await expect(page.locator('#m-profile #pf-stats')).toHaveCount(0);   // the statistics are on the own card (#3076)
    await expect(page.locator('#pf-stats-open')).toHaveCount(0);   // the profile has no stats entry (#1235)
    await page.click('#pf-back');   // profile -> own card
    await shown(page, '#m-me');
    await expect(page.locator('#pf-stats #st-play')).toBeVisible();   // no finished match (#2881)
    await page.click('#me-back');   // own card -> menu
    await shown(page, '#m-step1');

    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('offline boot with a cloud build @desktop', async ({ page }) => {
    const errors = collectErrors(page);
    const hits: string[] = [];
    await page.route('**/api/**', r => { hits.push(r.request().url()); return r.abort('internetdisconnected'); });
    await playThroughMenus(page, '', CLOUD_BUILD);
    await expect.poll(() => hits.length, { timeout: 10_000 }).toBeGreaterThan(0); // the sync really tried
    // The failed requests are logged by the browser as network errors; the game itself raised none.
    expect(errors.filter(e => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e)), errors.join('\n')).toEqual([]);
  });

  test('touch stick drag moves the blob @mobile', async ({ page, browserName }) => {
    const errors = collectErrors(page);
    await playThroughMenus(page, '?wbdebug=1');
    await inPlay(page); // after the countdown and the serve

    // Chromium: real touch input through CDP. WebKit has no CDP and no touch-drag API, so it gets the same
    // gesture as synthetic touch pointer events (the stick listens to pointer events, see src/input/pointer.ts).
    const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
      cdp
        ? cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y!, id: 1 }] })
        : page.evaluate(([t, px, py]) => {
            const name = { touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[t as string]!;
            const at = px === undefined ? { x: 0, y: 0 } : { x: px, y: py };
            const target = (px === undefined ? document.body : document.elementFromPoint(at.x as number, at.y as number)) ?? document.body;
            target.dispatchEvent(new PointerEvent(name, {
              bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'touch', isPrimary: true,
              clientX: at.x as number, clientY: at.y as number, button: name === 'pointermove' ? -1 : 0,
            }));
          }, [type, x, y] as const);

    const before = await page.screenshot();
    // Default layout: only the stick itself takes the finger (#3247); drag to the right
    const box = (await page.locator('#stick').boundingBox())!;
    const x0 = Math.round(box.x + 40), y = Math.round(box.y + box.height / 2);
    await touch('touchStart', x0, y);
    await expect(page.locator('#stick')).toHaveClass(/active/);
    const startX = await page.evaluate(() => window.__wbDebug!.online.blobX(0));
    for (let x = x0; x <= x0 + 120; x += 20) await touch('touchMove', x, y);
    // The blob runs right while the stick is held.
    await expect.poll(() => page.evaluate(() => window.__wbDebug!.online.blobX(0)), { timeout: 10_000 }).toBeGreaterThan(startX + 20);
    await touch('touchEnd');
    // Default layout (#344): fixed, no auto-hide, so the stick stays visible at its anchor after release
    await expect(page.locator('#stick')).toHaveClass(/idle/);
    await expect(page.locator('#stick .knob')).toHaveAttribute('style', /left: 50%/);
    const after = await page.screenshot();

    const { ratio } = await diffPng(before, after);
    expect(ratio).toBeGreaterThan(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('game-over buttons respond to a tap @mobile', async ({ page }) => {
    const errors = collectErrors(page);
    await playThroughMenus(page, '?wbdebug=1');
    // Hold the score just short of the target until the overlay appears (the bot scores against the idle player)
    await expect.poll(async () => {
      await page.evaluate(() => window.__wbDebug!.setScore([0, 14]));
      return page.locator('#gameover').evaluate(e => (e as HTMLElement).hidden);
    }, { timeout: 30_000, intervals: [300] }).toBe(false);
    await expect(page.locator('#gameover')).toHaveJSProperty('hidden', false);

    // Real touch (touchstart/touchend), no synthetic click: preventDefault on touchend would swallow the click
    await page.locator('#go-new').tap();
    await expect(page.locator('#gameover')).toHaveJSProperty('hidden', true);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('menu motion', () => {
  const firstFly = (page: Page, sel: string) => page.locator(`${sel} .fly`).first().evaluate(e => {
    const c = getComputedStyle(e); return { duration: c.animationDuration, delay: c.animationDelay };
  });
  // The context of each test starts with empty storage: one load is a first open, no clear and reload (#2843).
  const startMenu = async (page: Page) => {
    await page.goto(BUILD);
    await submitOnboarding(page, 'Mira', 1); await dismissFullscreenOffer(page);
    await shown(page, '#m-step1');
  };
  test('a return to the menu flies in shorter than a first open @desktop', async ({ page }) => {
    await startMenu(page);
    expect((await firstFly(page, '#m-step1')).duration).toBe('0.5s');
    expect(await page.locator('#m-step1 .home-quick').evaluate(el => getComputedStyle(el).animationDelay)).toBe('0.08s');
    expect(await page.locator('#m-step1 .home-nav').evaluate(el => getComputedStyle(el).animationDelay)).toBe('0.16s');
    await page.click('#settings-button');
    await shown(page, '#m-settings');
    await page.click('#m-settings-back');
    await shown(page, '#m-step1');
    expect(await firstFly(page, '#m-step1')).toEqual({ duration: '0.25s', delay: '0s' });
  });
  test('the PLAY panel lifts in 200 ms, also on the way back from a lobby @desktop', async ({ page }) => {
    const card = () => page.locator('#m-sub .play-board').evaluate(e => {
      const c = getComputedStyle(e); return { duration: c.animationDuration, delay: c.animationDelay };
    });
    await startMenu(page);
    await openPlay(page);
    await shown(page, '#m-sub');
    expect(await card()).toEqual({ duration: '0.2s', delay: '0s' });
    await clickTile(page, '#oc-friend');
    await shown(page, '#m-online');
    await page.click('#ol-back');
    await shown(page, '#m-sub');
    expect(await card()).toEqual({ duration: '0.2s', delay: '0s' });
  });
  test('reduced motion lands the menu at once @desktop', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startMenu(page);
    expect(parseFloat((await firstFly(page, '#m-step1')).duration)).toBeLessThan(0.001);
  });
});


async function tiltCapability(page: Page, available = true): Promise<void> {
  await page.addInitScript(available => {
    Object.defineProperty(window, 'DeviceOrientationEvent', { configurable: true, value: available ? class extends Event {} : undefined });
  }, available);
}

const tiltSlider = (page: Page, label = 'Neigungssensibilität') => page.getByRole('slider', { name: label, exact: true });
/** The value that the tilt row shows next to its slider (#3074). */
const tiltValue = (page: Page) => page.locator('#settings-tilt output');

test('input selection mobile shares onboarding and solo choices @mobile', async ({ page }) => {
  await tiltCapability(page);
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click('#ob-new');
  const draft = page.locator('#ob-dev');
  await expect(draft.getByRole('button', { name: /Touch/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(draft.getByRole('button', { name: /Gamepad/ })).toBeDisabled(); // listed, no pad connected
  await expect(draft.locator('.strip-opt[aria-pressed="true"]')).toHaveCount(1);
  await draft.getByRole('button', { name: /Neigung/ }).click();
  await expect(draft.getByRole('button', { name: /Neigung/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(draft.getByRole('button', { name: /Touch/ })).toHaveAttribute('aria-pressed', 'false');
  await finishOnboarding(page, 'Mobile Inputs');
  await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await expect(page.locator('#c-devs .chip.on')).toHaveCount(1);
  await expect(page.locator('#c-devs').getByRole('button', { name: /Neigung/ })).toHaveAttribute('aria-pressed', 'true');
  await page.click('#m-settings-back');
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await expect(page.locator('#m-input')).toBeHidden();
  await page.click('#m-back'); await page.click('#settings-button');
  await page.click('#settings-tab-input');
  await expect(page.locator('#c-devs .chip.on')).toHaveCount(1);
});

for (const available of [true, false]) {
  test(`tilt sensitivity is editable only in Settings (${available}) @mobile`, async ({ page }) => {
    const errors = collectErrors(page);
    await tiltCapability(page, available);
    await page.goto(BUILD);
    await expectBooted(page, '#m-onboard');
    const check = async (value = '5') => {
      await expect(tiltSlider(page)).toHaveCount(available ? 1 : 0);
      if (available) { await expect(tiltSlider(page)).toBeVisible(); await expect(tiltSlider(page)).toHaveValue(value); await expect(tiltValue(page)).toHaveText(value); }
    };
    await expect(tiltSlider(page)).toHaveCount(0);
    await onboard(page, 'Tilt');
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    // Settings shows the tilt row only while tilt is the selected input.
    const tiltChip = page.locator('#c-devs').getByRole('button', { name: /Neigung/ });
    if (available) {
      await expect(tiltSlider(page)).toHaveCount(0);
      await tiltChip.click();
      await expect(tiltChip).toHaveAttribute('aria-pressed', 'true');
    }
    await check();
    if (available) {
      await tiltSlider(page).focus();
      // One more step at each end proves that the value stops there.
      for (const [end, beyond, value] of [['Home', 'ArrowLeft', '1'], ['End', 'ArrowRight', '10']] as const) {
        await page.keyboard.press(end);
        await check(value);
        await page.keyboard.press(beyond);
        await check(value);
      }
      await tiltSlider(page).fill('5');
      await check('5');
      await page.keyboard.press('ArrowRight');
    }
    await check('6');
    if (available) {
      await tiltSlider(page).fill('8');
      await expect(tiltValue(page)).toHaveText('8');
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).tiltSensitivity)).toBe(8);
      await pickLang(page, 'English');
      await page.click('#settings-tab-input');
      await expect(tiltSlider(page, 'Tilt sensitivity')).toHaveValue('8');
      await expect(tiltValue(page)).toHaveText('8');
      await pickLang(page, 'German / Deutsch');
      await page.click('#settings-tab-input');
    }
    await page.click('#m-settings-back');
    // Creating and switching profiles must preserve the shared device preference.
    await page.click('#m-profile1'); await page.click('#pm-new'); await page.click('#np-create');
    await page.click('#m-profile1');
    const tiltRow = page.locator('#pm-board [data-pick]').filter({ hasText: 'Tilt' });
    const tiltId = (await tiltRow.getAttribute('data-pick'))!;
    // Saves queue behind the storage lock and a reload drops the waiting ones (#2917). Tilt was active before the new profile too,
    // so first see the new profile stored: only then does the stored Tilt prove the switch back.
    const storedActive = () => page.evaluate(() => localStorage.getItem('bv.activeProfile') ?? '');
    await expect.poll(async () => ['', tiltId].includes(await storedActive())).toBe(false);
    await tiltRow.click();
    await expect.poll(storedActive).toBe(tiltId);
    await page.reload();
    await dismissDueFullscreenOffer(page);   // no match played yet, so the reload brings the offer (#2160)
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    await check('8');
    await page.click('#m-settings-back');
    await allowLocalModes(page);
    await openPlay(page);
    await clickTile(page, '.modebtn[data-mode="tournament"]');
    await expect(tiltSlider(page)).toHaveCount(0);
    await page.click('#t-players > .slot.add');
    await page.click('#t-start');
    await expect(tiltSlider(page)).toHaveCount(0);
    for (const side of [0, 1]) await page.locator(`#t-dev-${side}`).getByRole('button', { name: /Touch/ }).click();
    await page.click('#t-go');
    await page.keyboard.press('Escape');
    await shown(page, '#m-pause');
    await expect(tiltSlider(page)).toHaveCount(0);
    await page.click('#p-settings');
    await shown(page, '#m-settings');
    await expect(tiltSlider(page)).toHaveCount(0);
    // #2439, #2457: a tournament match is two people at one device, so no side is offered tilt and no slider shows.
    await expect(page.locator('#c-settings-dev1').getByRole('button', { name: /Neigung/ })).toHaveCount(0);
    await expect(tiltSlider(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('tilt sensitivity changed in pause affects the running match @mobile', async ({ page }) => {
  await tiltCapability(page);
  // A fixed RNG needs a pinned ball: choosing a different random style would otherwise loop.
  await bootPage(page, { preset: { 'bv.settings': JSON.stringify({ ballChoice: 2 }) }, clock: 'deterministic', url: BUILD + '?wbdebug=1' });
  await page.evaluate(() => window.__tick(5));
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.click('#ob-new'); await page.fill('#ob-name', 'Tilt');
  await page.locator('#ob-dev .strip-opt', { hasText: 'Neigung' }).click();
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(220));
  const angle = (degrees: number) => page.evaluate(degrees => {
    const event = new Event('deviceorientation');
    Object.assign(event, { beta: degrees, gamma: degrees });
    dispatchEvent(event); window.__tick(1);
  }, degrees);
  const x = () => page.evaluate(() => window.__wbDebug!.online.blobX(0));
  await angle(0);
  const initial = await x();
  await angle(9);
  const beforePause = await x(), defaultMovement = beforePause - initial;
  expect(defaultMovement).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__tick(1));
  await page.click('#p-settings');
  await page.click('#settings-tab-input');
  await tiltSlider(page).fill('10');
  await expect(tiltValue(page)).toHaveText('10');
  await page.click('#m-settings-back');
  await shown(page, '#m-pause');
  await page.click('#p-resume');
  await page.evaluate(() => window.__tick(121));   // 3, 2, 1 (#2966), then play
  await angle(0);
  expect(await x()).toBe(beforePause); // a restart would reset the position
  await angle(9);
  expect((await x()) - beforePause).toBeCloseTo(defaultMovement * 2, 8);
});

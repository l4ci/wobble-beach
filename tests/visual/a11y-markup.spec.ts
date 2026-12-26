import { bootPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './errors';
import { settleHome } from './menu-entry';
import { PRESETS } from './presets';
import { contrast, parseColor } from '../support/contrast';
import { expectBooted } from './wait-for-state';
import { focusMark } from '../support/focus-mark';
import { stubApi } from '../support/cloud-api';

// Accessibility markup of the production build (#831, #833, #836, #837, #839, #841). No pixels are compared.
const BUILD = '/dist/index.html';

/** Starts on the home screen with an existing profile, independent of the onboarding views. */
async function home(page: Page): Promise<void> {
  // bootPage polls the hook from the runner: page.waitForFunction polls on the page's animation frames, which the
  // deterministic clock freezes, so a hook that mounts after the load event was never seen (#2190).
  await bootPage(page, { preset: PRESETS.player, clock: 'deterministic', url: BUILD + '?wbdebug=1' });
  await page.evaluate(() => window.__tick(5));
  await expectBooted(page);
  await settleHome(page);
}

// Under gate load the app can mount after the load event; a wait that polls on the page's frozen animation frames then
// never looks again (#2190). Holding back the chunk that installs the hook makes that order certain.
test('home() still boots when the app mounts after the load event (#2190) @desktop', async ({ page }) => {
  let held = 0;
  await page.route('**/assets/wiring-*.js', async route => { held++; await new Promise(r => setTimeout(r, 1_000)); await route.continue(); });
  await home(page);
  expect(held, 'the chunk that installs the hook was held back').toBeGreaterThan(0);
  expect(await page.evaluate(() => !!window.__wbDebug)).toBe(true);
});

test('menu screens: zoom allowed, main landmark, h1 title, dialog card, hidden page behind (#831 #833 #839 #841) @desktop', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  await expect(page.locator('main#menu')).toHaveCount(1);
  for (const id of ['wrap', 'version']) await expect(page.locator('#' + id)).not.toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#m-inv1')).not.toHaveAttribute('aria-describedby', /.+/);
  await page.click('#settings-button'); await page.click('#settings-credits');   // the credits live in the settings (#1233)
  await expect(page.locator('#m-credits')).toHaveJSProperty('hidden', false);
  await expect(page.locator('h1#m-title')).toBeVisible();
  await expect(page.locator('#m-credits')).toHaveAttribute('role', 'dialog');
  await expect(page.locator('#m-credits')).toHaveAccessibleName(/\S/);
  for (const id of ['wrap', 'help', 'version']) await expect(page.locator('#' + id)).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#toast')).toHaveAttribute('role', 'status');
  await expect(page.locator('#toast')).toHaveAttribute('aria-live', 'polite');
  expect(errors).toEqual([]);
});

test('profile card: dialog name, name input and dice button are named (#836 #839) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#m-profile1'); await page.click('#pm-me'); await page.click('#me-edit');
  await expect(page.locator('#m-profile')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-profile')).toHaveAccessibleName(/\S/);
  await expect(page.locator('#pf-name')).toHaveAccessibleName('Name');
  await expect(page.locator('#pf-rnd')).toHaveAccessibleName('Random name');
});

test('the match canvas is an image with a name and zoom is locked while it is the surface (#831 #837) @desktop', async ({ page }) => {
  await page.goto(BUILD);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  // The canvas attributes are static HTML. Wait for startup before hiding the menu, otherwise
  // boot's openMenu('start') can reopen onboarding after this test switches to the match surface.
  await expectBooted(page, '#m-onboard');
  await expect(page.locator('canvas#c')).toHaveAttribute('role', 'img');
  await expect(page.locator('canvas#c')).toHaveAttribute('aria-label', 'Beach volleyball match');
  await page.evaluate(() => document.getElementById('menu')!.classList.add('hidden'));
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /user-scalable=no/);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/);
  await page.evaluate(() => document.getElementById('menu')!.classList.remove('hidden'));
  await expect(page.locator('meta[name=viewport]')).not.toHaveAttribute('content', /user-scalable/);
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/);
});

/** Keyboard focus on one control: its border (or a tab's inner edge) before and with focus, its outline and its own fill. */
async function focusLook(page: Page, selector: string): Promise<{ outline: string; rest: string; focused: string; fill: string; token: string }> {
  return page.evaluate(sel => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`no control ${sel}`);
    const tab = el.getAttribute('role') === 'tab', edgeOf = el.classList.contains('inv-main') ? el.parentElement! : el;
    const edge = (): string => tab ? (getComputedStyle(el).boxShadow.match(/rgba?\([^)]+\)/)?.[0] ?? 'none') : getComputedStyle(edgeOf).borderTopColor;
    if (document.activeElement === el) el.blur();
    const rest = tab ? getComputedStyle(el.parentElement!).borderTopColor : edge();
    el.focus();
    return { outline: getComputedStyle(el).outlineStyle, rest, focused: edge(), fill: getComputedStyle(edgeOf).backgroundColor,
      token: getComputedStyle(document.documentElement).getPropertyValue('--focus').trim() };
  }, selector);
}

const hex = (css: string): string => '#' + parseColor(css).map(v => v.toString(16).padStart(2, '0')).join('');

/** One focus colour on the control's own border, no outline ring, 3:1 against the unfocused border and a plain own fill (#2321, #835). */
function expectFocusEdge(look: Awaited<ReturnType<typeof focusLook>>, name: string): void {
  expect(look.outline, `${name}: no outline ring`).toBe('none');
  expect(hex(look.focused), `${name}: border in the focus colour`).toBe(look.token);
  expect(contrast(parseColor(look.focused), parseColor(look.rest)), `${name}: against the unfocused border`).toBeGreaterThanOrEqual(3);
  if (!look.fill.startsWith('rgba') || !/,\s*0\)$/.test(look.fill)) expect(contrast(parseColor(look.focused), parseColor(look.fill)), `${name}: against its own fill`).toBeGreaterThanOrEqual(3);
}

test('keyboard focus recolours the border of card controls in one focus colour (#2321 #835) @desktop', async ({ page }) => {
  await home(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toHaveJSProperty('hidden', false);
  await page.click('#settings-tab-input'); // the first chip lives on the Input tab
  // A click picks a chip but adds no focus mark (AC-6).
  const picked = page.locator('#m-settings .chip:not(.on)').first();
  await picked.click();
  expect(await focusMark(picked), 'click: no focus mark').toBe('none');
  // A key press first, so a script focus counts as keyboard focus (:focus-visible); Safari's Tab skips buttons by default.
  await page.keyboard.press('Tab');
  for (const sel of ['#m-settings .chip:not(.on)', '#m-settings [role=tab][aria-selected=false]', '#m-settings .pclose'])
    expectFocusEdge(await focusLook(page, sel), sel);
  await page.click('#settings-tab-general');
  await page.keyboard.press('Tab');
  expectFocusEdge(await focusLook(page, '#settings-credits'), 'button');
  // A text link has no border: it keeps a visible outline (AC-5).
  await page.click('#settings-credits');
  await page.keyboard.press('Tab');
  const link = await page.evaluate(() => { const a = document.querySelector<HTMLElement>('#m-credits a[href]')!; a.focus(); return getComputedStyle(a).outlineStyle; });
  expect(link).toBe('solid');
});

test('home and wardrobe: focus recolours the border, a worn tile keeps its halo (#2321) @desktop', async ({ page }) => {
  await home(page);
  // A key press first, so a script focus counts as keyboard focus.
  await page.keyboard.press('Tab');
  expectFocusEdge(await focusLook(page, '#m-profile1'), 'profile pill');
  expectFocusEdge(await focusLook(page, '#m-playbig'), 'play button');
  await page.click('#m-inv1');
  // The Balls tab holds a worn tile. A DOM click: a pointer click on the tab timed out under the frozen clock.
  await page.locator('[data-chip="ball"]').evaluate(b => (b as HTMLElement).click());
  await expect(page.locator('#inv-grid .inv-tile.on')).toHaveCount(1);
  await page.keyboard.press('Tab');
  expectFocusEdge(await focusLook(page, '#inv-grid .inv-tile:not(.on,.picked) > .inv-main'), 'wardrobe tile');
  const worn = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('#inv-grid .inv-tile.on > .inv-main')!; b.focus();
    const t = getComputedStyle(b.parentElement!); return { border: t.borderTopColor, halo: t.boxShadow };
  });
  expect(hex(worn.border), 'worn tile with focus: focus border').toBe(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--focus').trim()));
  expect(worn.halo, 'worn tile with focus: blue halo stays').toContain('rgb(39, 117, 214)');
});

/** Focuses every visible focusable control of the menu and the app controls and returns those without a focus mark. */
async function unmarked(page: Page): Promise<string[]> {
  let checked = 0;
  await page.keyboard.press('Tab');   // keyboard modality, so a script focus counts as keyboard focus
  const count = await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>(':is(#menu,#app-controls) :is(button,a[href],input:not([type=hidden]),select,textarea,[tabindex="0"])')]
      .filter(el => !el.matches(':disabled') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
    document.querySelectorAll('[data-focus-audit]').forEach(el => el.removeAttribute('data-focus-audit'));
    all.forEach((el, i) => { el.dataset.focusAudit = String(i); });
    return all.length;
  });
  const missing: string[] = [];
  for (let i = 0; i < count; i++) {
    const control = page.locator(`[data-focus-audit="${i}"]`);
    if (!await control.evaluate(el => { (el as HTMLElement).focus({ preventScroll: true }); return document.activeElement === el; })) continue;
    checked++;
    if (await focusMark(control) === 'none') missing.push(await control.evaluate(el => el.id ? '#' + el.id : `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`));
  }
  expect(checked, 'controls checked').toBeGreaterThan(0);
  return missing;
}

// Every focusable control keeps a visible focus mark: a bordered one its magenta border, any other an outline (#2321 AC-5).
for (const [name, open] of [
  ['home', []], ['settings', ['#settings-button']], ['credits', ['#settings-button', '#settings-credits']], ['own profile', ['#m-profile1', '#pm-me']], ['profile editor', ['#m-profile1', '#pm-me', '#me-edit']],
  ['stats', ['#m-profile1', '#pm-me', '#me-stats']], ['wardrobe', ['#m-inv1']], ['replays', ['#m-replays1']], ['play', ['#m-playbig']],
  ['quests', ['#m-quests']], ['achievements', ['#m-ach1']],
] as const) {
  test(`${name}: every focusable control shows a focus mark (#2321) @desktop`, async ({ page }) => {
    await home(page);
    for (const sel of open) await page.click(sel);
    const missing = await unmarked(page);
    // Each tab of the open card shows other controls.
    for (const tab of await page.locator('#menu .cv:not([hidden]) [role=tab]').all()) {
      await tab.evaluate(el => (el as HTMLElement).click());
      missing.push(...await unmarked(page));
    }
    expect([...new Set(missing)]).toEqual([]);
  });
}

test('onboarding: one visible h1 and a named dialog on every view (#891 #933) @desktop @mobile', async ({ page }) => {
  await stubApi(page, { answer: route => route.request().url().endsWith('/account/login') ? route.fulfill({ status: 202, json: { status: 'sent' } }) : undefined });
  await page.goto('/dist-cloud/index.html');
  const card = page.locator('#m-onboard');
  async function heading(id: string): Promise<void> {
    await expect(page.locator('h1:visible')).toHaveCount(1);
    const own = page.locator('#' + id);
    await expect(own).toBeVisible();
    await expect(card).toHaveAccessibleName(id === 'ob-heading' ? 'Wobble Beach' : (await own.textContent())!);
    await expect(card).toHaveAttribute('aria-labelledby', id);
  }
  await expect(card).toHaveJSProperty('hidden', false);
  await heading('ob-heading');
  await page.click('#ob-new');
  await heading('ob-profile-heading');
  await expect(page.locator('#m-title')).toBeHidden();
  await page.click('#ob-back');
  await heading('ob-heading');
  await page.click('#ob-login');
  await heading('ob-login-heading');
  await page.fill('#ob-email', 'a@b.test');
  await page.click('#ob-login-send');
  await expect(page.locator('#ob-mail')).toBeVisible();
  await heading('ob-mail-heading');
  await page.click('#ob-login-back');
  await heading('ob-heading');
});

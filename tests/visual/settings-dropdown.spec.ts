import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { BOOT_TIMEOUT_MS } from './wait-for-state';
import { languageOptions } from './settings-lang';
import { installMenuPad, type MenuPad } from '../support/menu-pad';

// The language dropdown and the point sound strip on the real Settings screen (#1092): the menu navigation, the gamepad,
// the panel animation and the preview sound must all work with the list, not only the library case.
type NodeWindow = Window & { __nodes: number };

async function boot(page: Page): Promise<MenuPad> {
  await seedPage(page, { preset: PRESETS.player }, () => {
    Object.assign(window, { __nodes: 0 });
    // The counts below are effect previews only: menu sounds (#2299) and the menu music (#2315) are turned down to zero.
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, uiVolume: 0, musicVolume: 0 }));
    // Counts the sound sources the app starts, to see whether a preview played.
    for (const name of ['createOscillator', 'createBufferSource'] as const) {
      const orig = AudioContext.prototype[name] as () => AudioNode;
      (AudioContext.prototype as unknown as Record<string, () => AudioNode>)[name] = function (this: AudioContext) { (window as unknown as NodeWindow).__nodes++; return orig.call(this); };
    }
  });
  const pad = await installMenuPad(page);
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-playbig')).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  return pad;
}
const nodes = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as NodeWindow).__nodes);

const lang = '#c-lang .dd-btn', sound = '#c-point-sound .strip-opt';

test('keyboard: arrows keep the list open and move, letters jump, Enter picks, Tab and Escape close @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await expect(page.locator('#m-settings')).toBeVisible();
  const b = page.locator(lang);
  await b.focus();
  await b.press('ArrowDown');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  const first = await b.getAttribute('aria-activedescendant');
  await b.press('ArrowUp');
  await expect(b).toBeFocused();
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  expect(await b.getAttribute('aria-activedescendant')).not.toBe(first);
  await b.press('End');
  await expect(page.locator('#c-lang [role="option"]').last()).toHaveClass(/active/);
  await b.press('Home');
  await expect(page.locator('#c-lang [role="option"]').first()).toHaveClass(/active/);
  await b.press('Tab');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await b.focus();
  await b.press('Enter');
  await b.press('Escape');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(b).toBeFocused();
  await b.press('Space');
  await b.press('t');   // letters match the label start, the English name since #1233; 't' is unique (Turkish / Türkçe)
  await b.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
  await expect(page.locator(lang)).toBeFocused();
  await expect(page.locator(lang + ' .dd-val')).toHaveText('Türkçe');   // the active language in its own name only (#2163)
});

test('gamepad: A opens, up and down move the highlight, A picks and B closes only the list @desktop', async ({ page }) => {
  const pad = await boot(page);
  await page.click('#settings-button');
  await page.locator(lang).focus();
  await pad.tap(0);
  await expect(page.locator(lang)).toHaveAttribute('aria-expanded', 'true');
  const start = await page.locator(lang).getAttribute('aria-activedescendant');
  await pad.tap(12);
  await expect(page.locator(lang)).toBeFocused();
  await expect(page.locator(lang)).toHaveAttribute('aria-expanded', 'true');
  expect(await page.locator(lang).getAttribute('aria-activedescendant')).not.toBe(start);
  await pad.tap(13);
  await expect(page.locator(lang)).toHaveAttribute('aria-activedescendant', start!);
  await pad.tap(1);
  await expect(page.locator(lang)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#m-settings')).toBeVisible();
  await pad.tap(0);
  await pad.tap(12);
  await pad.tap(0);
  await expect(page.locator(lang)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator(lang + ' .dd-val')).toHaveText('Deutsch');   // the active language in its own name only (#2163)
});

test('point sound: one preview per pick with sound on, none with sound off @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  await page.click('#settings-tab-sound');
  const pickSound = async (name: string): Promise<void> => { await page.locator('#c-point-sound').getByRole('button', { name, exact: true }).click(); };
  await expect(page.locator('#c-sound .swt')).toHaveAttribute('aria-checked', 'false');
  await page.locator(sound, { hasText: 'Bell' }).press('Enter');   // by keyboard: Safari does not focus a clicked button, and the redraw must keep the focus
  await page.waitForTimeout(400);   // negative: no preview may start with sound off, so the elapsed time is the assertion
  expect(await nodes(page)).toBe(0);
  await expect(page.locator(sound, { hasText: 'Bell' })).toBeFocused();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain('bell');
  await page.click('#c-sound .swt');
  await expect(page.locator('#c-sound .swt')).toHaveAttribute('aria-checked', 'true');
  const before = await nodes(page);
  await pickSound('Whistle');
  await expect.poll(() => nodes(page)).toBeGreaterThan(before);
  const once = await nodes(page);
  await page.waitForTimeout(600);   // negative: the pick must not preview a second time, so the elapsed time is the assertion
  expect(await nodes(page)).toBe(once);
  await expect(page.locator(sound + '[aria-pressed=true]')).toHaveText('Whistle');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain('whistle');
});

test('the list opened while the panel animates stays under its button, and closes when Settings closes @desktop', async ({ page }) => {
  await boot(page);
  await page.click('#settings-button');
  const b = page.locator(lang);
  await b.press('Enter');   // right after the panel opens, inside its 200 ms animation
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  const gap = async (): Promise<number> => page.evaluate(() => {
    const btn = document.querySelector('#c-lang .dd-btn')!.getBoundingClientRect(), list = document.querySelector('#c-lang .dd-list')!.getBoundingClientRect();
    return Math.max(Math.abs(list.left - btn.left), Math.min(Math.abs(list.top - btn.bottom - 4), Math.abs(list.bottom - btn.top + 4)));
  });
  expect(await gap()).toBeLessThan(6);
  // The panel animation ends (200 ms) and the list re-places itself on `animationend`: poll the very value asserted instead of sleeping.
  await expect.poll(gap, { timeout: BOOT_TIMEOUT_MS }).toBeLessThan(2);
  await page.goBack();
  await expect(page.locator('#m-settings')).toBeHidden();
  await expect(page.locator('#c-lang .dd-list')).toHaveAttribute('hidden', '');
  await expect(page.locator(lang)).toHaveAttribute('aria-expanded', 'false');
});

for (const [preferences, expected] of [[['fr', 'de'], 'fr'], [['pl-PL', 'fr-FR', 'en'], 'pl'], [['tr-TR', 'da-DK', 'en'], 'tr'], [['es', 'it', 'en'], 'es'], [['da', 'en'], 'da'], [['sv-SE', 'nl', 'de'], 'de'], [['sv-SE', 'nl'], 'en']] as const) {
  test(`all eight languages are offered; preferences ${preferences.join(',')} preload ${expected} @desktop @mobile`, async ({ page }) => {
    const tables: string[] = [];
    page.on('request', request => {
      const code = /\/assets\/lang-([a-z]+)-/.exec(request.url())?.[1];
      if (code) tables.push(code);
    });
    await seedPage(page, { preset: PRESETS.player }, ({ preferences }) => {
      Object.defineProperty(navigator, 'language', { value: preferences[0] });
      Object.defineProperty(navigator, 'languages', { value: preferences });
    }, { preferences });
    await page.goto('/dist/index.html');
    await expect(page.locator('#boot-loading')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('lang', expected);
    // German and English have no fallback chain: exactly the chosen table, as before. The six newer languages load their own table first, then en and de as the catalogue fallback; no other language loads.
    if (expected === 'de' || expected === 'en') expect([...new Set(tables)]).toEqual([expected]);
    else {
      expect(tables[0]).toBe(expected);
      expect([...new Set(tables)].filter(code => code !== expected && code !== 'en' && code !== 'de')).toEqual([]);
    }
    await page.click('#settings-button');
    await page.locator(lang).click();
    await expect(page.locator('#c-lang [role="option"]')).toHaveText(languageOptions(expected));
    await expect(page.locator('head link[rel="alternate"]')).toHaveCount(9);
    await expect(page.locator('head link[hreflang="es"], head link[hreflang="it"], head link[hreflang="fr"], head link[hreflang="pl"], head link[hreflang="tr"], head link[hreflang="da"]')).toHaveCount(6);
  });
}

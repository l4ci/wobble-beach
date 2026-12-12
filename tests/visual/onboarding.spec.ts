import { dismissDueFullscreenOffer } from '../support/first-match';
import { seedPage } from './boot-page';
import { dismissFullscreenOffer } from './menu-entry';
import { finishAnimations } from './scenarios';
import { expect, test, type Page } from '@playwright/test';
import { expectBooted } from './wait-for-state';
import { languageOptions } from './settings-lang';

test.use({ locale: 'de-DE' });

/** The brand box spans the full width since the Lobby home (#1126), so measure what it shows: the logo and the tagline. */
async function brandInk(page: Page) {
  return page.evaluate(() => {
    const logo = document.querySelector('#m-brand .menu-brand .logo')!, sub = document.querySelector('#m-brand .menu-brand .menu-subtitle');
    const ink = (el: Element) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };   // the glyphs, not a full-width block
    const boxes = [...logo.children].map(ink);
    if (sub) boxes.push(ink(sub));
    const x = Math.min(...boxes.map(b => b.left)), y = Math.min(...boxes.map(b => b.top));
    return { x, y, width: Math.max(...boxes.map(b => b.right)) - x, height: Math.max(...boxes.map(b => b.bottom)) - y };
  });
}

test('welcome language preserves the draft and persists into Settings @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await expectBooted(page, '#m-onboard');
  await page.click('#ob-new');
  const language = page.getByRole('combobox', { name: 'Sprache', exact: true });
  await expect(language).toHaveValue('de');
  await expect(language.locator('option')).toHaveText(languageOptions('de'));
  await page.fill('#ob-name', '  Draft name  ');
  await page.selectOption('#ob-country', 'FR');
  await page.locator('#ob-color').getByRole('button', { name: 'Gelb', exact: true }).click();
  const inputs = page.locator('#ob-dev button:not([disabled]):not([aria-disabled="true"])');
  await inputs.first().click();
  const choices = await inputs.evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-pressed')));
  await language.focus();
  await page.keyboard.press('e');
  const english = page.getByRole('combobox', { name: 'Language', exact: true });
  await expect(english).toHaveValue('en');
  await expect(english).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#ob-go')).toHaveText("Let's go");
  await expect(page.locator('#ob-name')).toHaveValue('  Draft name  ');
  await expect(page.locator('#ob-country')).toHaveValue('FR');
  await expect(page.locator('#ob-color .on')).toHaveAttribute('title', 'Yellow');
  expect(await inputs.evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-pressed')))).toEqual(choices);
  await page.selectOption('#ob-country', 'GB');
  await expect(english).toHaveValue('en');
  await page.fill('#ob-name', '');
  await english.selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('#ob-name')).toHaveValue('');
  await page.fill('#ob-name', 'Final name');
  await page.locator('#ob-lang').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-lang')).toBeHidden();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]?.name)).toBe('Final name');
  await page.reload();
  await expect(page.locator('#m-profile1')).toContainText('Final name');
  await dismissDueFullscreenOffer(page);   // no first match was played, so the reload brings the offer (#2160)
  await page.click('#settings-button');
  await expect(page.locator('#c-lang .dd-val')).toHaveText('English');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities')!)[0])).toMatchObject({ name: 'Final name', color: 'Gelb', country: 'GB' });
  expect(await page.locator('#c-devs button:not([disabled]):not([aria-disabled="true"])').evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-pressed')))).toEqual(choices);
});

async function canvasHasColor(page: Page, rgb: readonly number[]): Promise<boolean> {
  return page.locator('#c').evaluate((element, rgb) => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === rgb[0] && pixels[i + 1] === rgb[1] && pixels[i + 2] === rgb[2]) count++;
    }
    return count > 20;
  }, rgb);
}

test('welcome color previews the draft immediately without saving it @desktop @mobile', async ({ page }) => {
  await seedPage(page, { preset: { 'bv.settings': JSON.stringify({ playerColor: 'Blau', lang: 'en' }) } });
  await page.goto('/dist/index.html');
  await expectBooted(page, '#m-onboard');
  await page.click('#ob-new');
  await expect(page.locator('#ob-lang')).toHaveValue('en');
  await expect(page.locator('#ob-country')).toHaveValue('DE');
  await expect(page.locator('#ob-color .on')).toHaveAttribute('title', 'Orange');
  const profilesBefore = await page.evaluate(() => localStorage.getItem('bv.identities'));
  await expect.poll(() => canvasHasColor(page, [255, 122, 26])).toBe(true);
  await page.fill('#ob-name', 'Color draft');
  await page.selectOption('#ob-country', 'FR');
  const inputs = page.locator('#ob-dev button:not([disabled]):not([aria-disabled="true"])');
  await inputs.first().click();
  const choices = await inputs.evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-pressed')));
  for (const [name, rgb] of [['Yellow', [255, 210, 31]], ['Green', [46, 204, 113]], ['Blue', [47, 140, 255]]] as const) {
    const choice = page.locator('#ob-color').getByRole('button', { name, exact: true });
    await choice.click();
    await expect(choice).toHaveClass(/\bon\b/);
    await expect.poll(() => canvasHasColor(page, rgb), { message: `canvas previews ${name}` }).toBe(true);
    await expect(page.locator('#ob-name')).toHaveValue('Color draft');
    await expect(page.locator('#ob-country')).toHaveValue('FR');
    expect(await inputs.evaluateAll(buttons => buttons.map(b => b.getAttribute('aria-pressed')))).toEqual(choices);
  }
  await page.locator('#ob-color').getByRole('button', { name: 'Yellow', exact: true }).click();
  await page.locator('#ob-lang').selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect.poll(() => canvasHasColor(page, [255, 210, 31])).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playerColor)).toBe('Blau');
  expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBe(profilesBefore);
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-lang')).toBeHidden();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]?.color)).toBe('Gelb');
  await expect.poll(() => canvasHasColor(page, [255, 210, 31])).toBe(true);
});

test('welcome language and continue control fit a narrow viewport @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/dist/index.html');
  await expect(page.locator('#ob-new')).toBeVisible();
  await page.click('#ob-new');
  for (const lang of ['en', 'de']) {
    await page.locator('#ob-lang').selectOption(lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    for (const selector of ['#ob-lang', '#ob-back', '#ob-country', '#ob-go']) {
      const element = page.locator(selector);
      await element.scrollIntoViewIfNeeded();
      const box = (await element.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.y + box.height).toBeLessThanOrEqual(568);
    }
    // The scrolling card has no sideways overflow; #cardwrap itself does not count, the close X overhangs its corner by design (#1112, #2309).
    expect(await page.locator('#m-onboard').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('onboarding opens on a start screen with the logo and two choices @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-start')).toBeVisible();
  await expect(page.locator('#ob-start').getByRole('img', { name: 'Wobble Beach' })).toBeVisible();
  await expect(page.locator('#ob-new')).toHaveText('Jetzt spielen');
  await expect(page.locator('#ob-login')).toHaveText('Schon ein Konto - anmelden');
  await expect(page.locator('#ob-profile')).toBeHidden();
  await expect(page.locator('#ob-loginview')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBeNull();
});

test('Play now opens the profile form and Back returns to the start screen @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.click('#ob-new');
  await expect(page.locator('#ob-profile')).toBeVisible();
  await expect(page.locator('#ob-start')).toBeHidden();
  await expect(page.locator('#ob-name')).toBeVisible();
  await page.click('#ob-back');
  await expect(page.locator('#ob-start')).toBeVisible();
  await expect(page.locator('#ob-profile')).toBeHidden();
});

test('login opens the e-mail view and Back returns to the start screen @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.click('#ob-login');
  await expect(page.locator('#ob-loginview')).toBeVisible();
  await expect(page.locator('#ob-start')).toBeHidden();
  await expect(page.locator('#ob-email')).toBeVisible();
  await page.fill('#ob-email', 'not-an-address');
  await page.click('#ob-login-send');
  await expect(page.locator('#ob-mail')).toBeHidden();
  await page.click('#ob-login-back');
  await expect(page.locator('#ob-start')).toBeVisible();
  await expect(page.locator('#ob-loginview')).toBeHidden();
});

// Escape and pad B do what the on-screen Back does in the inner views; on the start view, which has no Back, they do nothing (#2306).
test('Escape and pad B go back from the profile and login views and do nothing on the start view (#2306) @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { onboardPad: pad });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await page.goto('/dist/index.html');
  await expect(page.locator('#ob-start')).toBeVisible();
  /** One press and release of pad B (button 1), each held for two frames so the menu poll sees the edge. */
  const padB = () => page.evaluate(async () => {
    const pad = (window as unknown as { onboardPad: { buttons: { pressed: boolean; value: number }[] } }).onboardPad;
    const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    pad.buttons[1] = { pressed: true, value: 1 }; await frames();
    pad.buttons[1] = { pressed: false, value: 0 }; await frames();
  });
  const startShown = async () => { await expect(page.locator('#ob-start')).toBeVisible(); await expect(page.locator('#ob-profile')).toBeHidden(); await expect(page.locator('#ob-loginview')).toBeHidden(); };

  await page.keyboard.press('Escape');
  await startShown();
  await expect(page.locator('#m-onboard')).toBeVisible();
  await padB();
  await startShown();
  // Pad up from the start action reaches the shared language dropdown above the card (#2318).
  await page.locator('#ob-new').focus();
  await page.evaluate(async () => {
    const pad = (window as unknown as { onboardPad: { buttons: { pressed: boolean; value: number }[] } }).onboardPad;
    const frames = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    pad.buttons[12] = { pressed: true, value: 1 }; await frames();
    pad.buttons[12] = { pressed: false, value: 0 }; await frames();
  });
  await expect(page.locator('#ob-lang')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#ob-lang')).toBeFocused();

  await page.click('#ob-new');
  await expect(page.locator('#ob-profile')).toBeVisible();
  // As on every screen, Escape in a text field stays with the field (input/keyboard.ts); here the focus is on no field.
  await page.keyboard.press('Escape');
  await startShown();

  await page.click('#ob-new');
  await expect(page.locator('#ob-profile')).toBeVisible();
  await padB();
  await startShown();

  await page.click('#ob-login');
  await expect(page.locator('#ob-loginview')).toBeVisible();
  await page.keyboard.press('Escape');
  await startShown();
});

// The start card centres with no home brand behind it (#2166); the brand shows on the home screen after onboarding.
test('start explains the game, translates the brand and carries language into the profile (#932) @desktop @mobile', async ({ page }, info) => {
  // Pin the LAN tagline, whose German and English texts differ (#1036).
  await page.addInitScript(() => { Math.random = () => 1 / 32; });
  await page.goto('/dist/index.html');
  await page.locator('#boot-loading').waitFor({ state: 'detached' });
  await expect(page.locator('#ob-new')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  const metrics = await page.evaluate(() => {
    const explanation = document.querySelector('#ob-explanation')?.textContent ?? '';
    return { visibleH1: [...document.querySelectorAll('h1')].filter(el => el.getBoundingClientRect().height > 0).length,
      explanationSentences: explanation.match(/[.!?](?:\s|$)/g)?.length ?? 0 };
  });
  console.log('ONBOARDING_METRICS', info.project.name, JSON.stringify(metrics));
  await page.screenshot({ path: info.outputPath('start.png') });
  // No second logo, version or tagline behind the card: the card carries the logo (#2166).
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#ob-explanation')).toContainText('Beachvolleyball');
  expect(metrics.explanationSentences).toBeGreaterThanOrEqual(1);
  expect(metrics.explanationSentences).toBeLessThanOrEqual(2);
  expect(metrics.visibleH1).toBe(1);
  await expect(page.locator('#m-onboard')).toHaveAccessibleName('Wobble Beach');
  const card = (await page.locator('#cardwrap').boundingBox())!;
  expect(Math.abs(card.x + card.width / 2 - page.viewportSize()!.width / 2), 'start card is centred (#2166)').toBeLessThanOrEqual(1);
  for (const selector of ['#ob-lang', '#ob-new', '#ob-login']) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    const box = (await page.locator(selector).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  const tagline = page.locator('#m-main-tagline');
  await expect(tagline).toHaveText('nur für erfahrene LAN-Gamer');
  await page.locator('#ob-lang').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#ob-lang')).toHaveValue('en');
  await expect(page.locator('#ob-explanation')).toContainText('Beach volleyball');
  await expect(page.locator('#ob-new')).toHaveText('Play now');
  await expect(page.locator('#ob-login')).toHaveText('Already have an account - login');
  await expect(tagline).toHaveText('only for experienced LAN gamers');
  await expect(page.locator('#ob-lang')).toHaveAccessibleName('Language');
  await expect(page.locator('label[for="ob-lang"]')).toHaveCount(0);
  await page.click('#ob-new');
  await expect(page.locator('#ob-lang')).toHaveValue('en');
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
  await page.locator('#ob-lang').selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.click('#ob-back');
  await expect(page.locator('#ob-lang')).toHaveValue('de');
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
  await page.click('#ob-login');
  await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
  await page.click('#ob-login-back');
  await page.click('#ob-new');
  await page.fill('#ob-name', 'Brand position');
  await page.click('#ob-go'); await dismissFullscreenOffer(page);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-lang')).toBeHidden();
  await finishAnimations(page);   // the brand flies in after the profile is made
  // The home brand appears only after onboarding (#2166); it must stay whole and on screen.
  const home = await brandInk(page), viewport = page.viewportSize()!;
  expect(home.width).toBeGreaterThan(0);
  expect(home.x).toBeGreaterThanOrEqual(0); expect(home.x + home.width).toBeLessThanOrEqual(viewport.width);
  expect(home.y).toBeGreaterThanOrEqual(0);
});

// Exercise the responsive boundary, the shortest supported phone portrait and phone landscape with native scrolling.
for (const { width, height, tag } of [
  { width: 701, height: 568, tag: '@desktop' },
  { width: 1024, height: 768, tag: '@desktop' },
  { width: 320, height: 568, tag: '@mobile' },
  { width: 700, height: 568, tag: '@mobile' },
  { width: 568, height: 320, tag: '@mobile' },
]) {
  test(`start controls remain reachable at ${width}x${height} (#932) ${tag}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/dist/index.html');
    await page.locator('#boot-loading').waitFor({ state: 'detached' });
    await expect(page.locator('#ob-new')).toBeVisible();
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    for (const lang of ['en', 'de']) {
      await page.locator('#ob-lang').selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      expect(await page.locator('#cardwrap').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      for (const selector of ['#ob-lang', '#ob-new', '#ob-login']) {
        const control = page.locator(selector);
        await control.scrollIntoViewIfNeeded();
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(await control.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), `${selector} receives a tap`).toBe(true);
      }
      await expect(page.locator('#m-brand')).toHaveJSProperty('hidden', true);
      const card = (await page.locator('#cardwrap').boundingBox())!;
      expect(Math.abs(card.x + card.width / 2 - width / 2), 'start card is centred (#2166)').toBeLessThanOrEqual(1);
    }
    await page.click('#ob-login');
    await expect(page.locator('#ob-email')).toBeVisible();
  });
}

for (const size of [{ width: 844, height: 390 }, { width: 740, height: 360 }]) {
  test(`start buttons fit without scrolling at ${size.width}x${size.height} (#2015) @desktop`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/dist/index.html');
    await expectBooted(page, '#m-onboard');
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    const card = page.locator('#m-onboard');
    expect(await card.evaluate(el => el.scrollTop)).toBe(0);
    const clip = (await card.boundingBox())!;
    for (const id of ['ob-new', 'ob-login']) {
      const button = page.locator(`#${id}`);
      const box = (await button.boundingBox())!;
      expect(box.y, `${id} top`).toBeGreaterThanOrEqual(Math.max(0, clip.y));
      expect(box.y + box.height, `${id} bottom`).toBeLessThanOrEqual(Math.min(size.height, clip.y + clip.height));
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(await button.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), `${id} receives a tap without scrolling`).toBe(true);
    }
  });
}

// #2161: a new profile takes its country from the browser locale region, or none, and starts without a news backlog.
// `languages` null: the browser's own (the emulated locale); a list replaces it, since WebKit emulates no region-less or unlisted locale.
for (const { locale, languages, country } of [{ locale: 'fr-FR', languages: null, country: 'FR' }, { locale: 'en-US', languages: ['en'], country: 'XX' }]) {
  test.describe(languages?.join() ?? locale, () => {
    test.use({ locale });
    test(`a new profile from locale ${languages?.join() ?? locale} gets country ${country} and at most one unread post @desktop @mobile`, async ({ page }) => {
      if (languages) await page.addInitScript(list => { Object.defineProperty(Navigator.prototype, 'languages', { get: () => list }); }, languages);
      await page.goto('/dist/index.html');
      await expectBooted(page, '#m-onboard');
      await page.click('#ob-new');
      await expect(page.locator('#ob-country')).toHaveValue(country);
      await expect(page.locator('#ob-country option').first()).toHaveAttribute('value', 'XX');   // "no country" first, then by name
      await page.click('#ob-go'); await dismissFullscreenOffer(page);
      await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-lang')).toBeHidden();
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]?.country)).toBe(country);
      const badge = page.locator('#m-news-badge');
      if (await badge.isVisible()) await expect(badge).toHaveText('1');
    });
  });
}

// #2160: the welcome belongs to the main menu; the next screen closes it, so it never waits over that screen's title.
test('the welcome toast closes on the next screen @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await page.locator('#ob-new').click();
  await page.locator('#ob-go').click();
  const welcome = page.locator('#toast .toast-item');
  await expect(welcome).toHaveCount(1);
  await page.locator('#m-profile1').click();
  await expect(page.locator('#m-step1')).toBeHidden();
  await expect(welcome).toHaveCount(0);
});

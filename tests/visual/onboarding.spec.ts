import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'de-DE' });

test('welcome language preserves the draft and persists into Settings @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await page.click('#ob-new');
  const language = page.getByRole('combobox', { name: 'Sprache', exact: true });
  await expect(language).toHaveValue('de');
  await expect(language.locator('option')).toHaveText(['Deutsch', 'English']);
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
  await page.click('#ob-go');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.identities') ?? '[]')[0]?.name)).toBe('Final name');
  await page.reload();
  await expect(page.locator('#m-profile1')).toContainText('Final name');
  await page.click('#settings-button');
  await expect(page.locator('#c-lang .on')).toHaveText('English');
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
  await page.addInitScript(() => {
    localStorage.setItem('bv.settings', JSON.stringify({ playerColor: 'Blau', lang: 'en' }));
  });
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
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
  await page.click('#ob-go');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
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
    for (const selector of ['#ob-lang', '#ob-country', '#ob-go']) {
      const element = page.locator(selector);
      await element.scrollIntoViewIfNeeded();
      const box = (await element.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.y + box.height).toBeLessThanOrEqual(568);
    }
    expect(await page.locator('#cardwrap').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('onboarding opens on a start screen with the logo and two choices @desktop @mobile', async ({ page }) => {
  await page.goto('/dist/index.html');
  await expect(page.locator('#m-onboard')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ob-start')).toBeVisible();
  await expect(page.locator('#ob-start').getByRole('img', { name: 'Wobble Beach' })).toBeVisible();
  await expect(page.locator('#ob-new')).toHaveText('Neu hier');
  await expect(page.locator('#ob-login')).toHaveText('Schon ein Konto - anmelden');
  await expect(page.locator('#ob-profile')).toBeHidden();
  await expect(page.locator('#ob-loginview')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('bv.identities'))).toBeNull();
});

test('New here opens the profile form and Back returns to the start screen @desktop @mobile', async ({ page }) => {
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

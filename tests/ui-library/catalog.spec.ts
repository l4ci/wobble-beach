import { openCase } from './open-case';
import { decl as feedback } from '../../tools/ui-library/cases/feedback.decl';
import { openVerifiedFrame } from './verified-frame';
import { expect, test, type Page } from '@playwright/test';
import { da } from '../../src/i18n/lang/da';
import { de } from '../../src/i18n/lang/de';
import { en } from '../../src/i18n/lang/en';
import { es } from '../../src/i18n/lang/es';
import { fr } from '../../src/i18n/lang/fr';
import { it as itLang } from '../../src/i18n/lang/it';
import { pl } from '../../src/i18n/lang/pl';
import { tr } from '../../src/i18n/lang/tr';
import { languageOptions } from '../visual/settings-lang';
import { focusMark } from '../support/focus-mark';

const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');

for (const locale of ['es', 'it', 'pl', 'fr', 'tr', 'da'] as const) {
  for (const viewport of ['1280x800', '390x844']) {
    test(`locale ${locale} renders canonical screens at ${viewport}`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 1600 });
      // The ordinary cases must accept the query too; the locale query works for every complete catalogue.
      let frame = await openCase(page, 'home-profile', { query: `&locale=${locale}&viewport=${viewport}` });
      await expect(page.locator('#locale')).toHaveValue(locale);
      await expect(page.locator('#locale option')).toHaveText(['Deutsch', 'English', 'Español', 'Italiano', 'Polski', 'Français', 'Türkçe', 'Dansk']);
      await expect(frame.locator('html')).toHaveAttribute('lang', locale);
      await expect(frame.locator('#m-playbig .nav-label')).toHaveText(({ es: 'JUGAR', it: 'GIOCA', pl: 'GRAJ', fr: 'JOUER', tr: 'OYNA', da: 'SPIL' })[locale]);

      for (const id of ['home-locale-review', 'settings-locale-review']) {
        frame = await openCase(page, id, { query: `&locale=${locale}&viewport=${viewport}` });
        await expect(page.locator('#case-list [aria-current]')).toHaveAttribute('data-case-id', id);
        await expect(frame.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.locator('#expectations li[data-state="locale-review"]')).toHaveAttribute('data-status', 'pass');
        const selector = id.startsWith('home') ? '#m-playbig' : '#settings-tabs';
        await expect(frame.locator(selector)).toBeVisible();
        expect(await frame.locator(selector).evaluate(element => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
        })).toBe(true);
        if (id.startsWith('settings')) {
          // Settings intentionally scrolls its tab row on phones, including in German.
          // Each translated button must fit its own text and remain reachable through native interaction.
          for (const tab of ['general', 'input', 'display', 'sound']) {
            const button = frame.locator(`#settings-tab-${tab}`);
            await button.click();
            await expect(button).toHaveAttribute('aria-selected', 'true');
            await expect(frame.locator(`#s-${tab}`)).toBeVisible();
            expect(await button.evaluate(element => {
              const rect = element.getBoundingClientRect();
              return element.scrollWidth <= element.clientWidth + 1 && rect.left >= 0 && rect.right <= innerWidth;
            })).toBe(true);
          }
          await frame.locator('#settings-tab-general').click();
        } else {
          expect(await frame.locator(selector).evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        }
        await frame.locator('body').screenshot({ path: test.info().outputPath(`${id}-${locale}-${viewport}.png`), animations: 'disabled' });
      }
      await expect(frame.locator('#l-lang')).toHaveText(({ es: 'Idioma', it: 'Lingua', pl: 'Język', fr: 'Langue', tr: 'Dil', da: 'Sprog' })[locale]);
      await expect(frame.locator('#c-lang [role="combobox"]')).toHaveText(({ es: 'Español', it: 'Italiano', pl: 'Polski', fr: 'Français', tr: 'Türkçe', da: 'Dansk' })[locale]);
      await frame.locator('#c-lang [role="combobox"]').click();
      await expect(frame.locator('#c-lang [role="option"]')).toHaveText(languageOptions(locale));
      await frame.locator('#c-lang [role="combobox"]').press('Escape');
      await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      await expect(preview(page).locator('html')).toHaveAttribute('lang', locale);
      await expect(page).toHaveURL(new RegExp(`locale=${locale}`));
      frame = await openCase(page, 'settings-default', { query: `&verify=off&locale=${locale}&viewport=${viewport}` });
      await frame.locator('#c-lang [role="combobox"]').click();
      await expect(frame.locator('#c-lang [role="option"]')).toHaveText(languageOptions(locale));
    });
  }
}

/** Font size of every `data-fit` label and whether its text fits its box (#1338). */
const fitReport = (frame: ReturnType<typeof preview>, selector: string) => frame.locator(selector).evaluateAll(elements => elements.filter(element => element.getClientRects().length > 0).map(element => ({
  // scrollWidth rounds to whole pixels; the ellipsis already shows when the text range is a fraction wider than the box
  // (Danish "Garderobe" by 0.7 px). Text ranges carry up to about 0.15 px of noise, hence the 0.25 px allowance.
  id: element.closest('[id]')?.id ?? '', size: getComputedStyle(element).fontSize, fits: (() => {
    const range = document.createRange(); range.selectNodeContents(element);
    const css = getComputedStyle(element), px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
    const inner = element.getBoundingClientRect().width - px('padding-left') - px('padding-right') - px('border-left-width') - px('border-right-width');
    return element.scrollWidth <= element.clientWidth && range.getBoundingClientRect().width <= inner + 0.25;
  })(),
})));

// #1338: long translations shrink their own label; a label that fits keeps the stylesheet size, so German pixels stay.
// English "Achievements" was cut on phones too; it now shrinks like the six new languages.
test('home bottom bar labels fit their buttons on a phone in every language', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const) {
    const frame = await openCase(page, 'home-profile', { query: `&locale=${locale}&viewport=390x844` });
    const labels = await fitReport(frame, '.home-nav-side .nav-label');
    expect(labels.length, locale).toBe(3);
    for (const label of labels) expect(label, `${locale} ${label.id}`).toMatchObject({ fits: true });
    if (locale === 'de') for (const label of labels) expect(label.size, `${locale} ${label.id}`).toBe('12.5px');
  }
});

// Quests re-render #m-quests and the quest root with innerHTML: the new label sits in the same box, and a later resize
// with no other menu mutation must still refit it.
test('a label re-rendered inside the same box still refits on resize', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCase(page, 'home-profile', { frame: true, query: '&locale=da&verify=off' });
  const label = page.locator('#m-ach1 .nav-label');
  await expect(label).toHaveText('Præstationer');
  await expect(label).not.toHaveAttribute('style', /font-size/);   // fits at 1280: nothing to shrink yet
  const size = await label.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  await page.locator('#m-ach1').evaluate(button => { button.innerHTML = button.innerHTML; });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  // Narrow only the box: an inline style is no menu mutation the fit listens to, so only the box observer can refit.
  await page.locator('#m-ach1').evaluate(button => { button.style.maxWidth = '60px'; });
  await expect.poll(() => label.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeLessThan(size);
  const overflow = await label.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().width - element.getBoundingClientRect().width; });
  expect(overflow).toBeLessThanOrEqual(0.25);
});

test('home-pad-navigation uses the production focus ring and pointer dismissal', async ({ page }) => {
  await openCase(page, 'home-pad-navigation');
  for (const state of ['pad-focus', 'pointer-focus', 'toolbar-pad-focus', 'pad-history-event', 'pad-history-most']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
});

test('tournament pad focus recolours the button border outside the menu container (#2321)', async ({ page }) => {
  const frame = await openCase(page, 'tournament-running');
  await expect(page.locator('#expectations li[data-state="pad-focus"]')).toHaveAttribute('data-status', 'pass');
  await expect(frame.locator('#t-go')).toBeFocused();
  expect(await focusMark(frame.locator('#t-go'))).toBe('edge');
});

test('catalog shell keeps case buttons and keyboard focus through selection and preview controls', async ({ page, browserName }) => {
  await openCase(page, 'foundation-buttons');
  const buttons = page.locator('#case-list button');
  const target = buttons.nth(1);
  const next = buttons.nth(2);
  const original = await target.elementHandle();
  await target.focus();
  await target.press('Enter');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(target).toBeFocused();
  expect(await target.evaluate((node, saved) => node === saved, original)).toBe(true);
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(next).toBeFocused();
  await next.press('Space');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#case-list [aria-current]')).toHaveCount(1);
  await expect(next).toHaveCSS('font-weight', '700');
  await page.getByLabel('Locale', { exact: true }).selectOption('en');
  await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
  expect(await target.evaluate((node, saved) => node === saved, original)).toBe(true);
  await page.getByLabel('Search cases').fill('help tip');
  await expect(buttons).toHaveCount(2);
  await buttons.first().click();
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(buttons.first()).toBeFocused();
  await expect(buttons.first()).toHaveAttribute('aria-current', 'page');
});

for (const destination of ['toolbar', 'preview']) {
  test(`catalog shell respects focus moved to ${destination} while state verification loads`, async ({ page }) => {
    await openCase(page, 'foundation-buttons');
    let release!: () => void, reached!: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    const requested = new Promise<void>(resolve => { reached = resolve; });
    await page.route('**/frame.html?**', async route => {
      if (new URL(route.request().url()).searchParams.get('state') === 'keyboard-activate') {
        reached(); await paused;
      }
      await route.continue();
    });
    await page.getByLabel('Search cases').fill('help tip');
    const selected = page.locator('#case-list button').first();
    await selected.click();
    await requested;
    try {
      if (destination === 'toolbar') await page.getByLabel('Locale', { exact: true }).focus();
      else await page.frameLocator('figure[data-state="closed"] iframe').getByRole('button').click();
    } finally { release(); }
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    if (destination === 'toolbar') await expect(page.getByLabel('Locale', { exact: true })).toBeFocused();
    else {
      await expect(selected).not.toBeFocused();
      expect(await page.locator('#preview iframe').evaluateAll(frames => frames.some(frame => frame === document.activeElement))).toBe(true);
    }
  });
}

test('catalog shell keeps navigation and preview toolbar visible on wide screens', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  // Two rows of phone-sized frames leave room to scroll even with the smaller catalog header.
  await openCase(page, 'foundation-buttons', { query: 'viewport=390x844' });
  await page.evaluate(() => window.scrollTo(0, 700));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  for (const selector of ['nav', '.toolbar']) {
    const box = await page.locator(selector).boundingBox();
    expect(box!.y, selector).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, selector).toBeLessThanOrEqual(900);
  }
  await page.locator('#case-list > details > summary').filter({ hasText: 'Canvas' }).click();
  const last = page.locator('#case-list button').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(page.locator('.toolbar')).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('nav')).toHaveCSS('position', 'static');
  await expect(page.locator('.toolbar')).toHaveCSS('position', 'static');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('catalog toolbar stays on one line for every viewport option and longer labels', async ({ page }) => {
  await openCase(page, 'home-profile', { query: '&verify=off' });
  const viewport = page.locator('#viewport');
  const geometry = () => page.locator('.toolbar').evaluate(toolbar => ({
    height: toolbar.getBoundingClientRect().height,
    top: toolbar.getBoundingClientRect().top,
    previewTop: document.getElementById('preview')!.getBoundingClientRect().top,
    selectWidth: document.getElementById('viewport')!.getBoundingClientRect().width,
    rows: new Set(Array.from(toolbar.children).filter(child => child.getClientRects().length).map(child => {
      const box = child.getBoundingClientRect(); return Math.round(box.top + box.height / 2);
    })).size,
  }));
  const initial = await geometry();
  console.log('catalog toolbar geometry', JSON.stringify(initial));
  expect(initial.height, 'one control row plus toolbar padding').toBe(60);
  expect(initial.rows, 'every control stays on the same row').toBe(1);
  expect(initial.previewTop, 'even a case with long notes starts near the top').toBeLessThan(120);
  const options = await viewport.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
  for (const option of options) {
    await viewport.selectOption(option);
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const actual = await geometry();
    expect(actual, option).toEqual(initial);
    await expect(viewport).toHaveValue(option);
    if (option === '867x669') {
      await expect(page).toHaveURL(/viewport=867x669/);
      expect(await preview(page).locator('body').evaluate(() => [innerWidth, innerHeight])).toEqual([867, 669]);
    }
  }
  // Native selects size to the longest option, even when another option is selected.
  await viewport.locator('option[value="867x669"]').evaluate(option => {
    option.textContent += ' — an even longer future viewport description'.repeat(3);
  });
  expect(await geometry(), 'future labels cannot move the preview').toEqual(initial);
});

test('catalog shell comparison cells share row height with readable labels', async ({ page }) => {
  await openCase(page, 'foundation-text');
  const figures = page.locator('#preview figure');
  const boxes = await figures.evaluateAll(nodes => nodes.map(node => {
    const { y, height } = node.getBoundingClientRect();
    const frame = node.querySelector('iframe')!;
    return { y, height, frameHeight: frame.clientHeight, contentHeight: Number(frame.height) };
  }));
  console.log('AC-4 comparison geometry:', JSON.stringify(boxes));
  expect(boxes).toHaveLength(2);
  expect(boxes[0].y).toBe(boxes[1].y);
  expect(boxes[0].height).toBe(boxes[1].height);
  for (const box of boxes) expect(box.frameHeight).toBeGreaterThanOrEqual(box.contentHeight);
  await expect(figures.locator('figcaption')).toHaveText(['row-label', 'body-paragraph']);
  for (const caption of await figures.locator('figcaption').all()) {
    await expect(caption).toHaveCSS('font-size', '14px');
    await expect(caption).toHaveCSS('line-height', '21px');
    await expect(caption).toHaveCSS('color', 'rgb(29, 35, 64)');
  }
});

test('catalog shell controls meet 40px and changing readouts use tabular figures', async ({ page }) => {
  for (const width of [1600, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const file of ['index.html', 'sounds.html']) {
      if (file === 'index.html') await openCase(page, 'foundation-buttons');
      else await page.goto(`/tools/ui-library/${file}?case=foundation-buttons`);
      await expect(page.locator(file === 'index.html' ? '#preview-state' : '#volume-readout')).not.toBeEmpty();
      const sizes = await page.locator('input, select, button, summary').evaluateAll(nodes => nodes.map(node => ({
        name: node.id || node.textContent?.trim(), height: node.getBoundingClientRect().height,
      })).filter(node => node.height > 0));
      const minimum = Math.min(...sizes.map(node => node.height));
      console.log('AC-5 controls:', JSON.stringify({ file, width, minimum, below40: sizes.filter(node => node.height < 40) }));
      expect.soft(minimum, `${file} controls at ${width}px`).toBeGreaterThanOrEqual(40);
      for (const selector of file === 'index.html' ? ['#coverage-summary', '#coverage'] : ['#volume-readout']) {
        expect.soft(await page.locator(selector).evaluate(node => getComputedStyle(node).fontVariantNumeric), selector).toBe('tabular-nums');
      }
    }
  }
  const before = await page.locator('#volume-readout').textContent();
  await page.getByLabel('Effects volume').focus();
  await page.getByLabel('Effects volume').press('Home');
  await expect(page.locator('#volume-readout')).not.toHaveText(before!);
});

test('wardrobe outside tap closes while drawer controls keep it open', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-dismiss', { query: '&view=whole&verify=off' });
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('#m-inventory')).toBeVisible();
  await frame.locator('#c').click({ position: { x: 10, y: 160 } });
  await expect(frame.locator('#m-inventory')).toBeHidden();
  await expect(page.locator('#events')).toContainText('scene.focusMenuFigure: false');
});

test('tracer chips: native selected, disabled, keyboard, fresh reset, locale and viewport', async ({ page }) => {
  await openCase(page, 'chips-basic', { query: '&view=whole' });
  const frame = preview(page);
  const off = frame.getByRole('button', { name: 'Aus', exact: true });
  const on = frame.getByRole('button', { name: 'An', exact: true });
  await expect(off).toHaveClass(/\bon\b/);
  await expect(frame.getByRole('button', { name: 'Belegt', exact: true })).toBeDisabled();
  await on.focus(); await on.press('Enter');
  await expect(on).toHaveClass(/\bon\b/);
  await expect(page.locator('#events')).toContainText('chip.pick: true');
  const count = await page.locator('#events li').count();
  // Native DOM click on a disabled button must not reach the production handler.
  await frame.getByRole('button', { name: 'Belegt', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('#events li')).toHaveCount(count);
  const token = await page.locator('iframe').getAttribute('data-generation');
  await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
  await expect(page.locator('iframe')).not.toHaveAttribute('data-generation', token!);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(preview(page).getByRole('button', { name: 'Aus', exact: true })).toHaveClass(/\bon\b/);
  await expect(page.locator('#events li')).toHaveCount(0);
  await page.getByLabel('Locale', { exact: true }).selectOption('en');
  await expect(preview(page).getByRole('button', { name: 'Off', exact: true })).toHaveClass(/\bon\b/);
  await page.getByLabel('Viewport', { exact: true }).selectOption('390x844');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('iframe')).toHaveAttribute('width', '390');
  await expect(page.locator('iframe')).toHaveAttribute('height', '844');
  await expect(page.locator('#frame-facts')).toContainText('390×844 CSS px');
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(page.locator('#coverage')).toContainText('awaiting previews');
  await expect(page.locator('#sources a').first()).toHaveAttribute('href', /src\/ui\/components\/chips.ts/);
});

test('tracer navigation/search and real help-tip hover, sticky, Escape and upward placement', async ({ page }) => {
  const frame = await openCase(page, 'help-tip', { query: '&view=whole&verify=off' });
  const button = frame.getByRole('button', { name: 'Was macht der Puristen-Modus?' });
  const panel = frame.getByRole('tooltip');
  await expect(panel).toBeHidden();
  await button.hover(); await expect(panel).toBeVisible();
  await frame.locator('body').hover({ position: { x: 700, y: 300 } }); await expect(panel).toBeHidden();
  await button.focus(); await button.press('Enter');
  await frame.locator('body').hover({ position: { x: 700, y: 300 } }); await expect(panel).toBeVisible();
  await button.press('Escape'); await expect(panel).toBeHidden(); await expect(button).toBeFocused();
  await page.getByLabel('Search cases').fill('upward');
  await page.getByRole('button', { name: 'Help tip · upward', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await preview(page).getByRole('button', { name: 'Was macht der Puristen-Modus?' }).click();
  await expect(preview(page).getByRole('tooltip')).toHaveClass(/\bup\b/);
});

test('tracer Settings production composition, permission and paused participants', async ({ page }) => {
  await openCase(page, 'settings-default');
  await expect(preview(page).locator('#m-settings')).toBeVisible();
  await expect(preview(page).locator('#m-title')).toHaveText('Einstellungen');
  await page.screenshot({ path: 'tests/visual/__out__/ui-library/tracer-settings.png', fullPage: true });
  await preview(page).locator('#settings-tab-general').click();   // the state checks leave the last tab open
  await preview(page).locator('#c-purist button').click();
  await expect(page.locator('#events')).toContainText('settings.purist: true');
  await openCase(page, 'settings-tilt-permission');
  await expect(preview(page).locator('#settings-tilt-calibrate')).toBeDisabled();
  await expect(preview(page).locator('#settings-tilt-permission')).toBeVisible();
  await expect(preview(page).locator('#settings-tilt-slider')).toHaveValue('5');
  await openCase(page, 'settings-paused-participants');
  await expect(preview(page).locator('#settings-player-inputs')).toBeVisible();
  await expect(preview(page).locator('#r-settings-device')).toBeHidden();
  await expect(preview(page).locator('#l-settings-dev1')).toHaveText('Ada');
  await expect(preview(page).locator('#c-settings-dev1 button:disabled')).not.toHaveCount(0);
  await preview(page).locator('#m-settings-back').click();
  // The pause is a board on the game overlay host (#1204); Settings returns to it with Resume focused.
  await expect(preview(page).locator('#m-pause')).not.toHaveAttribute('hidden');
  await expect(preview(page).locator('#m-settings')).toBeHidden();
  await expect(preview(page).locator('#p-resume')).toBeVisible();
  await expect(preview(page).locator('#p-resume')).toBeFocused();
  await expect(page.locator('#events')).toContainText('settings.return: \"pause\"');
});

test('Settings effects volume has a named number input synchronized with its slider', async ({ page }) => {
  const frame = await openCase(page, 'settings-default', { query: '&verify=off' });
  await frame.locator('#settings-tab-sound').click();
  const row = frame.locator('.volume-row');
  const slider = row.locator('input[type=range]');
  const number = row.getByRole('spinbutton', { name: 'Effekt-Lautstärke', exact: true });
  await expect(number).toHaveCount(1);
  await expect(number).toHaveValue(await slider.inputValue());
  await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight');
  await expect(number).toHaveValue('1');
  for (const [raw, normalized] of [['3.6', '4'], ['-2', '0'], ['99', '10']]) {
    await number.fill(raw);
    await expect(number).toHaveValue(raw);
    await expect(slider).toHaveValue(normalized);
    await number.press('Tab');
    await expect(number).toHaveValue(normalized);
  }
  await expect(page.locator('#events')).toContainText('settings.save');
});

for (const [selector, fallback] of [['.volume-row', '10'], ['#settings-tilt', '5']]) {
  test(`Settings numeric editing preserves keystrokes and defers empty fallback: ${selector}`, async ({ page }) => {
    const frame = await openCase(page, 'settings-tilt-permission', { query: '&verify=off' });
    await frame.locator(selector === '.volume-row' ? '#settings-tab-sound' : '#settings-tab-input').click();
    const row = frame.locator(selector);
    const slider = row.getByRole('slider');
    const number = row.getByRole('spinbutton');
    await slider.focus(); await slider.press('Home'); await slider.press('ArrowRight');
    const previous = await slider.inputValue();
    // Each range key emits input and change; their save events reach the parent asynchronously.
    await expect(page.locator('#events li')).toHaveText(Array<string>(4).fill('settings.save'));
    await number.focus(); await number.selectText();
    const saves = await page.locator('#events li').count();
    await number.press('Backspace');
    await expect(number).toHaveValue('');
    await expect(slider).toHaveValue(previous);
    await expect(page.locator('#events li')).toHaveCount(saves);
    await number.press('Tab');
    await expect(number).toHaveValue(fallback);
    await expect(slider).toHaveValue(fallback);
    await number.focus(); await number.selectText(); await number.press('Backspace');
    await number.pressSequentially('3.');
    await expect(slider).toHaveValue('3');
    await number.pressSequentially('6');
    await expect(number).toHaveValue('3.6');
    await expect(slider).toHaveValue('4');
    await number.press('Tab');
    await expect(number).toHaveValue('4');
    await expect(slider).toHaveValue('4');
  });
}

test('range and number atom shows each complete pair in its own state frame', async ({ page }) => {
  await openCase(page, 'foundation-range-number');
  for (const state of ['volume', 'tilt']) {
    const frame = page.locator(`figure[data-state="${state}"]`).frameLocator('iframe');
    await expect(frame.getByRole('slider')).toBeVisible();
    await expect(frame.getByRole('spinbutton')).toBeVisible();
    await expect(frame.locator(`#example-${state}-row label`)).toBeVisible();
  }
  const english = page.locator('figure[data-state="locale-en"]').frameLocator('iframe');
  for (const label of ['Effects volume', 'Tilt sensitivity']) {
    await expect(english.getByRole('slider', { name: label, exact: true })).toBeVisible();
    await expect(english.getByRole('spinbutton', { name: label, exact: true })).toBeVisible();
  }
  await expect(page.locator('figure[data-state="tilt"]').frameLocator('iframe').getByRole('spinbutton', { name: 'Neigungssensibilität', exact: true })).toBeVisible();
});

for (const viewport of ['1280x800', '844x390', '390x844', '320x568']) {
  test(`Settings slider pairs stay together at ${viewport}`, async ({ page }) => {
    const frame = await openCase(page, 'settings-tilt-permission', { query: `&viewport=${viewport}&verify=off` });
    for (const selector of ['.volume-row', '#settings-tilt']) {
      await frame.locator(selector === '.volume-row' ? '#settings-tab-sound' : '#settings-tab-input').click();
      const row = frame.locator(selector);
      await row.scrollIntoViewIfNeeded();
      const label = (await row.locator('.rl').boundingBox())!;
      const slider = (await row.locator('input[type=range]').boundingBox())!;
      const number = (await row.locator('input[type=number]').boundingBox())!;
      const bounds = (await row.boundingBox())!;
      expect(number.x).toBeGreaterThanOrEqual(slider.x + slider.width);
      expect(Math.abs(number.y + number.height / 2 - slider.y - slider.height / 2)).toBeLessThan(1);
      expect(slider.x).toBeGreaterThanOrEqual(bounds.x);
      expect(number.x + number.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
      if (viewport === '1280x800' || viewport === '844x390') {
        expect(Math.abs(label.y + label.height / 2 - slider.y - slider.height / 2)).toBeLessThan(1);
        // Even at a desktop viewport, a constrained row wraps the entire pair together.
        await row.evaluate(node => { node.style.width = '280px'; });
        const wrappedLabel = (await row.locator('.rl').boundingBox())!;
        const wrappedSlider = (await row.locator('input[type=range]').boundingBox())!;
        const wrappedNumber = (await row.locator('input[type=number]').boundingBox())!;
        expect(wrappedSlider.y).toBeGreaterThanOrEqual(wrappedLabel.y + wrappedLabel.height);
        expect(Math.abs(wrappedNumber.y + wrappedNumber.height / 2 - wrappedSlider.y - wrappedSlider.height / 2)).toBeLessThan(1);
      } else {
        expect(slider.y).toBeGreaterThanOrEqual(label.y + label.height);
      }
    }
  });
}

test('tracer settled canvas HUD, real set diamonds and accessibility mirror', async ({ page }) => {
  await openCase(page, 'canvas-hud');
  const frame = preview(page);
  const description = frame.locator('[id^="match-status-"]');
  await expect(description).toContainText('Ada');
  await expect(description).toContainText('8');
  const canvas = frame.locator('#c');
  await expect(canvas).toHaveAttribute('aria-describedby', /match-status-/);
  const painted = await canvas.evaluate((node: HTMLCanvasElement) => {
    const ctx = node.getContext('2d')!;
    const scale = Math.min(node.width / 800, node.height / 600);
    const ox = (node.width - 800 * scale) / 2, oy = (node.height - 600 * scale) / 2;
    const count = (x: number, y: number, width: number, height: number, color: readonly number[]) => {
      const bytes = ctx.getImageData(Math.round(ox + x * scale), Math.round(oy + y * scale), Math.round(width * scale), Math.round(height * scale)).data;
      let matches = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        if (Math.abs(bytes[i] - color[0]) < 5 && Math.abs(bytes[i + 1] - color[1]) < 5 && Math.abs(bytes[i + 2] - color[2]) < 5 && bytes[i + 3] === 255) matches++;
      }
      return matches;
    };
    // These regions contain score glyphs / confirmed diamond fills, not sun, ball or players.
    return { score: count(310, 48, 180, 52, [255, 255, 255]),
      firstSet: count(374, 28, 6, 6, [255, 122, 26]), secondSet: count(397, 28, 6, 6, [47, 140, 255]) };
  });
  expect(painted.score).toBeGreaterThan(200);
  expect(painted.firstSet).toBeGreaterThan(10);
  expect(painted.secondSet).toBeGreaterThan(10);
  const first = await canvas.screenshot();
  await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  expect(await preview(page).locator('#c').screenshot()).toEqual(first);
  await page.screenshot({ path: 'tests/visual/__out__/ui-library/tracer-hud.png', fullPage: true });
});

test('tracer fixtures deny real network, storage, clipboard and downloads; replacement clears globals', async ({ page }) => {
  const escaped: string[] = [];
  page.on('request', request => { if (/\/api(?:\/|$)|example\.com/.test(request.url())) escaped.push(request.url()); });
  await openCase(page, 'settings-default');
  const child = page.frames().find(frame => frame.url().includes('frame.html'))!;
  const denial = await child.evaluate(async () => {
    const outcomes: boolean[] = [];
    for (const run of [
      () => localStorage.getItem('wobble'), () => sessionStorage.getItem('wobble'),
      () => indexedDB.open('wobble'), () => new WebSocket('wss://example.com'),
      () => new XMLHttpRequest(), () => new RTCPeerConnection(),
      () => navigator.clipboard.writeText('fixture'),
      () => { const a = document.createElement('a'); a.href = 'data:text/plain,test'; a.download = 'test'; a.click(); },
    ]) {
      try { await run(); outcomes.push(false); } catch { outcomes.push(true); }
    }
    try { await fetch('/api/account'); outcomes.push(false); } catch { outcomes.push(true); }
    Reflect.set(window, 'catalogIsolationSentinel', 42);
    return outcomes;
  });
  expect(denial).toEqual(Array(9).fill(true));
  expect(escaped).toEqual([]);
  await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const next = page.frames().find(frame => frame.url().includes('frame.html'))!;
  expect(await next.evaluate(() => Reflect.has(window, 'catalogIsolationSentinel'))).toBe(false);
  await expect(page.locator('#events li')).toHaveCount(0);
});

test('settings-default: state acts leave no event and no changed setting; a click of the person still logs settings.save', async ({ page }) => {
  const frame = await openCase(page, 'settings-default');
  await expect(page.locator('#events li')).toHaveCount(0);
  await frame.locator('#settings-tab-display').click();
  const shake = frame.locator('#c-shake button[role=switch]');
  await expect(shake).toHaveAttribute('aria-checked', 'true');
  await shake.click();
  await expect(shake).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#events li')).toHaveCount(1);
  await expect(page.locator('#events')).toContainText('settings.save');
});

test('tracer locked and registry colors remain current; mandatory case omission fails', async ({ page }) => {
  await openCase(page, 'chips-locked', { query: '&view=whole' });
  const locked = preview(page).locator('.chips.locked');
  await expect(locked).toBeVisible();
  await expect(locked.locator('button').first()).not.toBeDisabled();
  // A locked chip stays focusable for reading but never picks: not by keyboard (Enter, Space) and not by a scripted click
  // (the pad's confirm and the menu's Enter click it that way).
  for (const key of ['Enter', 'Space']) { await locked.locator('button').nth(1).focus(); await page.keyboard.press(key); }
  await locked.locator('button').nth(1).evaluate(el => (el as HTMLButtonElement).click());
  // Positive control on the same event log: a free group picks and logs, its locked twin stays silent.
  await openCase(page, 'foundation-selection', { query: '&view=whole' });
  const groups = preview(page).locator('.chips');
  await groups.nth(0).locator('button').nth(1).focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#events')).toContainText('selection.free: "b"');
  for (const key of ['Enter', 'Space']) { await groups.nth(1).locator('button').nth(2).focus(); await page.keyboard.press(key); }
  await groups.nth(1).locator('button').nth(2).evaluate(el => (el as HTMLButtonElement).click());
  await expect(page.locator('#events')).not.toContainText('selection.locked');
  await openCase(page, 'chips-locked', { query: '&view=whole' });
  for (const key of ['Enter', 'Space']) { await preview(page).locator('.chips.locked button').nth(1).focus(); await page.keyboard.press(key); }
  await expect(page.locator('#events')).not.toContainText('locked.pick');
  await openCase(page, 'chips-colors', { query: '&view=whole' });
  await expect(preview(page).locator('.chip.rnd')).toHaveClass(/\bon\b/);
  await expect(preview(page).locator('.sw button:disabled')).toHaveCount(1);
  const colorCount = await page.evaluate(async path => {
    const colors = await import(path) as { COLOR_NAMES: string[] };
    return colors.COLOR_NAMES.length;
  }, '/src/data/colors.ts');
  await expect(preview(page).locator('.sw button')).toHaveCount(colorCount + 1);
  const facts = await page.evaluate(async path => {
    const manifest = await import(path) as { cases: { id: string }[]; assertTracerCases(entries: { id: string }[]): void };
    manifest.assertTracerCases(manifest.cases);
    try { manifest.assertTracerCases(manifest.cases.filter(item => item.id !== 'chips-basic')); }
    catch (error) { return String(error); }
    return 'incorrectly accepted missing chip case';
  }, '/tools/ui-library/manifest.ts');
  expect(facts).toBe('Error: Missing tracer cases: chips-basic');
  await page.screenshot({ path: 'tests/visual/__out__/ui-library/tracer-colors.png', fullPage: true });
});

test('icon tooltip atom: native hover, focus, Escape, locked text and locales', async ({ page }) => {
  const frame = await openCase(page, 'icon-tooltip', { query: '&view=whole&verify=off' });
  const button = frame.locator('#tooltip-trigger');
  await button.hover();
  await expect(frame.getByRole('tooltip')).toHaveText('Umkleide');
  await frame.getByRole('tooltip').hover();
  await expect(frame.getByRole('tooltip')).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(frame.getByRole('tooltip')).toHaveCount(0);
  await button.focus();
  await expect(frame.getByRole('tooltip')).toHaveText('Umkleide');
  await page.keyboard.press('Escape');
  await expect(frame.getByRole('tooltip')).toHaveCount(0);
  await expect(button).toBeFocused();
  await frame.locator('#tooltip-locked').focus();
  await expect(frame.getByRole('tooltip')).toHaveText('Umkleide: erst ein Profil anlegen');
  await page.getByLabel('Locale', { exact: true }).selectOption('en');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await preview(page).locator('#tooltip-locked').focus();
  await expect(preview(page).getByRole('tooltip')).toHaveText('Wardrobe: create a profile first');
});

test('icon tooltip atom: every catalog state verifies', async ({ page }) => {
  await openCase(page, 'icon-tooltip');
  for (const state of ['closed', 'hover', 'focus', 'locked', 'escape', 'touch-dismissed', 'beside']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
});


test.describe('touch tooltip', () => {
  test.use({ hasTouch: true });
  test('locked main-screen inventory tap keeps no tooltip or focus label open', async ({ page }) => {
    const frame = await openCase(page, 'home-guest', { query: '&verify=off' });
    const button = frame.locator('#m-inv1');
    // Rendered settles the card, but this home bar has its own delayed .fly entrance.
    // A raw touchscreen tap cannot follow a button still moving under its sampled coordinates.
    await frame.locator('.home-nav').evaluate(async el => {
      await Promise.all(el.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished));
    });
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    await expect(frame.getByRole('tooltip')).toHaveText('Umkleide: erst ein Profil anlegen');
    // Playwright's locator.tap waits for aria-disabled to clear; the real locked control explains the lock on tap.
    const box = (await button.boundingBox())!;
    expect(box.y + box.height / 2, 'raw touch target is inside the outer viewport').toBeLessThan(page.viewportSize()!.height);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(frame.getByRole('tooltip')).toHaveCount(0);
    await expect(frame.locator('#m-step1')).not.toHaveAttribute('hidden');
    await expect(frame.locator('#toast')).toContainText('Umkleide: erst ein Profil anlegen.');
  });
});

test('monocle contact sheet shows every eye family in both directions', async ({ page }) => {
  const frame = await openCase(page, 'canvas-monocle', { query: '&view=whole' });
  await expect(frame.locator('canvas[data-monocle][data-drawn="true"]')).toHaveCount(12);
  for (const eyes of ['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops']) {
    for (const idx of [0, 1]) await expect(frame.locator(`canvas[data-monocle="${eyes}-${idx}"]`)).toBeVisible();
  }
  await frame.locator('#canvas-specimens').screenshot({ path: 'tests/visual/__out__/ui-library/monocle-faces.png' });
});

for (const lang of ['de', 'en']) test(`wardrobe seasonal offer is isolated from ordinary categories (${lang})`, async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-seasonal', { query: `&view=whole&locale=${lang}&verify=off` });
  await expect(frame.locator('#inv-grid > .inv-countdown')).toBeVisible();
  for (const id of ['santahat', 'ball:present', 'treestar']) await expect(frame.locator(`#inv-grid .inv-main[data-part="${id}"]`)).toBeEnabled();
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('#inv-grid .inv-main[data-part="ball:present"]')).toHaveCount(0);
});

for (const lang of ['de', 'en']) {
  for (const state of ['in-season', 'out-of-season', 'owned']) {
    test(`present ball wardrobe ${state} (${lang})`, async ({ page }) => {
      const frame = await openCase(page, `wardrobe-present-${state}`, { query: `&view=whole&locale=${lang}` });
      const tile = frame.locator('#inv-grid .inv-main[data-part="ball:present"]');
      if (state === 'owned') {
        await expect(tile).toBeVisible();
        await expect(tile).toHaveAttribute('aria-pressed', 'true');
        await expect(frame.locator('#inv-foot')).toBeHidden();
      } else {
        // Unowned seasonal items appear only on their wardrobe season tab (#2296).
        await expect(frame.locator('#inv-grid .inv-main[data-part="ball:logo"]')).toBeVisible();
        await expect(tile).toHaveCount(0);
        await expect(frame.locator('#inv-foot')).toBeHidden();
      }
    });
  }
}

test('present ball sheet shows every rule size and spin angle', async ({ page }) => {
  const frame = await openCase(page, 'canvas-present-ball', { query: '&view=whole' });
  await expect(frame.locator('canvas[data-present][data-drawn="true"]')).toHaveCount(12);
  for (const size of ['mini', 'normal', 'huge']) for (let turn = 0; turn < 4; turn++) {
    await expect(frame.locator(`canvas[data-present="${size}-${turn}"]`)).toBeVisible();
  }
});

test('owning the present does not unlock the wardrobe achievement', async ({ page }) => {
  const frame = await openCase(page, 'stats-seasonal-wardrobe', { query: '&view=whole' });
  const wardrobe = frame.locator('#pf-ach .achr').filter({ hasText: 'Besessene Kosmetik' });
  await expect(wardrobe).toHaveClass(/locked/);
  await expect(wardrobe.locator('small')).toContainText('4 / 5');
});

test('crab contact sheet verifies every colour and reaction state', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-crabs', { query: '&view=whole' });
  for (const state of ['red', 'blue', 'purple', 'olive', 'gold', 'scared', 'party']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-crab="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-crab]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('crab-sheet.png') });
});

test('jellyfish contact sheet verifies day and night', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-jellyfish', { query: '&view=whole' });
  for (const state of ['day', 'night']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-jellyfish="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-jellyfish]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('jellyfish-sheet.png') });
});

test('octopus contact sheet verifies emergence, wave and both retreats', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-octopus', { query: '&view=whole' });
  for (const state of ['rising', 'waving', 'sinking', 'tapped']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-octopus="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-octopus]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('octopus-sheet.png') });
});

test('compact popups stack three and queue the fourth until dismissal', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  await page.getByRole('button', { name: 'Show queue', exact: true }).click();
  await expect(page.locator('#toast .toast-item')).toHaveCount(3);
  await expect(page.locator('#toast')).not.toContainText('Queued');
  await page.locator('#toast .toast-item').first().click();
  await expect(page.locator('#toast .toast-item')).toHaveCount(3);
  await expect(page.locator('#toast .toast-item').last()).toContainText('Queued');
  await page.locator('#toast .toast-item').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#toast .toast-item')).toHaveCount(2);
  await page.locator('#toast .toast-item').first().focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .toast-item')).toHaveCount(0, { timeout: 6000 });
});

test('compact popups restore focus after timed expiry', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  const origin = page.getByRole('button', { name: 'Show toast', exact: true });
  await origin.focus();
  await page.clock.install(); await page.clock.pauseAt(new Date());
  await page.keyboard.press('Enter');
  await page.locator('#toast .toast-item').focus();
  await page.clock.runFor(4001);
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
  await expect(origin).toBeFocused();
});

test('compact popups move timed-expiry focus to a remaining popup without stealing outside focus', async ({ page }) => {
  await openCase(page, 'feedback-toast', { frame: true, query: '&verify=off' });
  const origin = page.getByRole('button', { name: 'Show toast', exact: true });
  await origin.focus();
  await page.clock.install(); await page.clock.pauseAt(new Date());
  await page.keyboard.press('Enter');
  await page.clock.runFor(1000);
  await page.evaluate(async () => {
    const path = '/src/ui/components/toast.ts';
    const { toast } = await import(/* @vite-ignore */ path); toast('Remaining popup');
  });
  await page.locator('#toast .toast-item').first().focus();
  await page.clock.runFor(3001);
  await expect(page.locator('#toast .toast-item')).toHaveCount(1);
  await expect(page.locator('#toast .toast-item')).toBeFocused();
  await origin.focus();
  await page.clock.runFor(1000);
  await expect(page.locator('#toast .toast-item')).toHaveCount(0);
  await expect(origin).toBeFocused();
});

test('compact popups show during a remote pause but stay deferred during a live AFK warning', async ({ page }) => {
  await openCase(page, 'online-pause-remote', { frame: true, query: '&verify=off' });
  await expect(page.locator('#op-note')).not.toBeEmpty();
  await page.evaluate(async () => {
    const path = '/src/ui/components/toast.ts';
    const { toast } = await import(/* @vite-ignore */ path); toast('Paused notification');
  });
  await expect(page.locator('#toast .toast-item')).toBeVisible();
  await page.evaluate(async () => {
    const path = '/tools/ui-library/net-fixture.ts';
    const { cur } = await import(/* @vite-ignore */ path);
    const fixture = cur(); fixture.online.phase = 'playing';
    fixture.online.afk[0] = { warning: true, left: 20 }; fixture.render();
  });
  await expect(page.locator('#online-pause')).toBeVisible();
  await expect(page.locator('#op-note')).toBeEmpty();
  await expect(page.locator('#toast')).toBeHidden();
  await page.evaluate(async () => {
    const path = '/tools/ui-library/net-fixture.ts';
    const { cur } = await import(/* @vite-ignore */ path);
    const fixture = cur(); fixture.online.phase = 'paused-remote'; fixture.render();
  });
  await expect(page.locator('#toast .toast-item')).toBeVisible();
});

// Result board (#1204 T6, mockup C `S.resultBot`): one card sits on the narrow 520px board and fills the body column.
// It holds four rows (name with colour, streak, +XP/+Gold, level pill), 142px today; 148 leaves room for font metrics only.
// The streak row is there because the case settles a won full bot game through settleGame(), and a first win ends on streak 1 (#2270).
test('measure match-end reward card dimensions', async ({ page }) => {
  await openCase(page, 'game-over-awards', { frame: true, query: '&state=one-award' });
  const card = page.locator('.award'); await expect(card).toHaveCount(1);
  // The board opens with panel-lift (scale .96 to 1 with an overshoot easing); a read mid-lift measures up to 520.6 px (#1534).
  await card.evaluate(el => Promise.all(el.closest('.board')!.getAnimations().map(a => a.finished)));
  const m = await card.evaluate(el => ({
    card: el.getBoundingClientRect(),
    column: el.parentElement!.getBoundingClientRect().width,
    board: el.closest('.board')!.getBoundingClientRect().width,
  }));
  expect(m.board).toBeLessThanOrEqual(520);
  expect(Math.abs(m.card.width - m.column)).toBeLessThanOrEqual(1);
  expect(m.card.height).toBeLessThanOrEqual(148);
});

test('compact popups catalog states all verify', async ({ page }) => {
  // The frames mount serially. Let the queue drain as in the catalog before checking every result.
  await openCase(page, 'feedback-toast');
  for (const state of feedback('feedback-toast').states) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
});

test('compact popups keep long text readable within two lines', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await openVerifiedFrame(page, 'feedback-toast', 'text-toast', 'noon', { holdToasts: true });
  await page.clock.fastForward(4001);
  const text = page.locator('#toast .tt');
  await expect(text).toBeVisible();
  await expect(page.locator('#toast.show .toast-item:not(.achtoast)')).toHaveCount(1);
  const size = await text.evaluate(el => ({ height: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight), scroll: el.scrollHeight }));
  expect(size.height).toBeGreaterThan(size.line * 1.5);
  expect(size.height).toBeLessThanOrEqual(size.line * 2 + 1);
  expect(size.scroll).toBeLessThanOrEqual(size.height);
});

test('achievement glyph library shows all achievement drawings including the six proposals', async ({ page }) => {
  const frame = await openCase(page, 'registry-achievements', { query: '&verify=on&view=whole' });
  const { ACH } = await import('../../src/data/achievements');
  await expect(frame.locator('.achr .ach-glyph')).toHaveCount(ACH.length);
  await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
  const drawings = await frame.locator('.achr .ach-glyph').evaluateAll(els => els.slice(0, 8).map(el => ({
    viewBox: el.getAttribute('viewBox'), stroke: getComputedStyle(el).strokeWidth, fill: getComputedStyle(el).fill, html: el.innerHTML,
  })));
  expect(drawings).toHaveLength(8);
  for (const drawing of drawings) {
    expect(drawing.viewBox).toBe('0 0 32 32');
    expect(drawing.stroke).toBe('2.2px');
    expect(drawing.fill).toBe('none');
  }
  expect(new Set(drawings.slice(0, 6).map(d => d.html)).size).toBe(6);
  await frame.locator('.achlist').screenshot({ path: test.info().outputPath('achievement-glyph-proposals.png') });
});

// #1377: a chip selected without a keyboard (a fixture's click(), a tap on a chip half under the fade) scrolls into view.
for (const id of ['wardrobe-preview-purchase', 'wardrobe-categories']) {
  test(`${id}: every chip a click selects is fully in view (fr, 390x844)`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await openCase(page, id, { query: '&view=whole&locale=fr&viewport=390x844' });
    // Level 1 fits without scrolling (wardrobe-levels.spec.ts); the second row of Wobble's categories is the one that scrolls (#2608).
    await frame.locator('#inv-cats [data-chip="wobble"]').click();
    const row = frame.locator('#inv-subcats');
    const ids = await row.locator('[data-chip]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.chip!));
    expect(ids.length).toBeGreaterThan(4);
    for (const chip of [...ids].reverse()) {
      await row.evaluate((el, c) => el.querySelector<HTMLElement>(`[data-chip="${c}"]`)!.click(), chip);
      const gap = await row.evaluate(el => {
        const on = el.querySelector<HTMLElement>('[data-chip][aria-selected="true"]')!, r = el.getBoundingClientRect(), c = on.getBoundingClientRect();
        return { chip: on.dataset.chip, left: c.left - r.left, right: r.right - c.right };
      });
      expect(gap.chip).toBe(chip);
      expect(gap.left, `${chip} cut on the left`).toBeGreaterThanOrEqual(0);
      expect(gap.right, `${chip} cut on the right`).toBeGreaterThanOrEqual(0);
    }
  });
}

// #1377: every card title fits the ribbon on one line in every language. The ribbon is 44px high, so a second line is cut.
const TITLE_KEYS = ['admin.title', 'menu.news.title', 'quests.title', 'screens.ownProfile.title', 'screens.publicProfile.title'] as const;
for (const [locale, dict] of Object.entries({ de, en, es, it: itLang, pl, fr, tr, da })) {
  for (const viewport of ['390x844', '1280x800']) {
    test(`card titles fit the ribbon on one line (${locale}, ${viewport})`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 1600 });
      const frame = await openCase(page, 'stats-stats', { query: `&view=whole&locale=${locale}&viewport=${viewport}` });
      const titles = [...new Set(Object.entries(dict).filter(([key]) => key.startsWith('screens.title.') || (TITLE_KEYS as readonly string[]).includes(key)).map(([, text]) => String(text)))];
      expect(titles.length).toBeGreaterThan(8);
      for (const text of titles) {
        const fit = await frame.locator('#m-title').evaluate(async (h1, value) => {
          h1.textContent = value;
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const ribbon = h1.parentElement!.getBoundingClientRect(), card = h1.closest('.cardwrap')!.getBoundingClientRect();
          return { wide: h1.scrollWidth - h1.clientWidth, high: h1.scrollHeight - h1.clientHeight, out: Math.max(card.left - ribbon.left, ribbon.right - card.right) };
        }, text);
        expect(fit.wide, `${text}: cut on the right`).toBeLessThanOrEqual(0);
        expect(fit.high, `${text}: wraps to a second line`).toBeLessThanOrEqual(0);
        expect(fit.out, `${text}: ribbon leaves the card`).toBeLessThanOrEqual(0);
      }
    });
  }
}

test('start wait: while a live start waits for its ticket the layer takes every click and key (#1540)', async ({ page }) => {
  for (const state of ['waiting', 'input-blocked']) await openVerifiedFrame(page, 'feedback-start-wait', state);
  const covered = await page.evaluate(() => {
    const b = document.querySelector('#fb-wait-start')!.getBoundingClientRect();
    return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('#start-wait');
  });
  expect(covered, 'a click on the start button lands on the layer').toBe(true);
  const seen = await page.evaluate(() => {
    let n = 0;
    addEventListener('keydown', () => { n++; });
    for (const key of ['ArrowDown', 'Tab', 'Escape']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    return n;
  });
  expect(seen, 'navigation and Escape reach no underlying handler').toBe(0);
});

test('start wait: Cancel appears focused and returns to the initiating control (#2314)', async ({ page }) => {
  await openVerifiedFrame(page, 'feedback-start-wait', 'cancel-ready');
  await expect(page.locator('#start-wait-cancel')).toBeFocused();
  await page.locator('#start-wait-cancel').click();
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#fb-wait-start')).toBeFocused();
  await openVerifiedFrame(page, 'feedback-start-wait', 'cancelled');
});

test('canvas interpolation shows previous, half-tick and current through the canonical renderer', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-interpolation');
  const canvases = frame.locator('canvas[data-interpolation][data-drawn="true"]');
  await expect(canvases).toHaveCount(3);
  const paintings = await canvases.evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paintings).size).toBe(3);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('interpolation.png') });
});

for (const [state, message] of [
  ['ticket-version-toast', 'Spielversion geändert: für Belohnungen neu laden'],
  ['ticket-refused-toast', 'Match nicht bestätigt: keine Belohnung'],
  ['ticket-offline-toast', 'Offline: Dieses Match bringt keine Belohnung'],
  ['ticket-busy-toast', 'Gerade zu viel los – versuch es später noch mal'],
  ['ticket-blocked-refused-toast', 'Matchstart abgelehnt: nicht bestätigt'],
  ['ticket-server-error-toast', 'Match nicht bestätigt: keine Belohnung'],
  ['ticket-wait-toast', 'Prüfung pausiert: 12 s warten'],
  ['ticket-career-wait-toast', 'Prüfung pausiert: 600 s warten'],
] as const) {
  test(`match start notice: ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'feedback-toast', state);
    await expect(page.locator('#toast .toast-item .tt')).toHaveText(message);
  });
}

test('catalog search opens exact IDs, clears with Escape and keeps the selected screen in view', async ({ page }) => {
  await openCase(page, 'home-profile');
  const search = page.getByLabel('Search cases');
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('  SETTINGS-DEFAULT ');
  const buttons = page.locator('#case-list button');
  await expect(buttons).toHaveCount(1);
  await expect(buttons.first()).toHaveAttribute('data-case-id', 'settings-default');
  await search.press('Enter');
  await expect(page.locator('#case-id')).toHaveText('settings-default');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await page.keyboard.press('/');
  await search.fill('not-a-library-case');
  await expect(page.locator('#results')).toContainText('No matches');
  await search.press('Escape');
  await expect(page.locator('#case-list [aria-current]')).toBeInViewport();
  await expect(page.locator('#case-list details[open] > summary').filter({ hasText: 'Settings' })).toBeVisible();
  await search.fill('chips.ts');
  await expect(page.locator('[data-case-id="chips-basic"]')).toBeVisible();
});

test('catalog fits large previews without resizing or reloading the game and folds navigation on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const frame = await openCase(page, 'home-profile', { query: 'viewport=1280x800&verify=off' });
  const preview = page.locator('#preview');
  const overflow = () => preview.evaluate(node => node.scrollWidth - node.clientWidth);
  await expect(preview).toBeInViewport();
  await expect(page.locator('#check-summary')).toHaveText('Checks off');
  expect(await overflow()).toBe(0);
  expect(await frame.locator('body').evaluate(() => [innerWidth, innerHeight])).toEqual([1280, 800]);
  const original = await page.locator('iframe').elementHandle();
  await page.getByLabel('Fit width').uncheck();
  await expect(page).toHaveURL(/fit=off/);
  expect(await overflow()).toBeGreaterThan(800);
  await page.getByLabel('Fit width').check();
  expect(await page.locator('iframe').evaluate((node, saved) => node === saved, original)).toBe(true);
  await page.locator('#browser > summary').click();
  await page.getByLabel('Search cases').fill('chips-basic');
  await page.locator('[data-case-id="chips-basic"]').click();
  await expect(page.locator('#browser')).not.toHaveAttribute('open', '');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#preview figure').first()).toBeInViewport();
  expect(await overflow()).toBe(0);
  await page.setViewportSize({ width: 1600, height: 960 });
  await expect(page.locator('#case-list [aria-current]')).toBeInViewport();
  await expect.poll(overflow).toBe(0);
});

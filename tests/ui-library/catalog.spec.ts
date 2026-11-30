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

const route = '/tools/ui-library/index.html';
const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');
/** Atoms default to a grid of state frames; interaction specs use the whole case in one frame (`view=whole`). */
async function openCase(page: Page, id: string, extra = '') {
  await page.goto(`${route}?case=${id}${extra}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return preview(page);
}

for (const locale of ['es', 'it', 'pl', 'fr', 'tr', 'da'] as const) {
  for (const viewport of ['1280x800', '390x844']) {
    test(`locale ${locale} renders canonical screens at ${viewport}`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 1600 });
      // The ordinary cases must accept the query too; the locale query works for every complete catalogue.
      let frame = await openCase(page, 'home-profile', `&locale=${locale}&viewport=${viewport}`);
      await expect(page.locator('#locale')).toHaveValue(locale);
      await expect(page.locator('#locale option')).toHaveText(['Deutsch', 'English', 'Español', 'Italiano', 'Polski', 'Français', 'Türkçe', 'Dansk']);
      await expect(frame.locator('html')).toHaveAttribute('lang', locale);
      await expect(frame.locator('#m-playbig .nav-label')).toHaveText(({ es: 'JUGAR', it: 'GIOCA', pl: 'GRAJ', fr: 'JOUER', tr: 'OYNA', da: 'SPIL' })[locale]);

      for (const id of ['home-locale-review', 'settings-locale-review']) {
        frame = await openCase(page, id, `&locale=${locale}&viewport=${viewport}`);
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
      await expect(frame.locator('#c-lang [role="combobox"]')).toHaveText(({ es: 'Spanish / Español', it: 'Italian / Italiano', pl: 'Polish / Polski', fr: 'French / Français', tr: 'Turkish / Türkçe', da: 'Danish / Dansk' })[locale]);
      await frame.locator('#c-lang [role="combobox"]').click();
      await expect(frame.locator('#c-lang [role="option"]')).toHaveText(['German / Deutsch', 'English', 'Spanish / Español', 'Italian / Italiano', 'Polish / Polski', 'French / Français', 'Turkish / Türkçe', 'Danish / Dansk']);
      await frame.locator('#c-lang [role="combobox"]').press('Escape');
      await page.getByRole('button', { name: 'Reset preview', exact: true }).click();
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      await expect(preview(page).locator('html')).toHaveAttribute('lang', locale);
      await expect(page).toHaveURL(new RegExp(`locale=${locale}`));
      frame = await openCase(page, 'settings-default', `&verify=off&locale=${locale}&viewport=${viewport}`);
      await frame.locator('#c-lang [role="combobox"]').click();
      await expect(frame.locator('#c-lang [role="option"]')).toHaveText(['German / Deutsch', 'English', 'Spanish / Español', 'Italian / Italiano', 'Polish / Polski', 'French / Français', 'Turkish / Türkçe', 'Danish / Dansk']);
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
    const frame = await openCase(page, 'home-profile', `&locale=${locale}&viewport=390x844`);
    const labels = await fitReport(frame, '.home-nav-side .nav-label');
    expect(labels.length, locale).toBeGreaterThan(3);
    for (const label of labels) expect(label, `${locale} ${label.id}`).toMatchObject({ fits: true });
    if (locale === 'de') for (const label of labels) expect(label.size, `${locale} ${label.id}`).toBe('12.5px');
  }
});

// Quests re-render #m-quests and the quest root with innerHTML: the new label sits in the same box, and a later resize
// with no other menu mutation must still refit it.
test('a label re-rendered inside the same box still refits on resize', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tools/ui-library/frame.html?case=home-profile&locale=da&verify=off');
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

test('quest tab row fits its panel in every language', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1600 });
  for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const) {
    const frame = await openCase(page, 'quests-daily-open-desktop', `&view=whole&locale=${locale}&viewport=1280x800`);
    const rows = await fitReport(frame, '[data-quest-tabs]');
    expect(rows, locale).toHaveLength(1);
    expect(rows[0], locale).toMatchObject({ fits: true });
    if (locale === 'de' || locale === 'en') expect(await frame.locator('[data-quest-tabs] [role=tab]:visible').first().evaluate(tab => getComputedStyle(tab).fontSize), locale).toBe('15px');
  }
});

test('home-pad-navigation uses the production focus ring and pointer dismissal', async ({ page }) => {
  await openCase(page, 'home-pad-navigation');
  for (const state of ['pad-focus', 'pointer-focus', 'toolbar-pad-focus', 'pad-history-event', 'pad-history-most']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
});

test('tournament pad focus uses the existing menu ring outside the menu container', async ({ page }) => {
  const frame = await openCase(page, 'tournament-running');
  await expect(page.locator('#expectations li[data-state="pad-focus"]')).toHaveAttribute('data-status', 'pass');
  await expect(frame.locator('#t-go')).toBeFocused();
  await expect(frame.locator('#t-go')).toHaveCSS('outline-width', '4px');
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
  await openCase(page, 'foundation-buttons');
  await page.evaluate(() => window.scrollTo(0, 700));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  for (const selector of ['nav', '.toolbar']) {
    const box = await page.locator(selector).boundingBox();
    expect(box!.y, selector).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, selector).toBeLessThanOrEqual(900);
  }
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
  await openCase(page, 'home-profile', '&verify=off');
  const viewport = page.locator('#viewport');
  const geometry = () => page.locator('.toolbar').evaluate(toolbar => ({
    height: toolbar.getBoundingClientRect().height,
    top: toolbar.getBoundingClientRect().top,
    previewTop: document.getElementById('preview')!.getBoundingClientRect().top,
    selectWidth: document.getElementById('viewport')!.getBoundingClientRect().width,
    rows: new Set(Array.from(toolbar.children, child => {
      const box = child.getBoundingClientRect(); return Math.round(box.top + box.height / 2);
    })).size,
  }));
  const initial = await geometry();
  console.log('catalog toolbar geometry', JSON.stringify(initial));
  expect(initial.height, 'one control row plus toolbar padding and border').toBe(67);
  expect(initial.rows, 'every control stays on the same row').toBe(1);
  expect(initial.previewTop, 'the home-profile preview keeps its top edge').toBe(427);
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
      await page.goto(`/tools/ui-library/${file}?case=foundation-buttons`);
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
  const frame = await openCase(page, 'wardrobe-dismiss', '&view=whole&verify=off');
  await frame.locator('#inv-cats [data-chip="ball"]').click();
  await expect(frame.locator('#m-inventory')).toBeVisible();
  await frame.locator('#c').click({ position: { x: 10, y: 160 } });
  await expect(frame.locator('#m-inventory')).toBeHidden();
  await expect(page.locator('#events')).toContainText('scene.focusMenuFigure: false');
});

test('tracer chips: native selected, disabled, keyboard, fresh reset, locale and viewport', async ({ page }) => {
  await page.goto(`${route}?case=chips-basic&view=whole`);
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
  await expect(page.locator('#coverage')).toContainText('Open:');
  await expect(page.locator('#sources a').first()).toHaveAttribute('href', /src\/ui\/components\/chips.ts/);
});

test('tracer navigation/search and real help-tip hover, sticky, Escape and upward placement', async ({ page }) => {
  const frame = await openCase(page, 'help-tip', '&view=whole&verify=off');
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
  const frame = await openCase(page, 'settings-default', '&verify=off');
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
    const frame = await openCase(page, 'settings-tilt-permission', '&verify=off');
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
  await page.goto(`${route}?case=foundation-range-number`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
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
    const frame = await openCase(page, 'settings-tilt-permission', `&viewport=${viewport}&verify=off`);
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


test('tracer locked and registry colors remain current; mandatory case omission fails', async ({ page }) => {
  await openCase(page, 'chips-locked', '&view=whole');
  const locked = preview(page).locator('.chips.locked');
  await expect(locked).toBeVisible();
  await expect(locked.locator('button').first()).not.toBeDisabled();
  // A locked chip stays focusable for reading but never picks: not by keyboard (Enter, Space) and not by a scripted click
  // (the pad's confirm and the menu's Enter click it that way).
  for (const key of ['Enter', 'Space']) { await locked.locator('button').nth(1).focus(); await page.keyboard.press(key); }
  await locked.locator('button').nth(1).evaluate(el => (el as HTMLButtonElement).click());
  // Positive control on the same event log: a free group picks and logs, its locked twin stays silent.
  await openCase(page, 'foundation-selection', '&view=whole');
  const groups = preview(page).locator('.chips');
  await groups.nth(0).locator('button').nth(1).focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#events')).toContainText('selection.free: "b"');
  for (const key of ['Enter', 'Space']) { await groups.nth(1).locator('button').nth(2).focus(); await page.keyboard.press(key); }
  await groups.nth(1).locator('button').nth(2).evaluate(el => (el as HTMLButtonElement).click());
  await expect(page.locator('#events')).not.toContainText('selection.locked');
  await openCase(page, 'chips-locked', '&view=whole');
  for (const key of ['Enter', 'Space']) { await preview(page).locator('.chips.locked button').nth(1).focus(); await page.keyboard.press(key); }
  await expect(page.locator('#events')).not.toContainText('locked.pick');
  await openCase(page, 'chips-colors', '&view=whole');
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
  const frame = await openCase(page, 'icon-tooltip', '&view=whole&verify=off');
  const button = frame.locator('#tooltip-trigger');
  await button.hover();
  await expect(frame.getByRole('tooltip')).toHaveText('Inventar');
  await frame.getByRole('tooltip').hover();
  await expect(frame.getByRole('tooltip')).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(frame.getByRole('tooltip')).toHaveCount(0);
  await button.focus();
  await expect(frame.getByRole('tooltip')).toHaveText('Inventar');
  await page.keyboard.press('Escape');
  await expect(frame.getByRole('tooltip')).toHaveCount(0);
  await expect(button).toBeFocused();
  await frame.locator('#tooltip-locked').focus();
  await expect(frame.getByRole('tooltip')).toHaveText('Inventar: erst ein Profil anlegen');
  await page.getByLabel('Locale', { exact: true }).selectOption('en');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await preview(page).locator('#tooltip-locked').focus();
  await expect(preview(page).getByRole('tooltip')).toHaveText('Inventory: create a profile first');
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
    const frame = await openCase(page, 'home-guest', '&verify=off');
    const button = frame.locator('#m-inv1');
    // Rendered settles the card, but this home bar has its own delayed .fly entrance.
    // A raw touchscreen tap cannot follow a button still moving under its sampled coordinates.
    await frame.locator('.home-nav').evaluate(async el => {
      await Promise.all(el.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished));
    });
    await button.scrollIntoViewIfNeeded();
    await button.focus();
    await expect(frame.getByRole('tooltip')).toHaveText('Inventar: erst ein Profil anlegen');
    // Playwright's locator.tap waits for aria-disabled to clear; the real locked control explains the lock on tap.
    const box = (await button.boundingBox())!;
    expect(box.y + box.height / 2, 'raw touch target is inside the outer viewport').toBeLessThan(page.viewportSize()!.height);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(frame.getByRole('tooltip')).toHaveCount(0);
    await expect(frame.locator('#m-step1')).not.toHaveAttribute('hidden');
    await expect(frame.locator('#toast')).toContainText('Inventar: erst ein Profil anlegen.');
  });
});

test('monocle contact sheet shows every eye family in both directions', async ({ page }) => {
  const frame = await openCase(page, 'canvas-monocle', '&view=whole');
  await expect(frame.locator('canvas[data-monocle][data-drawn="true"]')).toHaveCount(12);
  for (const eyes of ['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops']) {
    for (const idx of [0, 1]) await expect(frame.locator(`canvas[data-monocle="${eyes}-${idx}"]`)).toBeVisible();
  }
  await frame.locator('#canvas-specimens').screenshot({ path: 'tests/visual/__out__/ui-library/monocle-faces.png' });
});

for (const [lang, label] of [['de', 'Nur im Winter'], ['en', 'Winter only']] as const) {
  test(`seasonal shop shows its winter window and hides the offer in summer (${lang})`, async ({ page }) => {
    let frame = await openCase(page, 'shop-seasonal-in-season', `&view=whole&locale=${lang}`);
    for (const id of ['santahat', 'ball:present', 'color:Schneemann']) {
      await expect(frame.locator(`.shopitem[data-part="${id}"] .shop-season`), id).toHaveText(label);
      await expect(frame.locator(`.shopitem[data-part="${id}"] .shop-countdown`), id).toBeVisible();
      await expect(frame.locator(`.shopitem[data-part="${id}"]`), id).toBeEnabled();
    }
    frame = await openCase(page, 'shop-featured-in-season', `&view=whole&locale=${lang}`);
    await expect(frame.locator('.shopitem[data-part="santahat"]')).toHaveCount(0);
    await expect(frame.locator('.shopitem[data-part="knighthelmet"]')).toBeVisible();
    frame = await openCase(page, 'shop-featured-out-of-season', `&view=whole&locale=${lang}`);
    for (const id of ['santahat', 'ball:present', 'color:Schneemann']) await expect(frame.locator(`.shopitem[data-part="${id}"]`), id).toHaveCount(0);
    await expect(frame.locator('.shopitem[data-part="knighthelmet"]')).toBeVisible();
  });
}

for (const viewport of ['1280x800', '390x844']) {
  for (const [lang, label] of [['de', 'Nur im Winter'], ['en', 'Winter only']] as const) {
    for (const state of ['in-season', 'out-of-season']) {
      test(`seasonal wardrobe ${state} shows its purchase window (${lang}, ${viewport})`, async ({ page }) => {
        // Keep the complete phone iframe reachable for native footer clicks, as in t3.spec.ts.
        await page.setViewportSize({ width: 1600, height: 1600 });
        const frame = await openCase(page, `wardrobe-${state}`, `&view=whole&locale=${lang}&viewport=${viewport}`);
        expect(await frame.locator('html').evaluate(() => `${innerWidth}x${innerHeight}`)).toBe(viewport);
        const bar = frame.locator('#inv-buybar'), price = frame.locator('#inv-buy-price'), buy = frame.locator('#inv-buy');
        await expect(bar).toBeVisible();
        await expect(price).toBeVisible();
        await expect(price).toContainText(lang === 'de' ? '60 Gold' : '60 gold');
        if (state === 'in-season') {
          await expect(price).toContainText(label);
          await expect(buy).toBeEnabled();
        } else {
          await expect(buy).toBeDisabled();
          await expect(buy).toHaveText(label);
        }
        await frame.locator('body').evaluate(async () => { await document.fonts.ready; });
        for (const element of [price, buy, frame.locator('#inv-no')]) {
          await expect(element).toBeVisible();
          await expect.poll(() => element.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1;
          })).toBe(true);
        }
        await bar.screenshot({ path: `tests/visual/__out__/ui-library/wardrobe-seasonal-${state}-${lang}-${viewport}.png` });
        await frame.locator('#inv-no').click();
        // #1683: the open strip keeps the name and price; Cancel only ends the trial, and its season line goes with it.
        await expect(price).toBeVisible();
        await expect(price).not.toContainText(label);
        await frame.locator('#inv-grid .inv-main[data-part="headband"]').click();
        await expect(buy).toBeEnabled();
        await expect(price).not.toContainText(label);
      });
    }
  }
}

for (const lang of ['de', 'en']) {
  for (const state of ['in-season', 'out-of-season', 'owned']) {
    test(`present ball wardrobe ${state} (${lang})`, async ({ page }) => {
      const frame = await openCase(page, `wardrobe-present-${state}`, `&view=whole&locale=${lang}`);
      const tile = frame.locator('#inv-grid .inv-main[data-part="ball:present"]');
      if (state === 'owned') {
        await expect(tile).toBeVisible();
        await expect(tile).toHaveAttribute('aria-pressed', 'true');
        await expect(frame.locator('#inv-foot')).toBeHidden();
      } else {
        // Unowned seasonal items are sold in the shop only (#1236).
        await expect(frame.locator('#inv-grid .inv-main[data-part="ball:logo"]')).toBeVisible();
        await expect(tile).toHaveCount(0);
        await expect(frame.locator('#inv-foot')).toBeHidden();
      }
    });
  }
}

test('present ball sheet shows every rule size and spin angle', async ({ page }) => {
  const frame = await openCase(page, 'canvas-present-ball', '&view=whole');
  await expect(frame.locator('canvas[data-present][data-drawn="true"]')).toHaveCount(12);
  for (const size of ['mini', 'normal', 'huge']) for (let turn = 0; turn < 4; turn++) {
    await expect(frame.locator(`canvas[data-present="${size}-${turn}"]`)).toBeVisible();
  }
});

test('owning the present does not unlock the wardrobe achievement', async ({ page }) => {
  const frame = await openCase(page, 'stats-seasonal-wardrobe', '&view=whole');
  const wardrobe = frame.locator('#pf-ach .achr').filter({ hasText: 'Besessene Kosmetik' });
  await expect(wardrobe).toHaveClass(/locked/);
  await expect(wardrobe.locator('small')).toContainText('4 / 5');
});

test('crab contact sheet verifies every colour and reaction state', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-crabs', '&view=whole');
  for (const state of ['red', 'blue', 'purple', 'olive', 'gold', 'scared', 'party']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-crab="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-crab]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('crab-sheet.png') });
});

test('jellyfish contact sheet verifies day and night', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-jellyfish', '&view=whole');
  for (const state of ['day', 'night']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-jellyfish="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-jellyfish]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('jellyfish-sheet.png') });
});

test('octopus contact sheet verifies emergence, wave and both retreats', async ({ page }, info) => {
  const frame = await openCase(page, 'canvas-octopus', '&view=whole');
  for (const state of ['rising', 'waving', 'sinking', 'tapped']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-octopus="${state}"]`)).toBeVisible();
  }
  const paints = await frame.locator('canvas[data-octopus]').evaluateAll(nodes => nodes.map(node => (node as HTMLCanvasElement).toDataURL()));
  expect(new Set(paints).size).toBe(paints.length);
  await frame.locator('#canvas-specimens').screenshot({ path: info.outputPath('octopus-sheet.png') });
});

test('compact popups stack three and queue the fourth until dismissal', async ({ page }) => {
  await page.goto('/tools/ui-library/frame.html?case=feedback-toast&verify=off');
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
  await page.goto('/tools/ui-library/frame.html?case=feedback-toast&verify=off');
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
  await page.goto('/tools/ui-library/frame.html?case=feedback-toast&verify=off');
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
  await page.goto('/tools/ui-library/frame.html?case=online-pause-remote&verify=off');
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
// It holds three rows (name with colour, level pill, +XP/+Gold), 118px today; 124 leaves room for font metrics only.
test('measure match-end reward card dimensions', async ({ page }) => {
  await page.goto('/tools/ui-library/frame.html?case=game-over-awards&state=one-award');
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
  expect(m.card.height).toBeLessThanOrEqual(124);
});

test('compact popups catalog states all verify', async ({ page }) => {
  await page.addInitScript(() => {
    const rendered: string[] = []; Reflect.set(window, '__toastStates', rendered);
    window.addEventListener('message', event => {
      if (event.data?.channel === 'wb-ui-library' && event.data.type === 'rendered') {
        for (const result of event.data.verification) rendered.push(result.state);
      }
    });
  });
  await page.goto(`${route}?case=feedback-toast`);
  // State frames mount in sequence. The queue-draining state waits on the real four-second timer, so the test advances a controlled clock instead of polling real time.
  await page.clock.install();
  const states = ['text-toast', 'achievement-toast', 'warning-toast', 'purchase-toast', 'quest-toast', 'three-stacked', 'queue-draining', 'dismissed'];
  for (const state of states) {
    await expect.poll(async () => {
      await page.clock.fastForward(1000);
      return page.evaluate(state => (Reflect.get(window, '__toastStates') as string[]).includes(state), state);
    }).toBe(true);
  }
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  for (const state of states) {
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

test('achievement glyph library shows all 37 drawings including the six proposals', async ({ page }) => {
  const frame = await openCase(page, 'registry-achievements', '&verify=on&view=whole');
  await expect(frame.locator('.achr .ach-glyph')).toHaveCount(37);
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
    const frame = await openCase(page, id, '&view=whole&locale=fr&viewport=390x844');
    const row = frame.locator('#inv-cats');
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
const TITLE_KEYS = ['admin.title', 'menu.news.title', 'quests.title'] as const;
for (const [locale, dict] of Object.entries({ de, en, es, it: itLang, pl, fr, tr, da })) {
  for (const viewport of ['390x844', '1280x800']) {
    test(`card titles fit the ribbon on one line (${locale}, ${viewport})`, async ({ page }) => {
      await page.setViewportSize({ width: 1600, height: 1600 });
      const frame = await openCase(page, 'stats-stats', `&view=whole&locale=${locale}&viewport=${viewport}`);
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
    for (const key of ['Escape', 'Enter', ' ']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    return n;
  });
  expect(seen, 'Escape, Enter and Space reach no handler').toBe(0);
});

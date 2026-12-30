import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { INTERACTION_CONTROLS } from '../../tools/ui-library/cases/interaction.decl';

async function open(page: Page, id: string, verify = 'off') {
  return navigateCase(page, id, { query: `&verify=${verify}&view=whole` });
}

async function unguardedHover(frame: FrameLocator) {
  return frame.locator('body').evaluate(() => {
    const failures: string[] = [];
    function walk(rules: CSSRuleList, guarded = false): void {
      for (const rule of rules) {
        const inside = guarded || (rule instanceof CSSMediaRule && /\(hover\s*:\s*hover\)/.test(rule.conditionText));
        if (rule instanceof CSSStyleRule && rule.selectorText.includes(':hover') && !inside) failures.push(rule.cssText);
        if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules, inside);
        if (rule instanceof CSSImportRule && rule.styleSheet) walk(rule.styleSheet.cssRules, inside);
      }
    }
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return failures;
  });
}

test('all production hover effects require hover capability (#1895)', async ({ page }) => {
  const frame = await open(page, 'mode-select');
  const rules = await unguardedHover(frame);
  console.log(`unguarded hover rules: ${rules.length}`);
  expect(rules).toEqual([]);
  // Prove the audit detects a future regression, including nested groups and :has().
  await frame.locator('body').evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '@media (min-width:1px){.regression:has(button:hover){transform:translateY(-2px);box-shadow:0 6px black;background:red}}';
    document.head.append(style);
  });
  expect(await unguardedHover(frame)).toHaveLength(1);
});

test.describe('touch hover feedback', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('weekly banner and close controls rest after a tap (#1895)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let frame = await open(page, 'mode-select');
    expect(await frame.locator('body').evaluate(() => matchMedia('(hover:hover)').matches)).toBe(false);
    await frame.locator('#weekly-event-toggle').tap();
    await expect(frame.locator('.weekly-event')).toHaveCSS('transform', 'none');

    for (const [id, selector] of [['controls-compact', '.pclose'], ['online-quick-bar', '#oq-cancel']] as const) {
      frame = await open(page, id);
      const button = frame.locator(selector).first();
      const before = await button.evaluate(el => getComputedStyle(el).backgroundColor);
      await button.tap();
      await expect(button).toHaveCSS('background-color', before);
    }
  });
});

test('four existing mouse hover effects keep their appearance (#1895)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let frame = await open(page, 'mode-select');
  await frame.locator('#weekly-event-toggle').hover();
  await expect(frame.locator('.weekly-event')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
  await expect(frame.locator('#weekly-event-toggle')).toHaveCSS('box-shadow', 'rgb(29, 35, 64) 0px 6px 0px 0px, rgba(0, 0, 0, 0.2) 0px 16px 20px 0px');
  for (const [id, selector, property, expected] of [
    ['controls-compact', '.pclose', 'background-color', 'rgb(255, 247, 224)'],
    ['online-quick-bar', '#oq-cancel', 'background-color', 'rgba(29, 35, 64, 0.08)'],
  ] as const) {
    frame = await open(page, id);
    const control = frame.locator(selector).first();
    await control.hover();
    await expect(control).toHaveCSS(property, expected);
  }
  console.log('existing mouse hover effects preserved: 4/4');
});

test('the event popup X has the hover and press of every other close X (#2786)', async ({ page }) => {
  const looks = [];
  for (const [id, selector] of [['weekly-event-supported', '#weekly-event-close'], ['controls-compact', '.pclose']] as const) {
    const frame = await open(page, id);
    const x = frame.locator(selector).first();
    const look = () => x.evaluate(el => {
      el.getAnimations().forEach(animation => animation.finish());
      const { backgroundColor, transform, boxShadow, transition } = getComputedStyle(el);
      return { backgroundColor, transform, boxShadow, transition };
    });
    await x.hover();
    const hover = await look();
    await page.mouse.down();
    const press = await look();
    await page.mouse.move(0, 0);
    await page.mouse.up();
    looks.push({ hover, press });
  }
  expect(looks[0]!.hover.backgroundColor).toBe('rgb(255, 247, 224)');
  expect(looks[0]).toEqual(looks[1]);
});

const pressDistances = {
  button: 3, action: 3, chip: 3, tab: 0, dropdown: 3, help: 2, 'wardrobe-showcase': 2, wardrobe: 2,
  'item-action': 2, profile: 4, 'home-icon': 3, gold: 3, gear: 3, pause: 3,
};

/** What moves on a press: the control itself, but the whole card around the button of a wardrobe item (#3088). */
const moverOf = (name: string, control: Locator): Locator => name.startsWith('wardrobe') ? control.locator('xpath=..') : control;

for (const [name, , selector] of INTERACTION_CONTROLS) {
  test(`#1896 ${name}: native hover and press match the catalog preview`, async ({ page }) => {
    const frame = await open(page, `interaction-${name}`);
    const control = frame.locator(selector).first(), mover = moverOf(name, control);
    await expect(control).toBeVisible();
    await control.hover();
    await expect(control).toHaveCSS('background-color', name === 'help' ? 'rgb(29, 35, 64)' : 'rgb(255, 244, 220)');
    if (name === 'help') await expect(control).toHaveCSS('color', 'rgb(255, 255, 255)');
    const hover = await control.evaluate(el => getComputedStyle(el).backgroundColor);
    if (['button', 'help', 'gear'].includes(name)) await page.screenshot({ path: test.info().outputPath(`${name}-hover.png`) });
    await page.mouse.down();
    const distance = pressDistances[name];
    await expect(mover).toHaveCSS('transform', distance ? `matrix(1, 0, 0, 1, 0, ${distance})` : 'none');
    // Finish production transitions before comparing the held press with the preview.
    await mover.evaluate(el => el.getAnimations().forEach(animation => animation.finish()));
    const press = await mover.evaluate(el => ({ transform: getComputedStyle(el).transform, shadow: getComputedStyle(el).boxShadow }));
    const fill = await control.evaluate(el => ({ color: getComputedStyle(el).backgroundColor, image: getComputedStyle(el).backgroundImage }));
    await page.mouse.up(); await page.mouse.move(0, 0);
    const preview = await open(page, `interaction-${name}`, 'on');
    await expect(page.locator('#expectations li:not([data-status="pass"])')).toHaveCount(0);
    const sample = preview.locator(selector).first();
    await expect(sample).toHaveClass(/pressed/);
    await expect(moverOf(name, sample)).toHaveCSS('transform', press.transform);
    await expect(moverOf(name, sample)).toHaveCSS('box-shadow', press.shadow);
    await expect(sample).toHaveCSS('background-color', fill.color);
    await expect(sample).toHaveCSS('background-image', fill.image);
    await sample.evaluate(el => {
      el.classList.replace('pressed', 'hover');
      if (el.classList.contains('helpbtn')) el.dispatchEvent(new MouseEvent('mouseenter'));
    });
    await expect(sample).toHaveCSS('background-color', hover);
  });
}

test('#1896 selected chips, tabs and semantic fills retain their colour', async ({ page }) => {
  for (const [id, selector] of [['chips-basic', '.chip.on'], ['tab-row', '[aria-selected="true"]'], ['controls-compact', '.actions .primary, .btn.primary, .btn.danger-fill']] as const) {
    const frame = await open(page, id);
    for (const control of await frame.locator(selector).all()) {
      const before = await control.evaluate(el => ({ color: getComputedStyle(el).backgroundColor, image: getComputedStyle(el).backgroundImage }));
      await control.hover();
      expect(await control.evaluate(el => ({ color: getComputedStyle(el).backgroundColor, image: getComputedStyle(el).backgroundImage }))).toEqual(before);
      await page.mouse.move(0, 0);
    }
  }
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('#1896 touch never acquires the shared hover tint', async ({ page }) => {
    for (const [name, , selector] of INTERACTION_CONTROLS.filter(([name]) => name !== 'help')) {
      const frame = await open(page, `interaction-${name}`);
      const control = frame.locator(selector).first();
      const before = await control.evaluate(el => getComputedStyle(el).backgroundColor);
      await control.hover();
      await expect(control, name).toHaveCSS('background-color', before);
    }
  });
});

test('#1896 reduced motion makes feedback immediate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [name, , selector] of INTERACTION_CONTROLS) {
    const frame = await open(page, `interaction-${name}`);
    const control = frame.locator(selector).first();
    await control.hover(); await page.mouse.down();
    await expect(moverOf(name, control)).toHaveCSS('transition-duration', '0s');
    await page.mouse.up(); await page.mouse.move(0, 0);
  }
});

test('#1896 catalog displays rest, hover and held press together', async ({ page }) => {
  await navigateCase(page, 'interaction-button', { query: '&verify=on' });
  await expect(page.locator('#expectations li[data-status="pass"]')).toHaveCount(3);
  for (const [state, fill, transform] of [
    ['rest', 'rgb(255, 255, 255)', 'none'],
    ['hover', 'rgb(255, 244, 220)', 'none'],
    ['pressed', 'rgb(255, 244, 220)', 'matrix(1, 0, 0, 1, 0, 3)'],
  ] as const) {
    const control = page.frameLocator(`figure[data-state="${state}"] iframe`).locator('[data-state="buttons"] .btn').first();
    await expect(control).toHaveCSS('background-color', fill);
    await expect(control).toHaveCSS('transform', transform);
  }
});

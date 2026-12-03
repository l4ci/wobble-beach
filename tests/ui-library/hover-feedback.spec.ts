import { expect, test, type FrameLocator, type Page, type Locator } from '@playwright/test';
import { INTERACTION_CONTROLS } from '../../tools/ui-library/cases/interaction.decl';
import { openVerifiedFrame } from './verified-frame';

async function open(page: Page, id: string) {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&view=whole`);
  // Canonical source frames import the Vite graph; wait within the test budget rather than the 5s assertion default.
  await page.waitForFunction(() => document.getElementById('preview-state')?.textContent !== 'Loading', undefined, { timeout: 0 });
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
  if (id === 'wardrobe-preview-purchase') await frame.locator('#inv-grid .inv-tile:has(.inv-lock) .inv-main').first().click();
  return frame;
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

const standardControls = INTERACTION_CONTROLS.map(([, id, selector]) => [id, selector] as const);

for (const [id, selector] of standardControls) {
  test(`standard mouse hover tint: ${id} ${selector} (#1896)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await open(page, id);
    const control = frame.locator(selector).first();
    await control.hover();
    await expect(control).toHaveCSS('background-color', id === 'help-tip' ? 'rgb(29, 35, 64)' : 'rgb(255, 244, 220)');
  });
}

async function appearance(control: Locator) {
  return control.evaluate(el => {
    const cs = getComputedStyle(el);
    return { background: cs.backgroundColor, image: cs.backgroundImage, shadow: cs.boxShadow, transform: cs.transform };
  });
}

test('six existing mouse hover effects keep their appearance (#1895)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let frame = await open(page, 'mode-select');
  await frame.locator('#weekly-event-toggle').hover();
  await expect(frame.locator('.weekly-event')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
  await expect(frame.locator('#weekly-event-toggle')).toHaveCSS('box-shadow', 'rgb(29, 35, 64) 0px 6px 0px 0px, rgba(0, 0, 0, 0.2) 0px 16px 20px 0px');
  await frame.locator('.online-card .oc-link').first().hover();
  await expect(frame.locator('.online-card .oc-link').first()).toHaveCSS('text-decoration-thickness', '2px');
  for (const [id, selector, property, expected] of [
    ['controls-compact', '.pclose', 'background-color', 'rgb(255, 247, 224)'],
    ['online-quick-bar', '#oq-cancel', 'background-color', 'rgba(29, 35, 64, 0.08)'],
    ['profile-rank', '.pf-rank', 'text-decoration-thickness', '2px'],
  ] as const) {
    frame = await open(page, id);
    const control = frame.locator(selector).first();
    await control.hover();
    await expect(control).toHaveCSS(property, expected);
  }
  console.log('existing mouse hover effects preserved: 6/6');
});

test('selected, semantic, disabled and swatch fills survive hover (#1896)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let frame = await open(page, 'controls-compact');
  for (const selector of ['.chip.on', '[aria-selected=true]', '.btn:disabled', '.sw .chip', '.balls .chip']) {
    const control = frame.locator(selector).first();
    const before = await appearance(control);
    await control.hover({ force: true });
    const after = await appearance(control);
    expect(after.image, selector).toBe(before.image);
    // Gradients retain their image; solid selected, disabled and swatch fills retain their colour.
    if (before.image === 'none') expect(after.background, selector).toBe(before.background);
  }
  frame = await open(page, 'pause-actions');
  for (const selector of ['#p-resume.primary', '#p-main.danger']) {
    const control = frame.locator(selector);
    const before = await appearance(control);
    expect(before.image).not.toBe('none');
    await control.hover();
    expect((await appearance(control)).image).toBe(before.image);
  }
});

test.describe('standard controls on touch', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [id, selector] of standardControls) {
    test(`hover stays absent: ${id} ${selector} (#1896)`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const frame = await open(page, id);
      const control = frame.locator(selector).first();
      const before = await appearance(control);
      // Exercise shared hover CSS under real touch media facts without firing tooltip mouseenter handlers.
      await control.evaluate(el => el.classList.add('hover'));
      expect(await appearance(control)).toEqual(before);
    });
  }
});

test('gear and home gold sink by 3px with a 1px ink foot (#1896)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [id, selector] of [['settings-default', '#settings-button'], ['home-profile', '.home-top .gold-chip']] as const) {
    const frame = await open(page, id);
    const control = frame.locator(selector);
    const rest = await control.evaluate(el => getComputedStyle(el).transform);
    await control.hover(); await page.mouse.down();
    await expect(control).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 3)');
    await expect(control).toHaveCSS('box-shadow', 'rgb(29, 35, 64) 0px 1px 0px 0px');
    await page.mouse.move(0, 0); await page.mouse.up();
    await expect(control).toHaveCSS('transform', rest);
  }
});

for (const [name] of INTERACTION_CONTROLS) {
  test(`catalog interaction-${name} previews match native hover and press without reduced-motion animation (#1896)`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const state of ['rest', 'hover', 'press'] as const) {
      await openVerifiedFrame(page, `interaction-${name}`, state);
      const control = page.locator('[data-interaction-control]');
      await expect(control).toHaveCSS('transition-duration', '0s');
      const preview = await appearance(control);
      await control.evaluate(el => el.classList.remove('hover', 'pressed'));
      if (state !== 'rest') await control.hover();
      if (state === 'press') {
        // Press snapshots exclude hover, matching a held touch press; pointer is moved away before releasing.
        await page.mouse.down();
        const native = await appearance(control);
        // Background tint is independent of press movement; compare geometry and ink shadow here.
        expect(native.transform).toBe(preview.transform);
        expect(native.shadow).toBe(preview.shadow);
        await page.mouse.move(0, 0); await page.mouse.up();
      } else expect(await appearance(control)).toEqual(preview);
    }
  });
}

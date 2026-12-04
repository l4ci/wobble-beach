import { expect, test, type FrameLocator, type Page } from '@playwright/test';

async function open(page: Page, id: string) {
  await page.goto(`/tools/ui-library/index.html?case=${id}&verify=off&view=whole`);
  // Canonical source frames import the Vite graph; wait within the test budget rather than the 5s assertion default.
  await page.waitForFunction(() => document.getElementById('preview-state')?.textContent !== 'Loading', undefined, { timeout: 0 });
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  const frame = page.frameLocator('iframe[title="Production UI preview"]');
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

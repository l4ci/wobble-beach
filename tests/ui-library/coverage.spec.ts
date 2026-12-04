import { expect, test, type Page } from '@playwright/test';

const route = '/tools/ui-library/index.html';
const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');
/** Atoms default to a grid of state frames; interaction specs use the whole case in one frame (`view=whole`). */
async function openCase(page: Page, id: string, extra = '') {
  await page.goto(`${route}?case=${id}&view=whole${extra}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return preview(page);
}
const num = async (page: Page, name: string) => Number(await page.locator('#coverage-summary').getAttribute(`data-${name}`));

test('coverage summary keeps discovered, declared, rendered and verified apart and admits gaps', async ({ page }) => {
  await page.goto(`${route}?case=chips-basic`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect.poll(() => num(page, 'verified')).toBeGreaterThan(0);
  const [discovered, declared, rendered, verified, gaps] = await Promise.all(['discovered', 'declared', 'rendered', 'verified', 'gaps'].map(n => num(page, n)));
  expect(discovered).toBeGreaterThan(declared);
  expect(declared).toBeGreaterThanOrEqual(rendered);
  expect(rendered).toBeGreaterThanOrEqual(verified);
  expect(rendered).toBeGreaterThan(0);
  expect(gaps).toBeGreaterThan(0);
  await expect(page.locator('#coverage-summary')).toContainText('Strict coverage: failing');
  await expect(page.locator('#coverage-gaps li')).toHaveCount(gaps);
  // Every gap names its kind and links to the source candidate; none is a bare file badge.
  const first = page.locator('#coverage-gaps li').first();
  await expect(first).toHaveAttribute('data-kind', /^(unmapped-candidate|unrendered|unverified|missing-state)$/);
  await expect(first.locator('a')).toHaveAttribute('href', /\/(src|index\.html)/);
  // Static mapping is complete; the runtime gaps of a single visit are cases that did not render yet.
  await expect(page.locator('#coverage-gaps li[data-kind="unmapped-candidate"]')).toHaveCount(0);
  await expect(page.locator('#coverage-gaps li[data-kind="unrendered"]').first()).toContainText('#');
});

test('case expectations are read from the rendered frame and shown per state', async ({ page }) => {
  await openCase(page, 'chips-basic');
  for (const state of ['selected', 'native-disabled']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
  await expect(page.locator('#variants li[data-state="keyboard"]')).toBeVisible();
  // A state that is declared but has no executable expectation must say so rather than pass silently.
  await expect(page.locator('#expectations li[data-state="keyboard"]')).toHaveAttribute('data-status', /^(pass|no-expectation)$/);
});

test('runtime verification rejects a loading case that renders ready, wrong role and missing text', async ({ page }) => {
  await page.goto(`${route}?case=__none__`);
  const result = await page.evaluate(async path => {
    const { verifyExpectations } = await import(path) as typeof import('../../tools/ui-library/verify');
    const host = document.createElement('div');
    host.innerHTML = '<section class="ready"><button class="chip on">Go</button></section>';
    const loading = verifyExpectations(host, [{ state: 'loading', selector: '[aria-busy="true"]', absent: '.ready' }]);
    const role = verifyExpectations(host, [{ state: 'selected', selector: '.chip.on', role: 'tab' }]);
    const text = verifyExpectations(host, [{ state: 'selected', selector: '.chip.on', text: 'Stop' }]);
    const attr = verifyExpectations(host, [{ state: 'selected', selector: '.chip.on', attribute: ['aria-pressed', 'true'] }]);
    const missing = verifyExpectations(host, [{ state: 'gone', selector: '#quest-close.primary' }]);
    const good = verifyExpectations(host, [{ state: 'ready', selector: '.ready .chip.on', role: 'button', text: 'Go', absent: '[aria-busy="true"]' }]);
    return { loading, role, text, attr, missing, good };
  }, '/tools/ui-library/verify.ts');
  expect(result.loading).toHaveLength(1);
  expect(result.loading[0]).toContain('loading');
  expect(result.role).toHaveLength(1);
  expect(result.role[0]).toContain('role');
  expect(result.text).toHaveLength(1);
  expect(result.attr).toHaveLength(1);
  expect(result.missing, 'a selector that matches nothing fails the state').toHaveLength(1);
  expect(result.missing[0]).toContain('nothing matches');
  expect(result.good).toEqual([]);
});

const foundations = ['headings', 'text', 'links', 'buttons', 'tabs', 'icons', 'mode-icons', 'fields', 'selection', 'layout', 'motion'] as const;

test('every foundation family case is browsable, source-linked and lists its mapped variants', async ({ page }) => {
  await page.goto(`${route}?case=foundation-headings`);
  await expect(page.getByRole('heading', { name: 'Foundations', exact: true })).toBeVisible();
  for (const family of foundations) {
    await page.goto(`${route}?case=foundation-${family}`);
    await expect(page.locator('#preview-state'), family).toHaveText('Rendered');
    await expect(page.locator('#sources a').first(), family).toHaveAttribute('href', /src\/(styles|ui)\//);
    const states = await page.locator('#states').innerText();
    expect(await page.locator('#variants li').count(), family).toBeGreaterThanOrEqual(2);
    for (const state of await page.locator('#variants li').evaluateAll(list => list.map(li => (li as HTMLElement).dataset.state!))) {
      expect(states, `${family} lists ${state}`).toContain(state);
    }
    // Contextual one-offs owned by other cases are recorded as obligations, never rendered as a fake copy.
    await expect(page.locator('#obligations'), family).toBeAttached();
  }
});

test('foundations render current production styles: headings, text, links', async ({ page }) => {
  let frame = await openCase(page, 'foundation-headings');
  for (const selector of ['.head', '#library-specimen .ptitle', '.label']) await expect(frame.locator(selector).first()).toBeVisible();
  const heading = await frame.locator('.head').first().evaluate(node => getComputedStyle(node).textShadow);
  expect(heading).not.toBe('none');
  frame = await openCase(page, 'foundation-text');
  await expect(frame.locator('.rl').first()).toBeVisible();
  frame = await openCase(page, 'foundation-links');
  const link = frame.getByRole('link').first();
  await expect(link).toHaveAttribute('href', /.+/);
  await link.focus();
  await expect(link).toBeFocused();
  await expect(page.locator('#obligations')).toContainText('replay share cases');
  await expect(page.locator('body')).not.toContainText(/\bT[1-7]\b/);
});

test('foundation buttons: native disabled versus aria-disabled behave differently', async ({ page }) => {
  const frame = await openCase(page, 'foundation-buttons');
  await expect(frame.locator('button.primary').first()).toBeVisible();
  await expect(frame.locator('.chip').first()).toBeVisible();
  const native = frame.locator('button:disabled').first();
  const aria = frame.locator('button[aria-disabled="true"]').first();
  await expect(native).toBeDisabled();
  // Playwright's toBeDisabled() also treats aria-disabled as disabled, so read the native property instead.
  await expect(aria).toHaveJSProperty('disabled', false);
  await aria.focus();
  await expect(aria).toBeFocused();
  await native.evaluate((b: HTMLButtonElement) => b.click());
  await aria.evaluate((b: HTMLButtonElement) => b.click());
  await expect(page.locator('#events li')).toHaveCount(0);
  await expect(page.locator('#variants li[data-state="native-disabled"]')).toBeVisible();
  await expect(page.locator('#variants li[data-state="aria-disabled"]')).toBeVisible();
  await frame.locator('button.primary').first().click();
  await expect(page.locator('#events')).toContainText('foundation.primary');
});

test('foundation tabs and fields use production controls', async ({ page }) => {
  let frame = await openCase(page, 'foundation-tabs');
  const tabs = frame.locator('.tabs .chip');
  await expect(tabs).not.toHaveCount(0);
  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveClass(/\bon\b/);
  await expect(tabs.nth(0)).not.toHaveClass(/\bon\b/);
  frame = await openCase(page, 'foundation-fields');
  await expect(frame.locator('input[type="range"]').first()).toBeVisible();
  await expect(frame.locator('input:not([type]), input[type="text"]').first()).toBeVisible();
  await expect(frame.locator('input:disabled').first()).toBeDisabled();
});

test('foundation mode icons verify every state with drawn content', async ({ page }) => {
  await openCase(page, 'foundation-mode-icons');
  const results = page.locator('#expectations li');
  await expect(results).toHaveCount(9);
  await expect(page.locator('#expectations li[data-status="pass"]')).toHaveCount(9);
  await expect(page.locator('#expectations li[data-state="ranked"]')).toHaveAttribute('data-status', 'pass');
  await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
});

test('foundation motion case honours reduced motion and exposes both modes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const frame = await openCase(page, 'foundation-motion');
  await expect(page.locator('#variants li[data-state="reduced-motion"]')).toBeVisible();
  await expect(page.locator('#variants li[data-state="animated"]')).toBeVisible();
  await expect(frame.locator('html')).toHaveAttribute('data-motion', 'reduced');
});

test('feedback: toast queue and destructive confirmation use production helpers', async ({ page }) => {
  let frame = await openCase(page, 'feedback-toast', '&verify=off');
  await frame.getByRole('button', { name: 'Show toast' }).click();
  await expect(frame.locator('#toast.show')).toBeVisible();
  await frame.getByRole('button', { name: 'Show achievement toast' }).click();
  await expect(frame.locator('#toast')).toHaveClass(/\bachtoast\b/, { timeout: 6000 });
  frame = await openCase(page, 'feedback-confirm', '&verify=off');
  await frame.locator('#fb-delete').click();
  await expect(frame.locator('#fb-delete-go')).toBeDisabled();
  await expect(frame.locator('#fb-delete-cancel')).toBeVisible();
  await frame.locator('#fb-delete-cancel').click();
  await expect(frame.locator('#fb-delete')).toBeVisible();
  await expect(frame.locator('#fb-delete-go')).toBeHidden();
  await expect(page.locator('#events li')).toHaveCount(0);
  await frame.locator('#fb-delete').click();
  await expect(frame.locator('#fb-delete-go')).toBeEnabled({ timeout: 7000 });
  await frame.locator('#fb-delete-go').click();
  await expect(page.locator('#events')).toContainText('confirm.go');
});

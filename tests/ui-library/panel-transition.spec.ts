import { expect, test, type FrameLocator, type Page } from '@playwright/test';

// The one open and close transition for panels (#1116): 200 ms, cross-fade plus 14 px lift and 4% scale, fade only with reduced motion.
// Chromium project only: it reads Web Animations and computed styles from the library frame.
async function open(page: Page): Promise<FrameLocator> {
  await page.goto('/tools/ui-library/index.html?case=panel-transition&verify=off&viewport=1280x800');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}
const names = (frame: FrameLocator, sel: string) => frame.locator(sel).evaluate(el => ({
  names: el.getAnimations().map(a => (a as CSSAnimation).animationName),
  ms: el.getAnimations().map(a => a.effect?.getComputedTiming().duration),
}));

test('the panel opens with fade, lift and scale in 200 ms', async ({ page }) => {
  const frame = await open(page);
  // The animation is created when the frame mounts; replay it by closing and reopening to read it deterministically.
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  await frame.locator('#lib-panel-reopen').click();
  const opened = await names(frame, '#cardwrap');
  expect(opened.names.sort()).toEqual(['panel-fade', 'panel-lift']);
  expect(opened.ms).toEqual([200, 200]);
});

test('the close plays on a ghost that takes no input and goes away', async ({ page }) => {
  const frame = await open(page);
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  const ghost = frame.locator('.panel-ghost');
  await expect(ghost).toHaveCount(1);
  expect(await ghost.evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none');
  expect(await ghost.getAttribute('aria-hidden')).toBe('true');
  expect((await names(frame, '.panel-ghost')).names.sort()).toEqual(['panel-drop', 'panel-fade-out']);
  // Input is never blocked: the control behind the ghost answers at once.
  await frame.locator('#lib-panel-reopen').click();
  await expect(frame.locator('.cv:not([hidden])')).toHaveCount(1);
  await expect(ghost).toHaveCount(0, { timeout: 2000 });
});

test('with reduced motion the panel only fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const frame = await open(page);
  await frame.locator('.cv:not([hidden]) > .pclose').click();
  expect((await names(frame, '.panel-ghost')).names).toEqual(['panel-fade-out']);
  await frame.locator('#lib-panel-reopen').click();
  expect((await names(frame, '#cardwrap')).names).toEqual(['panel-fade']);
});

test('the transition case reports every declared state as pass with verification on', async ({ page }) => {
  await page.goto('/tools/ui-library/index.html?case=panel-transition&viewport=1280x800');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  for (const state of ['open', 'opening', 'closing', 'reduced-motion']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`), state).toHaveAttribute('data-status', 'pass');
  }
  await expect(page.locator('#diagnostics')).toHaveText('');
});

test('the closing state fails when the copy is missing', async ({ page }) => {
  // Without the router hook nothing closes on a copy, so the `closing` expectation has to fail rather than pass on an open panel.
  await page.route('**/src/ui/dom.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('export function withPanelClose(change) {', 'export function withPanelClose(change) { change(); return;') });
  });
  await page.goto('/tools/ui-library/index.html?case=panel-transition&viewport=1280x800');
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  await expect(page.locator('#expectations li[data-state="closing"]')).toHaveAttribute('data-status', 'fail');
  await expect(page.locator('#expectations li[data-state="open"]')).toHaveAttribute('data-status', 'pass');
});

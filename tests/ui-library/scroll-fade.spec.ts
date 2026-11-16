import { expect, test, type FrameLocator, type Page } from '@playwright/test';

// Scroll fade (#1113): the panel body fades where content continues (docs/design/2026-11-15-overlay-game-feel.html, 22px, 0.15s).
// Chromium project only, like panel.spec.ts: it reads computed styles and geometry from the library frame.
async function open(page: Page, id: string, viewport: string, verify = true): Promise<FrameLocator> {
  await page.goto(`/tools/ui-library/index.html?case=${id}${verify ? '' : '&verify=off'}&viewport=${viewport}`);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return page.frameLocator('iframe[title="Production UI preview"]');
}

const BODY = '.cardwrap > .cv:not([hidden])';
// The overlays are the fade: what shows is read from their computed opacity after the 0.15s change.
const fadeOf = (frame: FrameLocator) => frame.locator(BODY).evaluate(async cv => {
  await new Promise(r => setTimeout(r, 300));
  const edge = (e: string) => { const d = cv.parentElement!.querySelectorAll<HTMLElement>(`.scroll-fade-edge[data-edge="${e}"]`); return [...d].map(x => getComputedStyle(x).opacity).join(); };
  return { attr: cv.getAttribute('data-fade'), top: edge('t'), bottom: edge('b') };
});

test('the fade case at the top, in the middle and at the end verifies with verification on', async ({ page }) => {
  await open(page, 'panel-fade', '1280x800');
  await expect(page.locator('#expectations li[data-status="pass"]').first()).toBeVisible();
  await expect(page.locator('#expectations')).toContainText(/fade-top[\s\S]*fade-mid[\s\S]*fade-end/);
  await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
});

test('the fade follows the scroll position: bottom at the top, both in the middle, top at the end', async ({ page }) => {
  const frame = await open(page, 'panel-fade', '1280x800', false);
  expect(await fadeOf(frame)).toEqual({ attr: 'b', top: '0', bottom: '1' });
  await frame.locator(BODY).evaluate(cv => { cv.scrollTop = (cv.scrollHeight - cv.clientHeight) / 2; });
  expect(await fadeOf(frame)).toEqual({ attr: 't b', top: '1', bottom: '1' });
  await frame.locator(BODY).evaluate(cv => { cv.scrollTop = cv.scrollHeight; });
  expect(await fadeOf(frame)).toEqual({ attr: 't', top: '1', bottom: '0' });
});

test('a body that fits shows no fade', async ({ page }) => {
  const frame = await open(page, 'panel-short', '1280x800', false);
  expect(await fadeOf(frame)).toEqual({ attr: '', top: '0', bottom: '0' });
});

test('the sticky footer stays opaque under the bottom fade', async ({ page }) => {
  const frame = await open(page, 'profile-settings', '844x390', false);
  const facts = await frame.locator(BODY).evaluate(async cv => {
    await new Promise(r => setTimeout(r, 300));
    const footer = cv.querySelector<HTMLElement>(':scope > .actions')!;
    return { fade: cv.getAttribute('data-fade'), foot: getComputedStyle(cv).getPropertyValue('--fade-foot').trim(), height: footer.offsetHeight, gap: footer.getBoundingClientRect().top - cv.parentElement!.querySelector('.scroll-fade-edge[data-edge="b"]')!.getBoundingClientRect().bottom };
  });
  expect(facts.fade).toContain('b');
  expect(facts.foot).toBe(`${facts.height}px`);
  expect(facts.gap, 'the bottom overlay ends above the footer').toBeGreaterThanOrEqual(0);
});

test('a focused control scrolls clear of the fade', async ({ page }) => {
  const frame = await open(page, 'panel-fade', '1280x800', false);
  const gap = await frame.locator(BODY).evaluate(async cv => {
    const view = cv.getBoundingClientRect();
    // A control with content behind it, placed below the fold of the body.
    const spacer = document.createElement('div'); spacer.style.height = '600px';
    const probe = document.createElement('button'); probe.textContent = 'probe';
    const tail = document.createElement('div'); tail.style.height = '600px';
    cv.prepend(spacer, probe, tail);
    const target = probe;
    const max = () => cv.scrollHeight - cv.clientHeight;
    target.focus();
    await new Promise(r => setTimeout(r, 300));
    const box = target.getBoundingClientRect();
    return { below: view.bottom - box.bottom, above: box.top - view.top, atEnd: cv.scrollTop >= max() - 1 };
  });
  expect(gap.atEnd, 'the control is not at the very end, so the fade applies').toBe(false);
  expect(gap.below, 'clear of the bottom fade').toBeGreaterThanOrEqual(22);
  expect(gap.above).toBeGreaterThanOrEqual(0);
});

test('the wardrobe grid and its category list fade where they scroll', async ({ page }) => {
  const frame = await open(page, 'wardrobe-owned', '844x390', false);
  for (const sel of ['.inv-grid', '.inv-cats']) {
    const el = frame.locator(sel).first();
    const facts = await el.evaluate(async node => {
      await new Promise(r => setTimeout(r, 100));
      return { scrolls: node.scrollHeight > node.clientHeight + 1, attr: node.getAttribute('data-fade') };
    });
    expect(facts.attr, `${sel} is bound`).not.toBeNull();
    if (facts.scrolls) expect(facts.attr).toContain('b'); else expect(facts.attr).toBe('');
  }
});

test('the overlays take no pointer events and sit under the close X', async ({ page }) => {
  const frame = await open(page, 'panel-fade', '1280x800', false);
  const facts = await frame.locator(BODY).evaluate(cv => {
    const edge = cv.parentElement!.querySelector<HTMLElement>('.scroll-fade-edge')!;
    const x = cv.querySelector<HTMLElement>('.pclose')!;
    return { pe: getComputedStyle(edge).pointerEvents, z: Number(getComputedStyle(edge).zIndex), xz: Number(getComputedStyle(x).zIndex) };
  });
  expect(facts.pe).toBe('none');
  expect(facts.z).toBeLessThan(facts.xz);
});

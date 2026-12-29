import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations, setViewport } from './scenarios';
import { settleHome } from './menu-entry';
import { uiScale } from '../../src/config/ui-scale';

// #2726 (T5 of #2584): in a match the menu button, toasts and the help line grow by the menu's factor.
const SIZES = [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }, { width: 2560, height: 1440 }];

async function startMatch(page: Page) {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
  await settleHome(page);
  await page.click('#m-playbig'); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
  await expect(page.locator('#menubtn')).toHaveClass(/in-match/);
}

/** The factor each element is drawn at (a 100px probe inside it), the published factor, and the elements' window boxes. */
async function read(page: Page) {
  return page.evaluate(() => {
    const toast = document.getElementById('toast')!;
    if (!toast.querySelector('.toast-item')) {
      // A long notice, as wide as the stack allows: the copy must wrap or cut inside the window.
      toast.innerHTML = '<button class="toast-item" type="button"><span class="toast-copy"><span class="tt">Quest erledigt: Gewinne drei Matches hintereinander gegen den Bot</span><span class="ts">+50 Gold</span></span></button>';
    }
    toast.hidden = false; toast.classList.add('show');
    const factor = (host: Element) => {
      const p = document.createElement('span');
      p.style.cssText = 'position:absolute;display:block;width:100px;height:1px;visibility:hidden';
      host.append(p);
      const w = p.getBoundingClientRect().width; p.remove();
      return Math.round(w) / 100;
    };
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    const ids = ['menubtn', 'toast', 'help'] as const;
    return {
      published: Number(document.body.style.getPropertyValue('--ui-scale')),
      factor: Object.fromEntries(ids.map(id => [id, factor(document.getElementById(id)!)])),
      box: Object.fromEntries(ids.map(id => [id, box(document.getElementById(id)!)])),
      window: { width: innerWidth, height: innerHeight },
    };
  });
}

test('in a match the menu button, toasts and the help line use the menu factor and stay inside the window @desktop', async ({ page }) => {
  await page.setViewportSize(SIZES[0]);
  await startMatch(page);
  await expect(page.locator('#help')).toBeVisible();
  for (const size of SIZES) {
    await setViewport(page, size);
    const k = Math.round(uiScale(size.width, size.height) * 100) / 100;
    expect(k, `${size.width}x${size.height} grows the menu`).toBeGreaterThan(1);
    const got = await read(page);
    expect(Math.round(got.published * 100) / 100, 'published factor').toBe(k);
    for (const [id, f] of Object.entries(got.factor)) expect(Math.abs(f - k), `${id} factor at ${size.width}x${size.height}: ${f}`).toBeLessThanOrEqual(0.011);
    for (const [id, b] of Object.entries(got.box)) {
      const at = `${id} at ${size.width}x${size.height}: ${JSON.stringify(b)}`;
      expect(b.left, at).toBeGreaterThanOrEqual(0); expect(b.top, at).toBeGreaterThanOrEqual(0);
      expect(b.right, at).toBeLessThanOrEqual(size.width); expect(b.bottom, at).toBeLessThanOrEqual(size.height);
    }
  }
});

test('at factor 1 the menu button, toasts and the help line keep their size @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await startMatch(page);
  const got = await read(page);
  expect(got.published).toBe(1);
  expect(got.factor).toEqual({ menubtn: 1, toast: 1, help: 1 });
  expect(got.box.menubtn).toEqual({ left: 800 - 12 - 32, top: 12, right: 800 - 12, bottom: 12 + 32 });
});

test('settings opened from a match keep their X clear of the grown menu button @desktop', async ({ page }) => {
  await page.setViewportSize(SIZES[2]);
  await startMatch(page);
  await page.click('#menubtn'); await finishAnimations(page);
  await page.click('#p-settings'); await finishAnimations(page);
  await expect(page.locator('#menubtn')).toHaveClass(/is-close/);
  await expect.poll(() => page.locator('#m-settings-back').evaluate(el => {
    const x = el.getBoundingClientRect(), b = document.getElementById('menubtn')!.getBoundingClientRect();
    const hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
    return { overlap: x.left < b.right && x.right > b.left && x.top < b.bottom && x.bottom > b.top, topmost: !!hit && el.contains(hit) };
  })).toEqual({ overlap: false, topmost: true });
});

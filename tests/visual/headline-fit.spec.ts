import { expect, test } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

// #1096: headlines shrink on low screens through one shared rule; taller screens keep their size.
const screens = [
  { mode: '', root: '#m-sub', title: '.mode-heading .screentitle', content: '.cards', phone: 30 },
  { mode: 'online', root: '#m-online', title: '.screentitle', content: '.olwrap', phone: 30 },
  { mode: 'status', root: '#m-online-status', title: '.screentitle', content: '.olwrap', phone: 30 },
  { mode: 'bot', root: '#m-step2', title: '.vs', content: '.setup', phone: 20 },
  { mode: '2p', root: '#m-step2', title: '.vs', content: '.setup', phone: 34 },
  { mode: 'tournament', root: '#m-tour', title: '.vs', content: '.setup', phone: 34 },
];

for (const s of screens) {
  test(`headline fit: ${s.mode || 'play screen'} at 360px and 568px height @desktop`, async ({ page }) => {
    await page.addInitScript(p => { (window as unknown as { __preset: object }).__preset = p; }, PRESETS.player);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    for (const [width, height] of [[740, 360], [640, 360], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/dist/index.html?wbdebug=1');
      await waitForBuildBoot(page, test.info().timeout);
      await page.evaluate(() => window.__tick(1));
      await page.click('#m-playbig');
      if (s.mode) await page.click(`.modebtn[data-mode="${s.mode === 'status' ? 'online' : s.mode}"]`);
      if (s.mode === 'status') await page.click('#ol-quick');
      await finishAnimations(page);
      await page.evaluate(() => document.fonts.ready);
      const r = await page.locator(s.root).evaluate((root, sc) => {
        const t = root.querySelector(sc.title)!, c = root.querySelector<HTMLElement>(sc.content)!;
        const tb = t.getBoundingClientRect(), cb = c.getBoundingClientRect();
        return { font: parseFloat(getComputedStyle(t).fontSize), titleBottom: tb.bottom / innerHeight, contentBottom: cb.bottom,
          overflowX: document.documentElement.scrollWidth > innerWidth };
      }, s);
      const at = `${s.mode || 'modes'} ${width}x${height}`;
      console.log('HEADLINE', at, JSON.stringify({ font: r.font, headerShare: +r.titleBottom.toFixed(2) }));
      expect(r.overflowX, at).toBe(false);
      // Setup screens scroll on purpose (header-layout.spec.ts); the play screen's tile surface must end inside the viewport.
      if (!s.mode) expect(r.contentBottom, at).toBeLessThanOrEqual(height + 1);
      if (height === 360) {
        expect(r.font, at).toBeLessThanOrEqual(34);
        expect(r.titleBottom, `${at} header share`).toBeLessThan(0.5);
      } else {
        expect(r.font, `${at} tall screens keep their size`).toBe(s.phone);
      }
    }
  });
}

import { expect, test } from '@playwright/test';
import { basename, join } from 'node:path';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

for (const profiles of [1, 2]) for (const lang of ['de', 'en'] as const) {
  test(`result cards clear painted stats (${profiles} profiles, ${lang}) @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 664 });
    const scenario = SCENARIOS.find(s => s.name === (profiles === 2 ? 'game-over-mobile-2p' : 'game-over-mobile'))!;
    const preset = { ...PRESETS[scenario.preset] };
    preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang });
    await page.addInitScript(preset => { Object.assign(window, { __preset: preset }); }, preset);
    await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
    // Match the pixel suite's pinned fonts so wrapping is repeatable across both engines.
    await page.route(/^https:\/\/fonts\.googleapis\.com\/css2/, route => route.fulfill({ path: join(import.meta.dirname, 'fonts/fonts.css'), contentType: 'text/css', headers: { 'access-control-allow-origin': '*' } }));
    await page.route('**/__fonts__/*', route => route.fulfill({ path: join(import.meta.dirname, 'fonts', basename(new URL(route.request().url()).pathname)), contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' } }));
    await page.route(/^https:\/\/fonts\.gstatic\.com\//, route => route.abort());
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, info.timeout);
    await page.evaluate(() => { window.__wbDebug!.pinDaytime('noon'); window.__wbDebug!.pinSeason(null); window.__tick(5); });
    await scenario.run(page);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(['500 16px Fredoka', '600 16px Fredoka', '700 16px Fredoka', '64px "Luckiest Guy"'].map(f => document.fonts.load(f)));
    });
    await finishAnimations(page);
    const painted = await page.evaluate(() => {
      const lines: { text: string; left: number; right: number; top: number; bottom: number }[] = [];
      const original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
        if (/^(Längster Ballwechsel:|Longest rally:|Schmetterbälle |Smashes )/.test(text)) {
          const m = this.measureText(text), tr = this.getTransform(), pad = this.lineWidth / 2;
          const canvas = this.canvas as HTMLCanvasElement, rect = canvas.getBoundingClientRect();
          const corners = [
            [x - m.actualBoundingBoxLeft - pad, y - m.actualBoundingBoxAscent - pad],
            [x + m.actualBoundingBoxRight + pad, y + m.actualBoundingBoxDescent + pad],
          ].map(([px, py]) => new DOMPoint(px, py).matrixTransform(tr));
          lines.push({ text, left: rect.left + corners[0].x * rect.width / canvas.width, right: rect.left + corners[1].x * rect.width / canvas.width,
            top: rect.top + corners[0].y * rect.height / canvas.height, bottom: rect.top + corners[1].y * rect.height / canvas.height });
        }
        if (maxWidth === undefined) original.call(this, text, x, y); else original.call(this, text, x, y, maxWidth);
      };
      try { window.__tick(1); } finally { CanvasRenderingContext2D.prototype.fillText = original; }
      const cards = [...document.querySelectorAll('#gameover .award')].map(el => el.getBoundingClientRect());
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('#gameover .plist button')].map(el => {
        const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { top: r.top, bottom: r.bottom, reachable: at === el || el.contains(at) };
      });
      return { lines, cardTop: Math.min(...cards.map(r => r.top)), cardBottom: Math.max(...cards.map(r => r.bottom)), buttons };
    });
    expect(painted.lines).toHaveLength(2);
    const statsBottom = Math.max(...painted.lines.map(l => l.bottom));
    console.log(`MEASURE ${info.project.name} ${profiles}p ${lang}: statsBottom=${statsBottom}, cardTop=${painted.cardTop}, stats/card gap=${painted.cardTop - statsBottom}`);
    expect(painted.cardTop - statsBottom, 'both painted stats lines clear the card border and shadow').toBeGreaterThanOrEqual(4);
    for (const line of painted.lines) {
      expect(line.left).toBeGreaterThanOrEqual(0); expect(line.right).toBeLessThanOrEqual(390);
      expect(line.top).toBeGreaterThanOrEqual(0);
    }
    await expect(page.locator('#gameover .award')).toHaveCount(profiles);
    await expect(page.locator('#gameover .goldparts').first()).toHaveText(lang === 'de' ? '15 Punkte · 5 Satz · 10 Sieg' : '15 points · 5 set · 10 win');
    if (profiles === 2) await expect(page.locator('#gameover .goldparts').nth(1)).toHaveText(lang === 'de' ? '1 Punkte' : '1 points');
    for (const button of painted.buttons) {
      expect(button.top - painted.cardBottom).toBeGreaterThanOrEqual(8);
      expect(button.bottom).toBeLessThanOrEqual(664); expect(button.reachable).toBe(true);
    }
    const clipped = await page.locator('#gameover .goldparts').evaluateAll(nodes => nodes.some(el => el.scrollWidth > el.clientWidth));
    expect(clipped, 'complete translated breakdowns fit their cards').toBe(false);
    await page.screenshot({ path: info.outputPath('result-layout.png') });
    await page.locator('#go-exit').tap();
    await page.evaluate(() => window.__tick(2));
    await expect(page.locator('#gameover')).toBeHidden();
    await expect(page.locator('#m-playbig')).toBeVisible();
  });
}

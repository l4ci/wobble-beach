import { clickTile } from '../support/play-panel';
import { seedPage } from './boot-page';
import { expect, test } from '../support/test';
import { expectMatchesRef } from './compare';
import { PRESETS } from './presets';
import { collectErrors } from '../support/page-errors';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';
import { editProfiles } from './seed-save';

// Observe actual painted text and its transformed ink bounds on the game's canvas.
interface Paint { text: string; x: number; y: number; right: number; bottom: number; size: number }
declare global { interface Window { __setPaint: Paint[] } }
for (const locale of ['de-DE', 'en-US']) for (const [width, height] of [[1280, 800], [320, 568], [844, 390]]) {
  test(`set break readable ${locale} ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height }); await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = collectErrors(page);
    const name = locale === 'de-DE' ? 'WWWWWWWWWWWWWWWWWW' : 'Alexandra Strand V';
    const preset = { ...PRESETS.twoPlayers };
    preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang: locale.startsWith('de') ? 'de' : 'en', setsMode: 3, turbo: true, playerNames: [name, name] });
    // Profiles overwrite side 0's display name, so use the same long name there too.
    const named = editProfiles(preset, p => ({ ...p, name }));
    await seedPage(page, { preset: { ...named, 'bv.lang': locale.startsWith('de') ? 'de' : 'en' }, clock: 'deterministic' }, () => {
      window.__setPaint = [];
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...rest) {
        const m = this.measureText(text), tr = this.getTransform();
        const left = this.textAlign === 'center' ? x - m.width / 2 : x;
        const a = tr.transformPoint({ x: left, y }), b = tr.transformPoint({ x: left + m.width, y: y + (parseFloat(this.font) || 16) });
        window.__setPaint.push({ text, x: a.x, y: a.y, right: b.x, bottom: b.y, size: parseFloat(this.font) * tr.a });
        if (window.__setPaint.length > 2000) window.__setPaint.splice(0, 1000);
        fill.call(this, text, x, y, ...rest);
      };
    });
    await page.goto(`/dist/index.html?wbdebug=1&lang=${locale.startsWith('de') ? 'de' : 'en'}`);
    await waitForBuildBoot(page, info.timeout);
    await page.evaluate(() => window.__wbDebug!.pinSeason(null));
    await page.evaluate(async () => { await document.fonts.ready; await document.fonts.load('64px "Luckiest Guy"'); window.__tick(5); });
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await openPlay(page); await clickTile(page, '.modebtn[data-mode="2p"]'); await page.click('#m-play');
    const court = () => page.evaluate(() => {
      const { arena, daytime } = window.__wbDebug!.session();
      return { arena, daytime };
    });
    const first = await court();
    expect(first.arena).toBeDefined();
    await page.evaluate(() => { window.__wbDebug!.setScore([9, 0]); });
    const phase = await page.evaluate(() => {
      for (let n = 0; n < 1500 && window.__wbDebug!.setBreak().phase !== 'setend'; n++) window.__tick(1);
      return window.__wbDebug!.setBreak().phase;
    });
    expect(phase).toBe('setend');
    await page.evaluate(() => window.__tick(30));
    const start = await page.evaluate(() => window.__wbDebug!.setBreak());
    expect(start.text).toBe(`${name.toUpperCase()}\n${locale.startsWith('de') ? 'GEWINNT SATZ 1' : 'WON SET 1'}`);
    expect(start.age).toBe(30);
    expect(await court()).toEqual(first);
    const paints = await page.evaluate(() => { window.__setPaint = []; window.__tick(1); return window.__setPaint; });
    const result = paints.find(p => /^(GEWINNT SATZ|WON SET) 1$/.test(p.text));
    expect(result).toBeDefined();
    expect(result!.size).toBeGreaterThanOrEqual(18);
    for (const p of paints.filter(p => /^(GEWINNT SATZ|WON SET) 1$/.test(p.text) || name.toUpperCase().includes(p.text) && p.text.length > 5)) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.right).toBeLessThanOrEqual(width);
      expect(p.y).toBeGreaterThan(0); expect(p.bottom).toBeLessThan(height);
    }
    const capture = await page.screenshot({ path: test.info().outputPath(`set-break-${info.project.name}.png`) });
    await expectMatchesRef(info, `set-break-${locale}-${width}x${height}`, capture);
    const remaining = await page.evaluate(() => window.__wbDebug!.setBreak().timer);
    await page.keyboard.press('Escape'); await page.evaluate(() => window.__tick(300));
    expect((await page.evaluate(() => window.__wbDebug!.setBreak())).timer).toBe(remaining);
    await page.click('#p-resume');
    // 3, 2, 1 (#2966) stands in for the announcement and takes none of its time.
    await page.evaluate(() => window.__tick(119));   // at Turbo a frame holds more than one tick: frame 120 already plays
    expect((await page.evaluate(() => window.__wbDebug!.setBreak())).timer).toBe(remaining);
    await page.evaluate(() => window.__tick(225)); // 3.75 active seconds: still readable at Turbo.
    expect((await page.evaluate(() => window.__wbDebug!.setBreak())).text).toBe(start.text);
    await page.evaluate(() => window.__tick(40));
    expect((await page.evaluate(() => window.__wbDebug!.setBreak())).text).toBeNull();
    const second = await court();
    expect(second.arena).toBe(first.arena);
    expect(second.daytime).not.toBe(first.daytime);
    expect(errors).toEqual([]);
  });
}

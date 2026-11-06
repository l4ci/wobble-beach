import { expect, test } from '@playwright/test';
import { basename, join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PRESETS } from './presets';
import { diffPng } from './compare';
import { collectErrors } from './errors';
import { waitForBuildBoot } from './wait-for-state';

interface Bounds { x: number; y: number; right: number; bottom: number }
interface Ink extends Bounds { text: string; score: boolean; name: boolean }
declare global { interface Window { __progress: { diamonds: Bounds[]; ink: Ink[] } } }

const viewports = [
  [1280, 800, 'desktop'], [320, 568, 'desktop'], [844, 390, 'desktop'], [568, 320, 'desktop'],
  [320, 568, 'mobile'], [568, 320, 'mobile'],
] as const;
for (const locale of ['de', 'en']) for (const [width, height, target] of viewports) {
  test(`set progress ${locale} ${width}x${height} @${target}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = collectErrors(page);
    await page.route(/^https:\/\/fonts\.googleapis\.com\/css2/, r => r.fulfill({ path: join(import.meta.dirname, 'fonts/fonts.css'), contentType: 'text/css', headers: { 'access-control-allow-origin': '*' } }));
    await page.route('**/__fonts__/*', r => r.fulfill({ path: join(import.meta.dirname, 'fonts', basename(new URL(r.request().url()).pathname)), contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' } }));
    const preset = { ...PRESETS.twoLongNames };
    preset['bv.settings'] = JSON.stringify({ ...JSON.parse(preset['bv.settings']), lang: locale, setsMode: 3 });
    await page.addInitScript(({ preset }) => {
      Object.assign(window, { __preset: preset });
      window.__progress = { diamonds: [], ink: [] };
      const proto = CanvasRenderingContext2D.prototype;
      const fillText = proto.fillText, begin = proto.beginPath, move = proto.moveTo, line = proto.lineTo, stroke = proto.stroke;
      const paths = new WeakMap<CanvasRenderingContext2D, { x: number; y: number }[]>();
      proto.beginPath = function() { paths.set(this, []); begin.call(this); };
      proto.moveTo = function(x, y) { paths.get(this)?.push({ x, y }); move.call(this, x, y); };
      proto.lineTo = function(x, y) { paths.get(this)?.push({ x, y }); line.call(this, x, y); };
      proto.stroke = function(...args: [Path2D?]) {
        const p = paths.get(this);
        if (p?.length === 4 && p[0].x === p[2].x && p[1].y === p[3].y && p[0].y < 0) {
          const tr = this.getTransform(), points = p.map(v => tr.transformPoint(v)), edge = this.lineWidth * Math.abs(tr.a) / 2;
          window.__progress.diamonds.push({ x: Math.min(...points.map(p => p.x)) - edge, right: Math.max(...points.map(p => p.x)) + edge, y: Math.min(...points.map(p => p.y)) - edge, bottom: Math.max(...points.map(p => p.y)) + edge });
        }
        Reflect.apply(stroke, this, args);
      };
      proto.fillText = function(text, x, y, ...rest) {
        const m = this.measureText(text), tr = this.getTransform();
        const a = tr.transformPoint({ x: x - m.actualBoundingBoxLeft, y: y - m.actualBoundingBoxAscent });
        const b = tr.transformPoint({ x: x + m.actualBoundingBoxRight, y: y + m.actualBoundingBoxDescent });
        const edge = this.lineWidth * Math.abs(tr.a) / 2;
        window.__progress.ink.push({ text, score: /^(50|44)px /.test(this.font), name: this.textBaseline === 'top' && y >= 47 && y <= 80, x: a.x - edge, y: a.y - edge, right: b.x + edge, bottom: b.y + edge });
        fillText.call(this, text, x, y, ...rest);
      };
    }, { preset });
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.goto(`/dist/index.html?wbdebug=1&lang=${locale}`);
    await waitForBuildBoot(page, info.timeout);
    await page.evaluate(() => window.__wbDebug!.pinSeason(null));
    await page.evaluate(async () => { await document.fonts.ready; await document.fonts.load('50px "Luckiest Guy"'); window.__tick(5); });
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await page.evaluate(() => {
      const media = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(any-hover:hover)' ? { ...media(query), matches: true } as MediaQueryList : media(query);
    });
    await page.click('#m-playbig'); await page.click('.modebtn[data-mode="2p"]'); await page.click('#m-play');
    for (const [label, maxSets, history] of [
      ['empty', 3, []], ['alternating', 5, [[15, 8], [7, 15]]],
      ['straight-final', 3, [[15, 8], [15, 7]]],
      ['fifth-final', 5, [[15, 8], [7, 15], [15, 3], [4, 15], [17, 15]]],
      ['equal-colors', 3, [[8, 15], [15, 7]]], ['single', 1, []],
    ] as const) {
      const paints = await page.evaluate(({ maxSets, history, equal }) => {
        window.__progress = { diamonds: [], ink: [] };
        window.__wbDebug!.pinDaytime(history.length === 0 && maxSets > 1 ? 'deepnight' : 'noon');
        window.__wbDebug!.setSetHistory(maxSets, history.map(p => [p[0], p[1]]), equal);
        return window.__progress;
      }, { maxSets, history, equal: label === 'equal-colors' });
      expect(paints.diamonds).toHaveLength(maxSets > 1 ? maxSets : 0);
      for (const d of paints.diamonds) {
        expect(d.right - d.x).toBeGreaterThanOrEqual(12 - 0.01);
        expect(d.x).toBeGreaterThan(0); expect(d.right).toBeLessThan(width); expect(d.y).toBeGreaterThan(0);
      }
      const scoreTop = Math.min(...paints.ink.filter(p => p.score).map(p => p.y));
      for (const d of paints.diamonds) expect(scoreTop - d.bottom).toBeGreaterThanOrEqual(6);
      const scoreBottom = Math.max(...paints.ink.filter(p => p.score).map(p => p.bottom));
      for (const name of paints.ink.filter(p => p.name)) {
        expect(name.x).toBeGreaterThanOrEqual(0); expect(name.right).toBeLessThanOrEqual(width);
        expect(name.y).toBeGreaterThan(scoreBottom); expect(name.bottom).toBeLessThan(height);
      }
      for (const id of ['menubtn', 'settings-button']) {
        const control = await page.locator(`#${id}`).boundingBox();
        if (!control) continue;
        expect(control.width).toBeGreaterThanOrEqual(44);
        expect(control.height).toBeGreaterThanOrEqual(44);
        for (const d of paints.diamonds) {
          expect(d.right < control.x || d.x > control.x + control.width || d.bottom < control.y || d.y > control.y + control.height,
            `${label}: diamond ${JSON.stringify(d)} overlaps ${id} ${JSON.stringify(control)}`).toBe(true);
        }
      }
      const glyphs = paints.ink.filter(p => p.text === '1' || p.text === '2');
      // #339: 1/2 digits (diamonds and name badges) only when both players share a color.
      if (label !== 'equal-colors') expect(glyphs).toEqual([]);
      for (let i = 0; i < (label === 'equal-colors' ? history.length : 0); i++) {
        const d = paints.diamonds[i], winner = history[i][0] > history[i][1] ? '1' : '2';
        expect(glyphs.some(p => p.text === winner && p.x > d.x && p.right < d.right && p.y > d.y && p.bottom < d.bottom)).toBe(true);
        // Painted white glyph and dark keyline remain distinguishable over either/equal player colors.
        const pixels = await page.evaluate(d => {
          const ctx = (document.querySelector('#c') as HTMLCanvasElement).getContext('2d')!;
          const data = ctx.getImageData(Math.ceil(d.x), Math.ceil(d.y), Math.floor(d.right - d.x - 1), Math.floor(d.bottom - d.y - 1)).data;
          let white = 0, dark = 0;
          for (let i = 0; i < data.length; i += 4) { if (Math.min(data[i], data[i + 1], data[i + 2]) > 220) white++; if (Math.max(data[i], data[i + 1], data[i + 2]) < 80) dark++; }
          return { white, dark };
        }, d);
        expect(pixels.white).toBeGreaterThan(0); expect(pixels.dark).toBeGreaterThan(0);
      }
      await expect(page.locator('#c')).toHaveAttribute('aria-describedby', /match-status/);
      const hud = await page.screenshot({ clip: { x: Math.max(0, width / 2 - 190), y: 0, width: Math.min(width, 380), height: 205 } });
      const ref = join(import.meta.dirname, '__refs__', `set-progress-${locale}-${width}x${height}-${label}-${info.project.name}.png`);
      if (process.env.UPDATE_REFS) { await mkdir(join(import.meta.dirname, '__refs__'), { recursive: true }); await writeFile(ref, hud); }
      else expect((await diffPng(await readFile(ref), hud)).ratio).toBeLessThanOrEqual(0.001);
      console.log(`${label} ${width}x${height}: slots=${paints.diamonds.length}, minDiameter=${Math.min(...paints.diamonds.map(d => d.right - d.x))}, minGap=${Math.min(...paints.diamonds.map(d => scoreTop - d.bottom))}`);
    }
    expect(errors).toEqual([]);
  });
}

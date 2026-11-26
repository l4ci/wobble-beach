import { expect, test } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { diffPng, THRESHOLD, MAX_CLUSTER } from './compare';
import { PRESETS } from './presets';
import { openPlay } from './menu-entry';
import { waitForBuildBoot } from './wait-for-state';

for (const [width, height, target] of [[1280, 800, 'desktop'], [320, 568, 'mobile'], [844, 390, 'mobile']] as const) {
  test(`off-screen ball preview ${width}x${height} @${target}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(preset => { Reflect.set(window, '__preset', preset); }, PRESETS.twoPlayers);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.addInitScript(() => {
      const gradient = CanvasRenderingContext2D.prototype.createRadialGradient;
      Reflect.set(window, '__ballPreviews', []);
      CanvasRenderingContext2D.prototype.createRadialGradient = function(x0, y0, r0, x1, y1, r1) {
        if (this.canvas.id === 'c' && r1 === 14) {
          const tr = this.getTransform(), p = tr.transformPoint({ x: x1, y: y1 });
          Reflect.get(window, '__ballPreviews').push({ x: p.x, y: p.y, r: 1.1 * r1 * tr.a });
        }
        return gradient.call(this, x0, y0, r0, x1, y1, r1);
      };
    });
    await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
    await page.evaluate(async () => { await document.fonts.ready; window.__wbDebug!.pinSeason(null); });
    await openPlay(page); await page.click('.modebtn[data-mode="2p"]'); await page.click('#m-play');
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    for (const position of ['left', 'center', 'right'] as const) {
      const previews = await page.evaluate(position => {
        const api = window.__wbDebug!, S = api.core!.host.S, v = api.sceneView();
        S.match.phase = 'play'; S.match.ball.y = v.y0 - S.ballR - 100;
        S.match.ball.x = position === 'left' ? v.x0 : position === 'right' ? v.x1 : 400;
        S.ballBySide = ['ball:present', 'ball:present']; S.hud.zoomFx = null;
        Reflect.set(window, '__ballPreviews', []); api.paintScene();
        return Reflect.get(window, '__ballPreviews') as { x: number; y: number; r: number }[];
      }, position);
      expect(previews).toHaveLength(1);
      const p = previews[0];
      expect(p.x - p.r).toBeGreaterThanOrEqual(0); expect(p.x + p.r).toBeLessThanOrEqual(width);
      expect(p.y - p.r).toBeGreaterThanOrEqual(0);
      for (const id of ['menubtn', 'settings-button']) {
        const control = await page.locator(`#${id}`).boundingBox();
        if (control) expect(p.x + p.r < control.x || p.x - p.r > control.x + control.width || p.y - p.r > control.y + control.height).toBe(true);
      }
    }
    for (const state of ['above', 'in-view'] as const) {
      const view = await page.evaluate(state => {
        const api = window.__wbDebug!, S = api.core!.host.S, view = api.sceneView();
        S.match.phase = 'play'; S.match.frame = 240;
        S.match.ball.x = 200; S.match.ball.y = state === 'above' ? view.y0 - S.ballR - 100 : view.y0 + 110;
        S.match.ball.ang = 1.2; S.ballBySide = ['ball:present', 'ball:present'];
        S.hud.zoomFx = null; S.hud.scoreFx = null; S.hud.msgTimer = 0;
        Reflect.set(window, '__ballPreviews', []); api.paintScene(); return view;
      }, state);
      expect(await page.evaluate(() => Reflect.get(window, '__ballPreviews').length)).toBe(state === 'above' ? 1 : 0);
      if (state === 'above') await page.screenshot({ path: info.outputPath('hud-ball-above.png') });
      // A crop makes this small indicator large enough for meaningful pixel comparison.
      const center = view.ox + 200 * view.s;
      const clip = { x: Math.max(0, center - 45), y: 0, width: 100, height: Math.min(height, Math.ceil(150 * view.s)) };
      const shot = await page.screenshot({ clip });
      const ref = join(import.meta.dirname, '__refs__', `hud-ball-${state}-${width}x${height}-${info.project.name}.png`);
      if (process.env.UPDATE_REFS) {
        await mkdir(join(import.meta.dirname, '__refs__'), { recursive: true }); await writeFile(ref, shot);
      } else {
        const { ratio, cluster } = await diffPng(await readFile(ref), shot);
        console.log(`hud-ball-${state} ${width}x${height} ${info.project.name}: ratio ${ratio} cluster ${cluster.size}`);
        expect(ratio).toBeLessThanOrEqual(THRESHOLD); expect(cluster.size).toBeLessThanOrEqual(MAX_CLUSTER);
      }
    }
  });
}

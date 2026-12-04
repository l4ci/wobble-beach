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
    await page.addInitScript(preset => { Reflect.set(window, '__preset', preset); }, PRESETS.player);
    await page.addInitScript({ path: 'tests/visual/determinism.js' });
    await page.addInitScript(() => {
      const gradient = CanvasRenderingContext2D.prototype.createRadialGradient;
      Reflect.set(window, '__ballPreviews', []);
      Reflect.set(window, '__ballContainers', []);
      Reflect.set(window, '__heightLabels', []); Reflect.set(window, '__hudPaintOrder', []);
      const proto = CanvasRenderingContext2D.prototype;
      const text = proto.fillText;
      const cssDpr = (ctx: CanvasRenderingContext2D) => ctx.canvas.width / Math.max(1, ctx.canvas.getBoundingClientRect().width);
      const begin = proto.beginPath, move = proto.moveTo, line = proto.lineTo, arc = proto.arc, fill = proto.fill;
      const paths = new WeakMap<CanvasRenderingContext2D, { points: DOMPoint[]; arcs: number }>();
      const point = (ctx: CanvasRenderingContext2D, x: number, y: number) => {
        const p = ctx.getTransform().transformPoint({ x, y }), dpr = cssDpr(ctx);
        p.x /= dpr; p.y /= dpr; paths.get(ctx)?.points.push(p);
      };
      proto.beginPath = function() { paths.set(this, { points: [], arcs: 0 }); begin.call(this); };
      proto.moveTo = function(x, y) { point(this, x, y); move.call(this, x, y); };
      proto.lineTo = function(x, y) { point(this, x, y); line.call(this, x, y); };
      proto.arc = function(x, y, radius, start, end, counterclockwise) {
        const path = paths.get(this); if (path) path.arcs++;
        point(this, x - radius, y - radius); point(this, x + radius, y + radius);
        arc.call(this, x, y, radius, start, end, counterclockwise);
      };
      proto.fill = function(pathOrRule?: Path2D | CanvasFillRule, fillRule?: CanvasFillRule) {
        const path = paths.get(this);
        // A fill(Path2D) paints that separate path, not the context's retained polygon.
        if (typeof pathOrRule !== 'object' && this.canvas.id === 'c' && path?.arcs === 1 && path.points.length === 4 && this.lineWidth === 3 && this.fillStyle === '#ffffff') {
          const padding = 1.5 * this.getTransform().a / cssDpr(this);
          const center = (path.points[2].x + path.points[3].x) / 2, radius = (path.points[3].x - path.points[2].x) / 2;
          Reflect.get(window, '__hudPaintOrder').push('indicator');
          Reflect.get(window, '__ballContainers').push({
            x: Math.min(...path.points.map(p => p.x)) - padding, right: Math.max(...path.points.map(p => p.x)) + padding,
            y: path.points[0].y, caretRatio: (path.points[1].x - center) / radius, bottom: Math.max(...path.points.map(p => p.y)) + padding,
          });
        }
        Reflect.apply(fill, this, pathOrRule === undefined ? [] : typeof pathOrRule === 'string' ? [pathOrRule] : [pathOrRule, fillRule]);
      };
      proto.fillText = function(value, x, y, maxWidth) {
        if (this.canvas.id === 'c') {
          const height = String(value).endsWith(' m');
          Reflect.get(window, '__hudPaintOrder').push(height ? 'height' : 'hud-text');
          if (height) {
            const tr = this.getTransform(), dpr = cssDpr(this), p = tr.transformPoint({ x, y });
            const size = Number(this.font.match(/([\d.]+)px/)![1]) * tr.a / dpr;
            Reflect.get(window, '__heightLabels').push({ size, bottom: p.y / dpr + size * 1.4 });
          }
        }
        if (maxWidth === undefined) text.call(this, value, x, y); else text.call(this, value, x, y, maxWidth);
      };
      proto.createRadialGradient = function(x0, y0, r0, x1, y1, r1) {
        if (this.canvas.id === 'c') {
          const tr = this.getTransform(), dpr = cssDpr(this), p = tr.transformPoint({ x: x1, y: y1 });
          p.x /= dpr; p.y /= dpr;
          const boxes = Reflect.get(window, '__ballContainers') as { x: number; y: number; right: number; bottom: number }[];
          if (boxes.some(b => p.x >= b.x && p.x <= b.right && p.y >= b.y && p.y <= b.bottom)) {
            Reflect.get(window, '__ballPreviews').push({ x: p.x, y: p.y, r: r1 * tr.a / dpr });
          }
        }
        return gradient.call(this, x0, y0, r0, x1, y1, r1);
      };
    });
    await page.goto('/dist/index.html?wbdebug=1'); await waitForBuildBoot(page, info.timeout);
    await page.evaluate(async () => { await document.fonts.ready; window.__wbDebug!.pinSeason(null); });
    await openPlay(page); await page.click('.modebtn[data-mode="bot"]'); await page.click('#m-play');
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    for (const safeTop of [0, 30]) for (const position of ['left', 'center', 'right'] as const) {
      const result = await page.evaluate(({ position, safeTop }) => {
        document.documentElement.style.setProperty('--safe-area-top', safeTop + 'px');
        dispatchEvent(new Event('resize')); // the HUD caches the safe area until a viewport event, as rotation brings (#1873)
        const api = window.__wbDebug!, S = api.core!.host.S, v = api.sceneView();
        S.match.phase = 'play'; S.match.ball.y = v.y0 - S.ballR - 100;
        S.match.ball.x = position === 'left' ? v.x0 : position === 'right' ? v.x1 : 400;
        S.ballBySide = ['ball:present', 'ball:present']; S.hud.zoomFx = null;
        S.hud.msgTimer = 1; S.hud.message = 'overlay-probe';
        for (const key of ['__ballPreviews', '__ballContainers', '__heightLabels', '__hudPaintOrder']) Reflect.set(window, key, []);
        api.paintScene();
        return {
          previews: Reflect.get(window, '__ballPreviews') as { x: number; y: number; r: number }[],
          containers: Reflect.get(window, '__ballContainers') as { x: number; y: number; right: number; bottom: number; caretRatio: number }[],
          labels: Reflect.get(window, '__heightLabels') as { size: number; bottom: number }[],
          order: Reflect.get(window, '__hudPaintOrder') as string[], scale: v.s,
        };
      }, { position, safeTop });
      expect(result.previews).toHaveLength(1); expect(result.containers).toHaveLength(1);
      const box = result.containers[0], p = result.previews[0];
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(width);
      expect(box.y).toBeCloseTo(safeTop, 3);
      expect(box.caretRatio).toBeCloseTo(.35, 6);
      expect(box.right - box.x - 3 * result.scale).toBeGreaterThanOrEqual(44 - .0001);
      expect(p.r * 2).toBeGreaterThanOrEqual(28 - .0001);
      expect(result.labels.at(-1)!.size).toBeGreaterThanOrEqual(11 - .0001);
      expect(result.order.indexOf('indicator')).toBeGreaterThan(result.order.lastIndexOf('hud-text'));
      // DOM controls retain their own draw order above the canvas, even when the indicator meets them.
      for (const id of ['menubtn', 'settings-button']) {
        const control = await page.locator(`#${id}`).boundingBox();
        if (control) expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.id,
          { x: control.x + control.width / 2, y: control.y + control.height / 2 })).toBe(id);
      }
    }
    await page.evaluate(() => { document.documentElement.style.removeProperty('--safe-area-top'); dispatchEvent(new Event('resize')); });
    let cropHeight = 0;
    for (const state of ['above', 'in-view'] as const) {
      const view = await page.evaluate(state => {
        const api = window.__wbDebug!, S = api.core!.host.S, view = api.sceneView();
        S.match.phase = 'play'; S.match.frame = 240;
        S.match.ball.x = 200; S.match.ball.y = state === 'above' ? view.y0 - S.ballR - 100 : view.y0 + 110;
        S.match.ball.ang = 1.2; S.ballBySide = ['ball:present', 'ball:present'];
        S.hud.zoomFx = null; S.hud.scoreFx = null; S.hud.msgTimer = 0;
        for (const key of ['__ballPreviews', '__ballContainers', '__heightLabels', '__hudPaintOrder']) Reflect.set(window, key, []); api.paintScene();
        const containers = Reflect.get(window, '__ballContainers') as { bottom: number }[];
        const labels = Reflect.get(window, '__heightLabels') as { bottom: number }[];
        return { ...view, indicatorBottom: Math.max(containers.at(-1)?.bottom ?? 0, labels.at(-1)?.bottom ?? 0) };
      }, state);
      expect(await page.evaluate(() => Reflect.get(window, '__ballPreviews').length)).toBe(state === 'above' ? 1 : 0);
      if (state === 'above') await page.screenshot({ path: info.outputPath('hud-ball-above.png') });
      // A crop makes this small indicator large enough for meaningful pixel comparison.
      const center = view.ox + 200 * view.s;
      // Include the CSS-sized phone indicator and its height label in the crop.
      cropHeight = Math.max(cropHeight, Math.ceil(150 * view.s), Math.ceil(view.indicatorBottom + 4));
      const clip = { x: Math.max(0, center - 45), y: 0, width: 100, height: Math.min(height, cropHeight) };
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

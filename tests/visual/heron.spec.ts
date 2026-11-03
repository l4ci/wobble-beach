import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { diffPng } from './compare';

let renderer: string;
test.beforeAll(async () => {
  // Bundle the real renderer in memory: no test hook or alternate artwork in the app.
  const result = await build({ configFile: false, logLevel: 'silent', build: {
    write: false, minify: false,
    lib: { entry: resolve('src/render/gimmicks.ts'), name: 'HeronRenderer', formats: ['iife'] },
  } });
  const output = Array.isArray(result) ? result[0] : result;
  if (!('output' in output)) throw new Error('expected renderer bundle');
  renderer = output.output.filter(chunk => chunk.type === 'chunk').map(chunk => chunk.code).join('\n');
});

test('heron stays solid and connected through a full flap @desktop @mobile', async ({ page }, info) => {
  await page.setContent('<style>body{margin:0}canvas{display:block}</style><canvas></canvas>');
  await page.addScriptTag({ content: renderer });
  const viewport = info.project.use.viewport!;
  const metrics = await page.evaluate(({ width, height }) => {
    const { drawSkyGimmicks } = (window as unknown as { HeronRenderer: typeof import('../../src/render/gimmicks') }).HeronRenderer;
    const scale = Math.min(width / 800, height / 600);
    const sample = document.createElement('canvas'); sample.width = 160; sample.height = 120;
    const ctx = sample.getContext('2d')!;
    const rng = { next: () => { throw new Error('heron rendering must not draw randomness'); } };
    let minBodyCoverage = 1, maxComponents = 0;
    const bird = (t: number, dir: 1 | -1) => ({ type: 'heron' as const, t, dir, x: 0, y: 0, v: 1, done: false });
    // 90 ticks cover the existing 2π/0.07 cycle, in both flight directions.
    for (const dir of [1, -1] as const) for (let t = 0; t < 90; t++) {
      ctx.resetTransform(); ctx.clearRect(0, 0, 160, 120);
      ctx.translate(80, 60); ctx.scale(scale, scale);
      drawSkyGimmicks(ctx, [bird(t, dir)], '#234', rng, true);
      const pixels = ctx.getImageData(0, 0, 160, 120).data;
      const bob = Math.sin(t * 0.04) * 3;
      let body = 0, solid = 0;
      for (let y = Math.ceil(60 + (bob - 3) * scale); y < 60 + (bob + 3) * scale; y++) {
        for (let x = Math.ceil(80 - 8 * scale); x < 80 + 8 * scale; x++) {
          body++; if (pixels[(y * 160 + x) * 4 + 3] >= 128) solid++;
        }
      }
      minBodyCoverage = Math.min(minBodyCoverage, solid / body);
      const seen = new Set<number>(); let components = 0;
      for (let i = 0; i < 160 * 120; i++) {
        if (seen.has(i) || pixels[i * 4 + 3] < 16) continue;
        const pending = [i]; seen.add(i); let size = 0;
        while (pending.length) {
          const p = pending.pop()!; size++;
          const x = p % 160, y = Math.floor(p / 160);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy, n = ny * 160 + nx;
            if (nx < 0 || nx >= 160 || ny < 0 || ny >= 120 || seen.has(n) || pixels[n * 4 + 3] < 16) continue;
            seen.add(n); pending.push(n);
          }
        }
        if (size > 2) components++; // ignore isolated antialiasing specks
      }
      maxComponents = Math.max(maxComponents, components);
    }
    const canvas = document.querySelector('canvas')!;
    canvas.width = width; canvas.height = width < 600 ? 220 : 260;
    const sheet = canvas.getContext('2d')!;
    const sky = sheet.createLinearGradient(0, -110 * scale, 0, 410 * scale);
    sky.addColorStop(0, '#1b4fa8'); sky.addColorStop(1, '#cfeeff');
    sheet.fillStyle = sky; sheet.fillRect(0, 0, canvas.width, canvas.height);
    const cols = width < 600 ? 2 : 4;
    for (let i = 0; i < 8; i++) {
      sheet.save(); sheet.translate((i % cols + 0.5) * width / cols, (Math.floor(i / cols) + 0.5) * canvas.height / (8 / cols));
      sheet.scale(scale, scale);
      drawSkyGimmicks(sheet, [bird([0, 22, 45, 67][i % 4], i < 4 ? 1 : -1)], '#234', rng, true);
      sheet.restore();
    }
    return { minBodyCoverage, maxComponents, scale };
  }, viewport);
  console.log(`heron ${info.project.name}: ${JSON.stringify(metrics)}`);
  const png = await page.locator('canvas').screenshot();
  const ref = resolve(`tests/visual/__refs__/heron-poses-${info.project.name}.png`);
  await mkdir(resolve('tests/visual/__out__/heron'), { recursive: true });
  await writeFile(resolve(`tests/visual/__out__/heron/${info.project.name}.png`), png);
  expect(metrics.minBodyCoverage, 'filled torso at actual game scale throughout the flap').toBeGreaterThanOrEqual(0.8);
  expect(metrics.maxComponents, 'head, beak, wings and legs stay attached').toBe(1);
  if (process.env.UPDATE_REFS) { await writeFile(ref, png); return; }
  expect((await diffPng(await readFile(ref), png)).ratio).toBeLessThanOrEqual(0.001);
});

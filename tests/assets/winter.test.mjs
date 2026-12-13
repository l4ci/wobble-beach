import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';
const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('winter'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);
test('winter and Gingerbread parts fit the complete real-canvas head/deformation matrix', async () => {
  const result = await page.evaluate(async () => {
    const { renderSheet } = await import('/src/render/skins/sheet.ts');
    return Object.fromEntries(['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit', 'antlers', 'carrotnose', 'charcoaleyes', 'color:Schneemann',
      'icingoutfit', 'icingsmile', 'candyeyes', 'icingswirl'].map(id => {
      const sheet = renderSheet(id);
      return [id, { issues: sheet.issues, metrics: sheet.metrics }];
    }));
  });
  for (const [id, r] of Object.entries(result)) assert.deepEqual(r.issues, [], `${id}: ${JSON.stringify(r)}`);
  console.log(JSON.stringify(result));
});
test('candy eyes keep five expressions, mouths and gaze; icing smile replaces only the mouth (#1856)', async () => {
  const result = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { resolveSkin, partForItem } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const eyes = resolveSkin({ id: 'bumps', parts: ['candyeyes', 'sunglasses'] }).eyes;
    const render = (kind, facing, gaze, candy = true, smile = false) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const ctx = cv.getContext('2d'), frame = { x: 48, y: 32, scale: 2, rot: 0, palette: PALETTES.Lebkuchen, facing, gaze };
      drawFace(ctx, frame, kind, facing === 1 ? 0 : 1, candy ? eyes : undefined, smile ? partForItem('icingsmile')?.mouth : undefined);
      const mouthBefore = Array.from(ctx.getImageData(0, 55, 96, 41).data);
      if (smile) partForItem('icingsmile')?.draw(ctx, { ...frame, y: 56, expression: kind });
      return { eyes: Array.from(ctx.getImageData(0, 0, 96, 54).data), mouthBefore, mouth: Array.from(ctx.getImageData(0, 55, 96, 41).data) };
    };
    const kinds = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
    return {
      eyes: eyes?.id,
      expressions: [1, -1].map(f => new Set(kinds.map(k => JSON.stringify(render(k, f, 0).eyes))).size),
      mouthsPreserved: kinds.every(k => [1, -1].every(f => JSON.stringify(render(k, f, 0).mouth) === JSON.stringify(render(k, f, 0, false).mouth))),
      gazeDirections: new Set([0, Math.PI / 2, Math.PI, -Math.PI / 2].map(g => JSON.stringify(render('neutral', 1, g).eyes))).size,
      smileReplacesMouth: kinds.every(k => [1, -1].every(f => render(k, f, 0, true, true).mouthBefore.every(v => v === 0))),
      smileVisible: kinds.every(k => [1, -1].every(f => render(k, f, 0, true, true).mouth.some(v => v !== 0))),
      smilePreservesEyes: kinds.every(k => [1, -1].every(f => JSON.stringify(render(k, f, 0, true, true).eyes) === JSON.stringify(render(k, f, 0).eyes))),
    };
  });
  assert.deepEqual(result, { eyes: 'candyeyes', expressions: [5, 5], mouthsPreserved: true, gazeDirections: 4,
    smileReplacesMouth: true, smileVisible: true, smilePreservesEyes: true });
});
test('coal eyes have five distinct expressions, move with gaze, preserve mouths and layer under the carrot', async () => {
  const result = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { resolveSkin, partForItem } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const eyes = resolveSkin({ id: 'bumps', parts: ['charcoaleyes'] }).eyes;
    const render = (kind, facing, gaze, coal = true, nose = false) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const ctx = cv.getContext('2d'), frame = { x: 48, y: 32, scale: 2, rot: 0, palette: PALETTES.Schneemann, facing, gaze };
      drawFace(ctx, frame, kind, facing === 1 ? 0 : 1, coal ? eyes : undefined);
      if (nose) partForItem('carrotnose').draw(ctx, frame);
      return { eyes: Array.from(ctx.getImageData(0, 0, 96, 54).data), all: Array.from(ctx.getImageData(0, 0, 96, 96).data), mouth: Array.from(ctx.getImageData(0, 55, 96, 41).data) };
    };
    const kinds = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
    return {
      eyes: eyes?.id,
      expressions: [1, -1].map(f => new Set(kinds.map(k => JSON.stringify(render(k, f, 0).eyes))).size),
      mouthsPreserved: kinds.every(k => [1, -1].every(f => JSON.stringify(render(k, f, 0).mouth) === JSON.stringify(render(k, f, 0, false).mouth))),
      gazeDirections: new Set([0, Math.PI / 2, Math.PI, -Math.PI / 2].map(g => JSON.stringify(render('neutral', 1, g).eyes))).size,
      carrotLayers: JSON.stringify(render('neutral', 1, 0).all) !== JSON.stringify(render('neutral', 1, 0, true, true).all),
    };
  });
  assert.deepEqual(result, { eyes: 'charcoaleyes', expressions: [5, 5], mouthsPreserved: true, gazeDirections: 4, carrotLayers: true });
});

test('snow texture changes real pixels and Purist is exactly the plain palette', async () => {
  const result = await page.evaluate(async () => {
    const { drawBlob } = await import('/src/render/blob.ts');
    const { resolveSkin } = await import('/src/render/skins/registry.ts');
    const { mkBlob } = await import('/src/sim/blob.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const raster = (palette, effects) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 180;
      const blob = mkBlob(90, palette.base, palette.shade, ''); blob.y = 160;
      drawBlob(cv.getContext('2d'), blob, 0, { palette, colorEffects: effects, skin: resolveSkin({ id: 'bumps', parts: [] }),
        face: 'neutral', shadow: null, frame: 0, phase: 'menu', look: { x: 190, y: 90 },
        ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false } });
      return Array.from(cv.getContext('2d').getImageData(0, 0, 180, 180).data);
    };
    const snow = raster(PALETTES.Schneemann, true), purist = raster(PALETTES.Schneemann, false);
    const plain = raster({ ...PALETTES.Schneemann, material: undefined }, true), white = raster(PALETTES.Weiß, true);
    return { texturePixels: snow.filter((v, n) => v !== purist[n]).length,
      puristPlain: JSON.stringify(purist) === JSON.stringify(plain), distinctWhite: JSON.stringify(snow) !== JSON.stringify(white) };
  });
  assert.ok(result.texturePixels > 100, JSON.stringify(result));
  assert.equal(result.puristPlain, true);
  assert.equal(result.distinctWhite, true);
});

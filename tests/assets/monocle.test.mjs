import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';

const server = await createServer({
  configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: assetPort('monocle'), strictPort: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, entries: [] },
});
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);

test('monocle rims surround the actual front eye and leave it visible across faces and deformations', async () => {
  const results = await page.evaluate(async () => {
    const { drawBlob } = await import('/src/render/blob.ts');
    const { resolveSkin } = await import('/src/render/skins/registry.ts');
    const { mkBlob } = await import('/src/sim/blob.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const results = [];
    const cv = document.createElement('canvas'); cv.width = 300; cv.height = 400;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    for (const eyes of ['', ...ITEMS.filter(i => i.slot === 'eyes').map(i => i.id)])
      for (const shape of ['bumps', 'plain', 'spiky']) for (const state of SHEET_STATES) for (const idx of [0, 1])
        for (const kind of ['neutral', 'jump', 'smash', 'lost', 'cheer']) {
        const eyeKind = eyes.split(':')[0];
        const blob = mkBlob(0, '#ff7a1a', '#ffb066', ''); blob.y = 0;
        Object.assign(blob.cos, state, { wobT: 0 });
        const env = { shadow: null, frame: 0, phase: 'menu', face: kind, palette: PALETTES.Orange,
          look: { x: idx === 0 ? 100 : -100, y: -70 }, ball: {} };
        // Independent expected eye coordinates from the face's documented layout.
        const wob = Math.max(-.28, Math.min(.3, state.wob + Math.sin(idx) * .012));
        const sx = 1 + wob, sy = 1 - wob * .8, shr = state.shrinkT ? .75 : 1;
        const uy = -70 - state.sway * state.sway / 90;
        const angle = Math.atan2(state.sway, -uy), scale = Math.sqrt(sx * sy) * shr;
        const ex = eyeKind === 'cyclops' ? 0 : idx === 0 ? 8 : -8, ey = eyeKind === 'sleepyeyes' ? 2 : 0;
        const ax = (state.sway + (idx === 0 ? 9 : -9)) * sx * shr, ay = (uy - 2) * sy * shr;
        const world = (x, y) => ({ x: 150 + 3 * (ax + scale * (Math.cos(angle) * x - Math.sin(angle) * y)),
          y: 330 + 3 * (ay + scale * (Math.sin(angle) * x + Math.cos(angle) * y)) });
        // Eye ink differs per style: charcoal lumps are drawn in slate fill, candy sweets in red fill, all others in the default ink.
        const inkRgb = eyeKind === 'charcoaleyes' ? [40, 44, 49] : eyeKind === 'candyeyes' ? [224, 56, 62] : [36, 26, 20];
        const isInk = (d, n) => d[n] === inkRgb[0] && d[n + 1] === inkRgb[1] && d[n + 2] === inkRgb[2];
        const render = monocle => {
          ctx.resetTransform(); ctx.clearRect(0, 0, 300, 400); ctx.setTransform(3, 0, 0, 3, 150, 330);
          drawBlob(ctx, blob, idx, { ...env, skin: resolveSkin({ id: shape, parts: [...(eyes ? [eyes] : []), ...(monocle ? ['monocle:silber'] : [])] }) });
          return ctx.getImageData(0, 0, 300, 400).data;
        };
        const naked = render(false), worn = render(true);
        const near = (data, p, predicate, r = 2) => {
          for (let y = Math.round(p.y) - r; y <= Math.round(p.y) + r; y++)
            for (let x = Math.round(p.x) - r; x <= Math.round(p.x) + r; x++) {
              const n = (y * 300 + x) * 4; if (predicate(data, n)) return true;
            }
          return false;
        };
        const radius = eyeKind === 'sleepyeyes' ? 5.7 : 6.5;
        const rim = [[-radius, 0], [radius, 0], [0, -radius], [0, radius]].every(([dx, dy]) =>
          near(worn, world(ex + dx, ey + dy), (d, n) => d[n] === 220 && d[n + 1] === 227 && d[n + 2] === 236));
        let visible = 0, ink = 0;
        const center = world(ex, ey);
        for (let y = Math.round(center.y) - 5; y <= Math.round(center.y) + 5; y++)
          for (let x = Math.round(center.x) - 5; x <= Math.round(center.x) + 5; x++) {
            const n = (y * 300 + x) * 4;
            if (isInk(naked, n)) {
              ink++; if (isInk(worn, n)) visible++;
            }
          }
        results.push({ label: `${eyes || 'default'}/${shape}/${state.label}/${idx}/${kind}`, rim, visible, ink });
      }
    return results;
  });
  const misaligned = results.filter(r => !r.rim);
  console.log(`${results.length} figures; misaligned rims: ${misaligned.length}; hidden eyes: ${results.filter(r => r.visible === 0).length}`);
  assert.deepEqual(misaligned.slice(0, 20).map(r => r.label), [], 'the rim must surround the front eye on all four sides');
  assert.deepEqual(results.filter(r => r.ink === 0 || r.visible === 0).slice(0, 20).map(r => r.label), [], 'eye ink must remain visible through the lens');
});

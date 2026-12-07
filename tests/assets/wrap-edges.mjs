// Real silhouette intersections and painted cloth, independent of the edge solver (#323).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const capture = process.argv.includes('--capture-base');
const pixelReference = process.argv.find(arg => arg.startsWith('--match-wrap-pixels='))?.slice('--match-wrap-pixels='.length);
const hashWrapPixels = process.argv.includes('--hash-wrap-pixels') || Boolean(pixelReference);
const report = process.argv.find(arg => arg.startsWith('--report='))?.slice(9);
const fixture = new URL('../fixtures/wrap-edges-before.json', import.meta.url);
const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
const browser = await chromium.launch();
try {
  await server.listen();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.config.server.port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);
  const result = await page.evaluate(async hashWrapPixels => {
    const { ITEMS } = await import('/src/data/items.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { blobGeometry, anchorFrames } = await import('/src/render/skins/geometry.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { partForItem, resolveSkin } = await import('/src/render/skins/registry.ts');
    const { drawBlob } = await import('/src/render/blob.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 600;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const mask = document.createElement('canvas').getContext('2d');
    const states = [];
    for (const wob of [-.28, 0, .3]) for (const sway of [-12, 0, 12]) for (const shrinkT of [0, 55]) states.push({ wob, sway, shrinkT, wobT: 0 });
    const bands = { piratebelt: [-1, 4, 9], leatherbelt: [1, 4, 7], tutu: [7, 10, 13] };
    const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(v => v.toString(16).padStart(2, '0')).join('');
    const wrapPixelHashes = [];
    const rows = [];
    let anchorCount = 0;
    const badAnchors = [];
    for (const item of ITEMS.filter(i => bands[i.part])) for (const state of states) for (const idx of [0, 1]) for (const shape of Object.values(HEAD_SHAPES)) {
      const g = blobGeometry(state, idx, 0), f = anchorFrames(g, 150, 240, idx, PALETTES.Orange, 0).body;
      anchorCount = f.bodyEdgesAt ? Object.keys(f.bodyEdgesAt(4)).length : 0;
      mask.setTransform(g.sx*g.shr, 0, 0, g.sy*g.shr, 150, 240); buildBodyPath(mask, g, shape);
      if (f.bodyEdgesAt) for (let y = -2; y <= 14; y += .5) {
        const edges = f.bodyEdgesAt(y);
        for (const [name, side] of [['left', -1], ['right', 1]]) for (const offset of [-.1, .1]) {
          const x = edges[name]+side*offset, c = Math.cos(f.rot), s = Math.sin(f.rot);
          const px = f.x+g.sx*g.shr*(c*x-s*y), py = f.y+g.sy*g.shr*(s*x+c*y);
          if (mask.isPointInPath(px, py) !== (offset < 0)) badAnchors.push({ state, idx, y, name, offset });
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 600, 600);
      // Supersample so a subpixel edge gap cannot disappear at game scale.
      ctx.scale(2, 2); partForItem(item.id).draw(ctx, f);
      const pixels = ctx.getImageData(0, 0, 600, 600).data;
      if (hashWrapPixels) wrapPixelHashes.push(await hash(pixels));
      const c = Math.cos(f.rot), s = Math.sin(f.rot);
      const point = (x, y) => ({ x: f.x+g.sx*g.shr*(c*x-s*y), y: f.y+g.sy*g.shr*(s*x+c*y) });
      let missing = 0, maxGap = 0;
      for (const y of bands[item.part]) {
        const inside = [];
        for (let x = -45; x <= 45; x += .125) { const p = point(x, y); if (mask.isPointInPath(p.x, p.y)) inside.push(x); }
        for (const side of [-1, 1]) {
          const edge = side < 0 ? inside[0] : inside.at(-1);
          // Inspect the complete band cross-section, ending 0.75 local px inside the silhouette.
          let gap = 0;
          for (let x = edge-side*.75; side*x >= 0; x -= side*.125) {
            const p = point(x, y), n = (Math.floor(p.y*2)*600+Math.floor(p.x*2))*4;
            if (pixels[n+3] < 128) { missing++; gap += .125; }
          }
          maxGap = Math.max(maxGap, gap);
        }
      }
      rows.push({ item: item.id, state, idx, shape: shape.id, missing, maxGap });
    }
    // Whole-game and thumbnail bytes for every unaffected body item/variant.
    const controls = {};
    for (const item of ITEMS.filter(i => ['overalls', 'vampirecape'].includes(i.part))) {
      const hashes = [];
      for (const state of states) for (const idx of [0, 1]) for (const shape of Object.keys(HEAD_SHAPES)) {
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 600, 600);
        drawBlob(ctx, { x: 150, y: 240, cos: state }, idx, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette: PALETTES.Orange,
          look: { x: 260, y: 110 }, ball: { x: 260, y: 110 }, skin: resolveSkin({ id: shape, parts: [item.id] }) });
        hashes.push(await hash(ctx.getImageData(0, 0, 600, 600).data));
      }
      ctx.clearRect(0, 0, 600, 600); drawItemThumb(ctx, 100, item.id, PALETTES.Orange);
      hashes.push(await hash(ctx.getImageData(0, 0, 600, 600).data));
      controls[item.id] = await hash(new TextEncoder().encode(hashes.join('')));
    }
    return { anchorCount, rows, controls, badAnchors,
      wrapPixels: hashWrapPixels ? await hash(new TextEncoder().encode(wrapPixelHashes.join(''))) : undefined };
  }, hashWrapPixels);
  const summary = { anchorCount: result.anchorCount, cases: result.rows.length, failingCases: result.rows.filter(r => r.missing).length,
    maxGap: Math.max(...result.rows.map(r => r.maxGap)), unchangedItems: Object.keys(result.controls).length };
  console.log(JSON.stringify(summary));
  if (report) writeFileSync(report, JSON.stringify({ summary, wrapPixels: result.wrapPixels, failures: result.rows.filter(r => r.missing), badAnchors: result.badAnchors }, null, 2)+'\n');
  if (pixelReference) {
    const approved = JSON.parse(readFileSync(pixelReference, 'utf8'));
    assert.equal(typeof approved.wrapPixels, 'string', 'reference must contain a wrap pixel digest');
    assert.equal(result.wrapPixels, approved.wrapPixels, 'wrap drawing RGBA bytes changed');
  }
  if (capture) {
    assert.equal(result.anchorCount, 0, 'capture requires the pre-edge-anchor implementation');
    writeFileSync(fixture, JSON.stringify({ summary, controls: result.controls }, null, 2)+'\n');
  }
  else {
    const before = JSON.parse(readFileSync(fixture, 'utf8'));
    assert.deepEqual(result.controls, before.controls, 'overalls/cape game and thumbnail pixels changed');
    const failures = result.rows.filter(r => r.missing);
    assert.equal(failures.length, 0, `wrap cloth leaves silhouette gaps: ${JSON.stringify(failures.slice(0, 3))}`);
    assert.deepEqual(result.badAnchors, [], 'anchors must straddle the actual Canvas body boundary');
    assert.equal(result.anchorCount, 2, 'body exposes left/right silhouette edge anchors');
  }
} finally { await browser.close(); await server.close(); }

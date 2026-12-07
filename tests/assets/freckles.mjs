import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('body-parts'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);

const inspectFreckles = async () => {
  const { freckles } = await import('/src/render/skins/parts/freckles.ts');
  const { PALETTES } = await import('/src/data/colors.ts');
  const { drawPartPass } = await import('/src/render/skins/part-pass.ts');
  const { buildBodyPath } = await import('/src/render/skins/body.ts');
  const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
  const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
  const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
  const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
  const canvas = size => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    return c.getContext('2d', { willReadFrequently: true });
  };
  const size = 512;
  // Include the complete body and ample space beyond its edges at the largest zoom.
  const ink = canvas(size), raw = canvas(size), clippedInk = canvas(size), mask = canvas(size), issues = [], clipped = [];
  // Compare one canonical ink bitmap before/after clipping. Re-rasterizing arcs
  // under a path clip changes Chromium edge coverage even over opaque body pixels.
  const rasterPart = ink => ({ ...freckles, draw(ctx) {
    ctx.save(); ctx.resetTransform(); ctx.drawImage(ink.canvas, 0, 0); ctx.restore();
  } });
  const rasterFreckles = rasterPart(raw);
  const states = [...SHEET_STATES, ...[-12, 12].map(sway => ({ label: `narrow/${sway}`, wob: -0.28, sway, shrinkT: 55 }))];
  let cases = 0, maxOutside = 0, maxRawOutside = 0;
  for (const state of states) for (const shape of Object.values(HEAD_SHAPES)) for (const idx of [0, 1]) for (const zoom of [0.55, 1, 2]) {
    const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
    const frame = anchorFrames(g, 0, 0, idx, PALETTES.Orange, 0)['eye-line'];
    for (const ctx of [ink, raw, clippedInk, mask]) {
      ctx.resetTransform(); ctx.clearRect(0, 0, size, size); ctx.setTransform(zoom, 0, 0, zoom, size / 2, size - 32);
    }
    mask.save(); mask.scale(g.sx * g.shr, g.sy * g.shr); buildBodyPath(mask, g, shape); mask.fill(); mask.restore();
    drawPartPass(ink, freckles, frame, 'front', { g, shape, x: 0, y: 0 });
    freckles.draw(raw, frame);
    drawPartPass(clippedInk, rasterFreckles, frame, 'front', { g, shape, x: 0, y: 0 });
    const a = ink.getImageData(0, 0, size, size).data, b = mask.getImageData(0, 0, size, size).data;
    const uncut = raw.getImageData(0, 0, size, size).data;
    const clippedPixels = clippedInk.getImageData(0, 0, size, size).data;
    let outside = 0, rawOutside = 0, visible = 0, cut = 0, gained = 0, maxLoss = 0;
    const sample = [];
    for (let n = 3; n < a.length; n += 4) {
      if (a[n] > 0) visible++;
      if (clippedPixels[n] !== uncut[n]) {
        cut++; if (clippedPixels[n] > uncut[n]) gained++; maxLoss = Math.max(maxLoss, uncut[n] - clippedPixels[n]);
        if (sample.length < 3) sample.push({ x: (n >> 2) % size, y: Math.floor((n >> 2) / size), ink: clippedPixels[n], raw: uncut[n], body: b[n] });
      }
      if (a[n] > 0 && b[n] === 0) outside++;
      if (uncut[n] > 0 && b[n] === 0) rawOutside++;
    }
    if (cut) clipped.push({ state: state.label, shape: shape.id, idx, zoom, cut, gained, maxLoss, sample });
    maxOutside = Math.max(maxOutside, outside); maxRawOutside = Math.max(maxRawOutside, rawOutside); cases++;
    if (outside || rawOutside || !visible) issues.push({ state: state.label, shape: shape.id, idx, zoom, outside, rawOutside, visible });
  }
  const thumbnailBody = { g: blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, 0, 0), shape: HEAD_SHAPES.bumps, x: 0, y: 0 };
  for (const size of [32, 64, 128]) {
    const ctx = canvas(size), layer = canvas(size), clippedLayer = canvas(size);
    const draw = freckles.draw, thumbnailInk = rasterPart(layer);
    try {
      // Capture the real thumbnail frame and camera; keep its native painting.
      // Compare isolated canonical ink so body compositing cannot hide a cut.
      freckles.draw = (destination, frame) => {
        const camera = destination.getTransform();
        layer.setTransform(camera); draw(layer, frame);
        clippedLayer.setTransform(camera);
        drawPartPass(clippedLayer, thumbnailInk, frame, 'front', thumbnailBody);
        draw(destination, frame);
      };
      drawItemThumb(ctx, size, 'freckles', PALETTES.Orange);
    } finally { freckles.draw = draw; }
    const actual = ctx.getImageData(0, 0, size, size).data;
    const uncut = layer.getImageData(0, 0, size, size).data;
    const cutInk = clippedLayer.getImageData(0, 0, size, size).data;
    let cut = 0;
    for (let n = 3; n < uncut.length; n += 4) if (uncut[n] !== cutInk[n]) cut++;
    if (cut) clipped.push({ size, cut });
    // Same crop, body and face; omit only the product ink.
    try {
      freckles.draw = () => {}; ctx.clearRect(0, 0, size, size);
      drawItemThumb(ctx, size, 'freckles', PALETTES.Orange);
    } finally { freckles.draw = draw; }
    const bare = ctx.getImageData(0, 0, size, size).data;
    let outside = 0, changed = 0;
    for (let n = 0; n < actual.length; n += 4) {
      if (actual[n + 3] > 0 && bare[n + 3] === 0) outside++;
      if (actual[n] !== bare[n] || actual[n + 1] !== bare[n + 1] || actual[n + 2] !== bare[n + 2]) changed++;
    }
    cases++; maxOutside = Math.max(maxOutside, outside);
    if (outside || !changed) issues.push({ size, outside, changed });
  }
  // Record transformed circle bounds first, so even a far-out dot expands the raster.
  // A fixed canvas silently loses dots outside its viewport (the former ±25px probe).
  const probe = canvas(1), circles = [];
  const arc = probe.arc.bind(probe);
  probe.arc = (x, y, r, ...angles) => {
    const m = probe.getTransform(), p = m.transformPoint({ x, y });
    circles.push({ x: p.x, y: p.y, r: r * Math.hypot(m.a, m.b) });
    arc(x, y, r, ...angles);
  };
  const frame = { x: 0, y: 0, rot: 0, scale: 1, facing: 1, palette: PALETTES.Orange, gaze: 0 };
  freckles.draw(probe, frame);
  const left = Math.floor(Math.min(...circles.map(d => d.x - d.r))) - 1;
  const top = Math.floor(Math.min(...circles.map(d => d.y - d.r))) - 1;
  const right = Math.ceil(Math.max(...circles.map(d => d.x + d.r))) + 1;
  const bottom = Math.ceil(Math.max(...circles.map(d => d.y + d.r))) + 1;
  const ctx = canvas(1);
  ctx.canvas.width = (right - left) * 4; ctx.canvas.height = (bottom - top) * 4;
  ctx.setTransform(4, 0, 0, 4, -left * 4, -top * 4);
  freckles.draw(ctx, frame);
  const { width: w, height: h } = ctx.canvas, dots = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const alpha = dots[(y * w + x) * 4 + 3];
    if (alpha) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); area += alpha / 255 / 16; }
  }
  const ys = circles.map(d => d.y);
  let minGap = Infinity;
  for (let i = 0; i < circles.length; i++) for (let j = 0; j < i; j++) {
    const a = circles[i], b = circles[j];
    minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
  }
  return { minGap, clipToBody: freckles.clipToBody, cases, maxOutside, maxRawOutside, issues, clipped, radii: circles.map(d => Number(d.r.toFixed(3))).sort(), width: (x1 - x0) / 4, area, centreY: top + (y0 + y1) / 8,
    meanY: ys.reduce((a, b) => a + b, 0) / ys.length, heightRange: Math.max(...ys) - Math.min(...ys),
    centralDots: new Set(circles.filter(d => Math.abs(d.x) < 4).map(d => `${d.x},${d.y}`)).size };
};

test('freckles stay inside every deformed body and the canonical thumbnail', async () => {
  const result = await page.evaluate(inspectFreckles);
  console.log(JSON.stringify(result));
  assert.equal(result.issues.length, 0, `freckle pixels outside body or empty: ${JSON.stringify(result.issues.slice(0, 3))}`);
  assert.equal(result.clipped.length, 0, `partly clipped dots: ${JSON.stringify(result.clipped.slice(0, 3))}`);
  assert.equal(result.cases, 165);
  assert.equal(result.clipToBody, true);
  assert.deepEqual(result.radii, [0.96, 0.96, 1.2, 1.2, 1.4, 1.4]);
  assert.ok(result.meanY >= 9.9 && result.meanY <= 10.1, `cheek height: ${result.meanY}`);
  assert.ok(result.heightRange >= 8, `loose scatter height: ${result.heightRange}`);
  assert.ok(result.centralDots === 0, `dots between the eyes: ${result.centralDots}`);
  assert.ok(result.minGap >= 7, `minimum gap: ${result.minGap}px`);
  // Maintainer chose V3: six small dots, wider spacing and substantially less ink.
  assert.ok(result.width >= 42 && result.width <= 44, `freckle spread: ${result.width}px`);
  assert.ok(result.area >= 25 && result.area <= 29, `freckle dot area: ${result.area}px²`);
});

test('the outline and spread probes detect a dot beyond the body at every zoom', async () => {
  await page.evaluate(async () => {
    const { freckles } = await import('/src/render/skins/parts/freckles.ts');
    globalThis.__uncorruptedFreckles = freckles.draw;
    freckles.draw = (ctx, f) => {
      globalThis.__uncorruptedFreckles(ctx, f);
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
      ctx.beginPath(); ctx.arc(60, 8, 1.2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    };
  });
  try {
    const result = await page.evaluate(inspectFreckles);
    assert.equal(result.issues.filter(c => c.zoom).length, 162, 'all native cases see the uncut overflow');
    assert.equal(result.clipped.filter(c => c.zoom).length, 162, 'all native cases detect the lost ink');
    assert.ok(result.width > 44, `the complete uncut spread includes the remote dot: ${result.width}px`);
  } finally {
    await page.evaluate(async () => {
      const { freckles } = await import('/src/render/skins/parts/freckles.ts');
      freckles.draw = globalThis.__uncorruptedFreckles;
      delete globalThis.__uncorruptedFreckles;
    });
  }
});

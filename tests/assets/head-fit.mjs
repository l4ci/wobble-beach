import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

export async function measureHeadFit(page, options = {}) {
  return page.evaluate(async options => {
    const { partForItem, resolveSkin } = await import('/src/render/skins/registry.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const ids = options.parts ?? ['napoleon', 'aviatorcap', 'pandahood', 'froghood', 'divinghelmet'];
    const N = 440, S = 3, X = 220, Y = 420;
    const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c.getContext('2d', { willReadFrequently: true }); };
    const body = canvas(), part = canvas(), face = canvas();
    const reset = c => { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, N, N); c.setTransform(S, 0, 0, S, X, Y); };
    const pixels = c => c.getImageData(0, 0, N, N).data;
    const rows = [];
    for (const item of ITEMS.filter(i => ids.includes(i.part) && (!options.baseOnly || i.id === i.part))) for (const state of SHEET_STATES) for (const idx of [0, 1]) {
      const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
      const frames = anchorFrames(g, 0, 0, idx, PALETTES.Orange, idx ? Math.PI : 0);
      reset(part); partForItem(item.id).draw(part, frames['head-top']); const ink = pixels(part);
      for (const shape of Object.values(HEAD_SHAPES).filter(s => !options.plainOnly || s.id === 'plain')) {
        reset(body); body.save(); body.scale(g.sx * g.shr, g.sy * g.shr); buildBodyPath(body, g, shape); body.fill(); body.restore(); body.lineWidth = 2.6; body.stroke(); const silhouette = pixels(body);
        // Rest checks both shoulders of the head; deformations keep a central seat.
        // The outer brim intentionally overhangs when the head tilts.
        // Any empty vertical run between the hat's bottom and head's top is background.
        let maxGap = 0;
        const seat = state.label === 'ruhe' ? 20 : 12;
        for (let lx = -seat; lx <= seat; lx++) {
          const x = Math.round(X + (g.ux + lx) * g.sx * g.shr * S);
          let top = N, bottom = -1;
          for (let y = 0; y < N; y++) {
            const n = (y * N + x) * 4 + 3;
            if (silhouette[n] > 127) top = Math.min(top, y);
            if (ink[n] > 127) bottom = y;
          }
          if (bottom >= 0) maxGap = Math.max(maxGap, top - bottom - 1);
        }
        for (const eyes of options.eyes ?? [undefined, 'cyclops', 'googlyeyes']) for (const kind of options.kinds ?? ['neutral', 'jump', 'smash', 'lost', 'cheer']) {
          face.save(); reset(face);
          // Measure the eyes themselves, excluding eyebrows and the mouth. The
          // bounds include each eye's outline, including the largest jump pose.
          const f = frames['eye-line'];
          face.translate(f.x, f.y); face.rotate(f.rot); face.scale(f.scale, f.scale);
          face.beginPath();
          for (const x of eyes === 'cyclops' ? [0] : [-8, 8]) {
            const rx = eyes === 'cyclops' ? 11.1 : eyes === 'googlyeyes' ? (kind === 'jump' ? 8.65 : 8.05) : 6.5;
            const ry = eyes === 'cyclops' ? (kind === 'jump' ? 8.4 : kind === 'lost' ? 6.2 : 7.5) : eyes === 'googlyeyes' ? rx : 4.5;
            face.moveTo(x + rx, 0); face.ellipse(x, 0, rx, ry, 0, 0, Math.PI * 2);
          }
          face.clip(); face.setTransform(S, 0, 0, S, X, Y);
          drawFace(face, frames['eye-line'], kind, idx, eyes ? resolveSkin({ id: shape.id, parts: [eyes] }).eyes : undefined);
          const eyePixels = pixels(face); face.restore(); let hidden = 0, overlapAt;
          for (let n = 3; n < ink.length; n += 4) if (ink[n] > 127 && eyePixels[n] > 127) {
            hidden++;
            if (options.locate && !overlapAt) {
              const h = frames['head-top'], pixel = (n - 3) / 4;
              const dx = ((pixel % N + 0.5 - X) / S - h.x) / h.bodyScale.x;
              const dy = ((Math.floor(pixel / N) + 0.5 - Y) / S - h.y) / h.bodyScale.y;
              overlapAt = { x: h.facing * (Math.cos(h.rot) * dx + Math.sin(h.rot) * dy), y: -Math.sin(h.rot) * dx + Math.cos(h.rot) * dy };
            }
          }
          rows.push({ item: item.id, state: state.label, idx, shape: shape.id, eyes: eyes ?? 'default', kind, maxGap, hidden, ...(overlapAt ? { overlapAt } : {}) });
        }
      }
    }
    return rows;
  }, options);
}

/** Horizontal background at the helmet's lower collar, in world pixels. */
export async function measureHelmetGap(page) {
  return page.evaluate(async () => {
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { blobGeometry, anchorFrames } = await import('/src/render/skins/geometry.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const S = 12, N = 2400, X = 1200, Y = 2200;
    const canvas = () => {
      const c = document.createElement('canvas'); c.width = c.height = N;
      return c.getContext('2d', { willReadFrequently: true });
    };
    const body = canvas(), helmet = canvas(), rows = [];
    const reset = c => {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, N, N);
      c.setTransform(S, 0, 0, S, X, Y);
    };
    for (const state of SHEET_STATES.slice(0, 3)) for (const idx of [0, 1]) {
      const g = blobGeometry({ ...state, wobT: 0 }, 0, 0);
      const f = anchorFrames(g, 0, 0, idx, PALETTES.Orange, idx ? Math.PI : 0)['head-top'];
      reset(body); body.save(); body.scale(g.sx * g.shr, g.sy * g.shr);
      buildBodyPath(body, g, HEAD_SHAPES.bumps); body.fill();
      body.lineWidth = 2.6; body.lineJoin = 'round'; body.stroke(); body.restore();
      reset(helmet); PARTS.divinghelmet.draw(helmet, f);
      // This band contains the collar/body joint. The dome may overhang above it.
      const y0 = Math.floor(Y + (f.y + 16 * g.sy * g.shr) * S);
      const y1 = Math.ceil(Y + (f.y + 19 * g.sy * g.shr) * S);
      const b = body.getImageData(0, y0, N, y1 - y0).data;
      const h = helmet.getImageData(0, y0, N, y1 - y0).data;
      let left = 0, right = 0, sampledLeft = 0, sampledRight = 0;
      for (let y = 0; y < y1 - y0; y++) {
        let bl = N, br = -1, hl = -1, hr = N;
        for (let x = X - 900; x <= X + 900; x++) {
          const a = (y * N + x) * 4 + 3;
          if (b[a] > 40) { bl = Math.min(bl, x); br = Math.max(br, x); }
          if (h[a] > 40) { if (x < X) hl = Math.max(hl, x); else hr = Math.min(hr, x); }
        }
        if (br < 0) continue;
        if (hl >= 0) { sampledLeft++; left = Math.max(left, bl - hl - 1); }
        if (hr < N) { sampledRight++; right = Math.max(right, hr - br - 1); }
      }
      rows.push({ state: state.label, idx, left: left / S, right: right / S, sampledLeft, sampledRight });
    }
    return rows;
  });
}

export async function measureHeadPixels(page) {
  return page.evaluate(async () => {
    const { ITEMS } = await import('/src/data/items.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { partForItem } = await import('/src/render/skins/registry.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { SHEET_STATES } = await import('/src/render/skins/sheet.ts');
    const { blobGeometry, anchorFrames } = await import('/src/render/skins/geometry.ts');
    const ids = ['napoleon', 'aviatorcap', 'pandahood', 'froghood', 'divinghelmet'];
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400;
    const ctx = canvas.getContext('2d'); const pixels = {};
    const hash = async () => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
      ctx.getImageData(0, 0, 400, 400).data))).map(b => b.toString(16).padStart(2, '0')).join('');
    for (const item of ITEMS.filter(i => ids.includes(i.part))) {
      const part = partForItem(item.id);
      for (const state of SHEET_STATES) for (const idx of [0, 1]) {
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 400, 400);
        ctx.translate(200, 360); ctx.scale(2, 2);
        const frame = anchorFrames(blobGeometry({ ...state, wobT: 0 }, 0, 0),
          0, 0, idx, PALETTES.Orange, idx ? Math.PI : 0)['head-top'];
        part.draw(ctx, frame); pixels[`${item.id}/${state.label}/${idx}`] = await hash();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, 400, 400);
      drawItemThumb(ctx, 400, item.id, PALETTES.Orange); pixels[`${item.id}/tile`] = await hash();
    }
    return pixels;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await createServer({ configFile: false, logLevel: 'error', server: {
    host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 5199), strictPort: true, hmr: false, watch: null,
  }, optimizeDeps: { noDiscovery: true, entries: [] } });
  await server.listen();
  const browser = await chromium.launch();
  after(async () => { await browser.close(); await server.close(); });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);

  const expected = JSON.parse(readFileSync(new URL('../fixtures/head-item-placement.json', import.meta.url), 'utf8'));
  const actual = await measureHeadPixels(page);
  // Pin the approved shifts and the selected helmet B front contour (#1573).
  // Pin those approved pixels; shared slot bounds and quality limits stay unchanged.
  test('five head items retain the approved placements and helmet B contour', () => {
    assert.deepEqual(actual, expected.pixels, 'approved shifts and selected helmet B, with the corner bolt removed');
  });
  test('diving helmet closes both collar gaps in rest, stretch and squash', async () => {
    const rows = await measureHelmetGap(page);
    assert.equal(rows.length, 6);
    for (const row of rows) {
      assert.ok(row.sampledLeft > 0 && row.sampledRight > 0, JSON.stringify(row));
      assert.equal(row.left, 0, JSON.stringify(row));
      assert.equal(row.right, 0, JSON.stringify(row));
    }
  });
  test('aviatorcap at +3 fits its own envelope and face limit; +4 still fails', async () => {
    const fit = await page.evaluate(async () => {
      const { PARTS } = await import('/src/render/skins/registry.ts');
      const { itemsOfPart, measureDrawn, renderSheet } = await import('/src/render/skins/sheet.ts');
      const { fitFrameFor, fitViolations } = await import('/src/render/skins/fit.ts');
      const report = renderSheet('aviatorcap');
      const part = PARTS.aviatorcap, draw = part.draw;
      const ctx = document.createElement('canvas').getContext('2d');
      const next = [];
      try {
        // measureDrawn uses scale 1, rotation 0: another anchor pixel is +4.
        part.draw = (ctx, f) => draw(ctx, { ...f, y: f.y + 1 });
        for (const item of itemsOfPart('aviatorcap')) for (const facing of [1, -1]) {
          const box = measureDrawn(ctx, item, facing);
          next.push({ item: item.id, facing, box, issues: fitViolations(box, fitFrameFor(item.part, 'head-top'), 1, item.part) });
        }
      } finally { part.draw = draw; }
      return { issues: report.issues, box: report.box, face: report.metrics.faceRest, next };
    });
    if (process.env.HEAD_SLOT_REPORT) writeFileSync(process.env.HEAD_SLOT_REPORT, JSON.stringify(fit, null, 2));
    assert.deepEqual(fit.issues, [], JSON.stringify(fit));
    for (const box of Object.values(fit.box)) assert.equal(box.y1, 20);
    assert.ok(fit.face.value <= 0.02, JSON.stringify(fit.face));
    for (const next of fit.next) {
      assert.equal(next.box.y1, 21, JSON.stringify(next));
      assert.deepEqual(next.issues, ['ragt 2 px über den Slot-Rahmen nach unten']);
    }
    console.log(`aviatorcap resting-face overlap: ${fit.face.numerator}/${fit.face.denominator} px (${(fit.face.value * 100).toFixed(2)}%)`);
  });
  if (process.env.HEAD_FIT_REPORT) {
    const rows = await measureHeadFit(page);
    writeFileSync(process.env.HEAD_FIT_REPORT, JSON.stringify(rows));
    console.log(`${rows.length} measured eye/pose combinations; overlaps are reported for the approved placement`);
  }
}

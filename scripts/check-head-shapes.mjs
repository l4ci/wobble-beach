// Targeted real-Canvas regression check; run on a worker-owned port (also run by tests/assets/head-shapes.test.mjs).
// Geometry only: raster hashes, radial peaks, the cap alone in fixed poses, optional --sheet. Buying/naming/equipping a head shape is covered by
// tests/unit/ui/shop.test.ts, tests/unit/ui/inventory-tiles.test.ts and the ui-library 'headShape' state (tools/ui-library/cases/wardrobe.ts).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { bootAssetBrowser } from './asset-boot.mjs';

const { browser, origin, close } = await bootAssetBrowser();
try {
  const page = await browser.newPage();
  await page.goto(`${origin}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);
  const result = await page.evaluate(async ({ baseline, sheet }) => {
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { buildBodyPath } = await import('/src/render/skins/body.ts');
    const { blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { SHEET_STATES, renderSheet } = await import('/src/render/skins/sheet.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const rasters = {}, counts = [], silhouettes = new Map();
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    for (const id of baseline ? ['plain', 'bumps'] : Object.keys(HEAD_SHAPES)) {
      check(!!HEAD_SHAPES[id], `missing head shape ${id}`);
      for (const state of SHEET_STATES) for (const idx of [0, 1]) {
        const g = blobGeometry({ ...state, wobT: 0 }, idx, 0);
        const cv = document.createElement('canvas'); cv.width = 240; cv.height = 280;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.translate(120, 250); ctx.scale(2 * g.sx * g.shr, 2 * g.sy * g.shr);
        buildBodyPath(ctx, g, HEAD_SHAPES[id]); ctx.fill();
        const view = `${state.label}/${idx}`, pixelsUrl = cv.toDataURL();
        if (!silhouettes.has(view)) silhouettes.set(view, new Set());
        const seenShapes = silhouettes.get(view);
        check(!seenShapes.has(pixelsUrl), `duplicate silhouette ${id}/${view}`);
        seenShapes.add(pixelsUrl);
        if (id === 'plain' || id === 'bumps') rasters[`${id}/${view}`] = pixelsUrl;
        if (id === 'plain') continue;
        // Flood-fill both the body and the background: one solid component, no enclosed holes.
        const pixels = ctx.getImageData(0, 0, cv.width, cv.height).data;
        const mask = Uint8Array.from({ length: cv.width * cv.height }, (_, n) => pixels[n * 4 + 3] > 127 ? 1 : 0);
        for (const value of [0, 1]) {
          const seen = new Set(), components = [];
          for (let n = 0; n < mask.length; n++) if (mask[n] === value && !seen.has(n)) {
            const queue = [n]; seen.add(n);
            for (let k = 0; k < queue.length; k++) {
              const p = queue[k], x = p % cv.width, y = Math.floor(p / cv.width);
              for (const q of [x > 0 ? p - 1 : -1, x + 1 < cv.width ? p + 1 : -1, y > 0 ? p - cv.width : -1, y + 1 < cv.height ? p + cv.width : -1]) {
                if (q >= 0 && mask[q] === value && !seen.has(q)) { seen.add(q); queue.push(q); }
              }
            }
            components.push(queue.length);
          }
          check(components.length === 1, `disconnected silhouette/holes ${id}/${state.label}/${idx}: ${components}`);
        }
        // Only the two radial crowns have a fixed number of peaks. The wave can curl back on itself.
        if (id !== 'bumps' && id !== 'spiky') continue;
        // Probe the real path along upper radial rays; each ray has exactly one exit.
        const radii = [];
        for (let n = 0; n <= 1600; n++) {
          const a = Math.PI + .25 + n / 1600 * (Math.PI - .5);
          const inside = r => ctx.isPointInPath(120 + 2 * g.sx * g.shr * (g.ux + Math.cos(a) * r), 250 + 2 * g.sy * g.shr * (g.uy + Math.sin(a) * r));
          let lo = 0, hi = 40;
          for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (inside(mid)) lo = mid; else hi = mid; }
          radii.push((lo + hi) / 2);
          for (let r = .5; r < 38; r += .5) if (Math.abs(r - lo) > .01) check(inside(r) === (r < lo), `overlap/hole ${state.label}/${idx}/${n}/${r}`);
        }
        let peaks = 0, rising = false;
        for (let n = 1; n < radii.length; n++) {
          const delta = radii[n] - radii[n - 1];
          if (delta > .005) rising = true;
          if (delta < -.005 && rising) { peaks++; rising = false; }
        }
        check(peaks === (id === 'spiky' ? 5 : 2), `unexpected radial peaks: ${id}/${state.label}/${idx}: ${peaks}`);
        counts.push({ id, state: state.label, idx, peaks });
      }
    }
    let combinations;
    if (sheet) {
      const labels = [], fillText = CanvasRenderingContext2D.prototype.fillText;
      let r;
      try {
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) { labels.push(text); return fillText.call(this, text, ...args); };
        r = renderSheet('spiky');
      } finally { CanvasRenderingContext2D.prototype.fillText = fillText; }
      check(r.canvas.width > 0 && r.canvas.height > 0, 'empty head-shape sheet');
      const expected = ITEMS.filter(i => ['head-top', 'hair'].includes(i.slot) && !i.id.includes(':')).map(i => i.id);
      check(labels.filter(text => text.startsWith('MAX ')).length === expected.length + 1, 'sheet must mark one worst view per hat/hair and the bare contour');
      check(JSON.stringify(r.combinations) === JSON.stringify(expected), 'sheet must cover every hat and hair base');
      check(r.issues.length === 0, 'head-shape sheet reported issues');
      for (const id of ['(frei)', ...expected]) {
        const observed = r.observations.filter(o => o.item === id);
        const views = new Set(observed.map(o => `${o.state}/${o.facing}`));
        check(observed.length === 14 && views.size === 14, `incomplete state/facing coverage for ${id}`);
      }
      combinations = r.combinations;
      check(renderSheet('cap').canvas.width > 0, 'part sheet regression');
    }
    // The cap alone (no body, face, labels or report), in a fixed pose list: every sheet state x both facings on the
    // plain and bumps heads, plus the red variant at rest. New sheet tiles, report lines or other parts cannot move it.
    const { tileView, SHEET_STATES: STATES } = await import('/src/render/skins/sheet.ts');
    const { drawPartPass } = await import('/src/render/skins/part-pass.ts');
    const { anchorFrames } = await import('/src/render/skins/geometry.ts');
    const { fitFrameFor } = await import('/src/render/skins/fit.ts');
    const { partForItem } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const spiky = HEAD_SHAPES.spiky;
    let partPng;
    try {
      // Adding a head shape must not change how existing shapes carry the cap.
      delete HEAD_SHAPES.spiky;
      const cells = [];
      for (const shape of ['plain', 'bumps']) for (const idx of [0, 1]) for (const s of STATES) cells.push(['cap', shape, idx, s]);
      for (const idx of [0, 1]) cells.push(['cap:rot', 'bumps', idx, STATES[0]]);
      const TILE = 128, cv = document.createElement('canvas');
      cv.width = TILE * 7; cv.height = TILE * Math.ceil(cells.length / 7);
      const ctx = cv.getContext('2d');
      cells.forEach(([id, shape, idx, s], n) => {
        const part = partForItem(id), g = blobGeometry({ wob: s.wob, wobT: 0, sway: s.sway, shrinkT: s.shrinkT }, 0, 0);
        const v = tileView(part.anchor, fitFrameFor('cap', part.anchor)), k = TILE / v.size;
        ctx.save();
        ctx.beginPath(); ctx.rect(n % 7 * TILE, Math.floor(n / 7) * TILE, TILE, TILE); ctx.clip();
        ctx.translate(n % 7 * TILE + TILE / 2, Math.floor(n / 7) * TILE + TILE / 2); ctx.scale(k, k); ctx.translate(-v.cx, -v.cy);
        const frame = anchorFrames(g, 0, 0, idx, PALETTES.Orange, idx === 0 ? 0 : Math.PI, 'neutral')[part.anchor];
        const body = { g, shape: HEAD_SHAPES[shape], x: 0, y: 0 };
        drawPartPass(ctx, part, frame, 'behind', body);
        drawPartPass(ctx, part, frame, 'front', body);
        ctx.restore();
      });
      partPng = cv.toDataURL();
    } finally {
      if (spiky) HEAD_SHAPES.spiky = spiky;
    }
    return { rasters, counts, combinations, partPng };
  }, { baseline: process.argv.includes('--write-baseline'), sheet: process.argv.includes('--sheet') });
  const hashes = Object.fromEntries(Object.entries(result.rasters).map(([key, png]) => [key, createHash('sha256').update(png).digest('hex')]));
  const fixture = new URL('../tests/fixtures/head-shape-pixels.json', import.meta.url);
  if (process.argv.includes('--write-baseline')) writeFileSync(fixture, JSON.stringify(hashes, null, 2) + '\n');
  else assert.deepEqual(hashes, JSON.parse(readFileSync(fixture, 'utf8')), 'plain/bumps pixels changed');
  const partFixture = new URL('../tests/fixtures/cap-sheet-pixels.json', import.meta.url);
  const partHash = createHash('sha256').update(result.partPng).digest('hex');
  if (process.argv.includes('--write-baseline')) writeFileSync(partFixture, JSON.stringify({ cap: partHash }, null, 2) + '\n');
  else assert.equal(partHash, JSON.parse(readFileSync(partFixture, 'utf8')).cap, 'cap pixels changed (cap alone, fixed poses; re-record with --write-baseline after an intended cap change)');
  console.log(JSON.stringify({ unchangedRasters: Object.keys(hashes).length, views: result.counts.length, peaks: result.counts, combinations: result.combinations }));
} finally { await close(); }

// Targeted real-Canvas regression for #235. Capture is only valid on the pre-split catalogue.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const fixture = new URL('../fixtures/neck-body-before.json', import.meta.url);
const capture = process.argv.includes('--capture-base');
const hash = value => createHash('sha256').update(value).digest('hex');
const baseRef = process.argv.find(arg => arg.startsWith('--base-ref='))?.slice(11);
const refreshDrawings = process.argv.includes('--refresh-drawings');
assert.ok(!refreshDrawings || baseRef, '--refresh-drawings requires an explicit unchanged base ref');
const baseRoot = baseRef ? realpathSync(mkdtempSync(join(tmpdir(), `neck-body-base-${process.env.ROTA_DB_SUFFIX ?? 'test'}-`))) : undefined;
if (baseRoot) execFileSync('tar', ['-x', '-C', baseRoot], { input: execFileSync('git', ['archive', baseRef, 'src', 'scripts/asset-sheet.html'], { maxBuffer: 16 * 1024 * 1024 }) });
const server = await createServer({ root: baseRoot, configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 20400), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
const browser = await chromium.launch();
try {
  await server.listen();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.config.server.port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready === true);
  const result = await page.evaluate(async () => {
    const { ITEMS } = await import('/src/data/items.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
    const { PARTS, partForItem, resolveSkin } = await import('/src/render/skins/registry.ts');
    const { SHEET_STATES, measureDrawn } = await import('/src/render/skins/sheet.ts');
    const { SLOT_FRAMES, fitViolations } = await import('/src/render/skins/fit.ts');
    const { drawBlob } = await import('/src/render/blob.ts');
    const { normProfile, encodeProfiles } = await import('/src/storage/profile-codec.ts');
    const { newProfileStats } = await import('/src/profile/model.ts');
    const { encodeStats } = await import('/src/storage/stats-codec.ts');
    const oldItems = ITEMS.filter(i => ['lei', 'leatherbelt', 'piratebelt'].includes(i.part));
    const profiles = oldItems.map(i => normProfile({ id: i.id, name: i.id, color: 'Orange',
      skin: { id: 'bumps', parts: [i.id] }, inventory: ['bumps', ...oldItems.map(i => i.id)] }, () => 'unused'));
    const stats = encodeStats({ ...newProfileStats(), gold: 713, xp: 241, games: 8 });
    const cv = document.createElement('canvas'); cv.width = cv.height = 300;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const images = {}, anchors = {}, boxes = {}, fits = {};
    const draw = (parts, state, idx) => {
      ctx.clearRect(0, 0, 300, 300);
      drawBlob(ctx, { x: 150, y: 230, cos: { ...state, wobT: 0 } }, idx, {
        shadow: null, frame: 0, phase: 'menu', ball: { x: 280, y: 100 }, look: { x: 280, y: 100 },
        palette: PALETTES.Orange, skin: resolveSkin({ id: 'bumps', parts }), face: 'neutral',
      });
      return ctx.getImageData(0, 0, 300, 300).data;
    };
    for (const state of SHEET_STATES) for (const idx of [0, 1]) {
      const frames = anchorFrames(blobGeometry({ ...state, wobT: 0 }, 0, 0), 150, 230, idx, PALETTES.Orange, 0);
      const neck = frames[PARTS.lei.anchor], body = frames[PARTS.leatherbelt.anchor];
      anchors[`${state.label}/${idx}`] = { neckY: neck.y, bodyY: body.y, gap: body.y - neck.y };
      for (const it of oldItems.filter(i => i.part === 'lei')) {
        draw([it.id], state, idx);
        images[`${it.id}/${state.label}/${idx}`] = cv.toDataURL();
      }
    }
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    for (const it of ITEMS.filter(i => ['lei', 'leatherbelt', 'piratebelt', 'goldchain'].includes(i.part))) {
      boxes[it.id] = measureDrawn(probe, it, 1);
      fits[it.id] = [1, -1].flatMap(facing => fitViolations(measureDrawn(probe, it, facing), SLOT_FRAMES[PARTS[it.part].anchor]));
    }
    const chainImages = {};
    for (const it of ITEMS.filter(i => i.part === 'goldchain')) {
      const part = partForItem(it.id);
      ctx.clearRect(0, 0, 300, 300);
      part.draw(ctx, { x: 150, y: 150, scale: 1, rot: 0, facing: 1, gaze: 0, palette: PALETTES.Orange });
      chainImages[it.id] = cv.toDataURL();
    }
    // Compare opaque overlap pixels from the actual renderer with a Lei-only render.
    // Reverse input order deliberately: drawBlob must impose Body < Neck itself.
    let overlap = 0, wrongLayer = 0;
    if (PARTS.leatherbelt.anchor !== PARTS.lei.anchor) {
      const state = SHEET_STATES[0];
      const lei = draw(['lei'], state, 0), both = draw(['lei', 'piratebelt'], state, 0);
      const masks = ['lei', 'piratebelt'].map(id => {
        ctx.clearRect(0, 0, 300, 300);
        const frames = anchorFrames(blobGeometry({ ...state, wobT: 0 }, 0, 0), 150, 230, 0, PALETTES.Orange, 0);
        PARTS[id].draw(ctx, frames[PARTS[id].anchor]);
        return ctx.getImageData(0, 0, 300, 300).data;
      });
      for (let p = 0; p < lei.length; p += 4) if (masks.every(mask => mask[p + 3] === 255)) {
        overlap++;
        if ([0, 1, 2, 3].some(c => lei[p + c] !== both[p + c])) wrongLayer++;
      }
    }
    return { profiles: encodeProfiles(profiles), stats, images, anchors, boxes, fits, chainImages,
      frames: SLOT_FRAMES, overlap, wrongLayer };
  });
  result.images = Object.fromEntries(Object.entries(result.images).map(([key, value]) => [key, hash(value)]));
  result.chainImages = Object.fromEntries(Object.entries(result.chainImages).map(([key, value]) => [key, hash(value)]));
  if (capture) {
    assert.equal(result.frames.neck, undefined, 'capture requires the original waist catalogue');
    writeFileSync(fixture, JSON.stringify(result, null, 2) + '\n');
    console.log(`Captured pre-split profiles, gold, ${Object.keys(result.images).length} Lei renders and fit measurements.`);
  } else {
    const before = JSON.parse(readFileSync(fixture, 'utf8'));
    if (refreshDrawings) {
      // Body deformation (#219) supersedes the pre-split drawing geometry.
      // Keep the original slot/frame evidence; refresh drawings only from a named base.
      before.images = result.images;
      for (const id of Object.keys(before.boxes)) before.boxes[id] = result.boxes[id];
      writeFileSync(fixture, JSON.stringify(before, null, 2) + '\n');
    }
    assert.deepEqual(result.images, before.images, 'Lei pixels stay identical for every variant, pose and facing');
    assert.deepEqual(result.frames.neck, before.frames.waist, 'Neck retains the old frame');
    assert.deepEqual(result.frames.body, { x0: -42, y0: -16, x1: 42, y1: 44 });
    assert.equal(result.anchors['ruhe/0'].gap, 10, 'resting anchor gap');
    assert.equal(result.anchors['ruhe/1'].gap, 10, 'resting anchor gap, other side');
    assert.ok(result.overlap > 0, 'there must be actual overlapping pixels');
    assert.equal(result.wrongLayer, 0, 'neck jewellery must cover body items');
    for (const [id, box] of Object.entries(before.boxes)) assert.deepEqual(result.boxes[id], box, `${id}: unchanged local geometry`);
    for (const [id, violations] of Object.entries(result.fits)) assert.deepEqual(violations, [], `${id}: frame fit in both directions`);
    if (!process.argv.includes('--slots-only')) {
      assert.equal(Object.keys(result.chainImages).length, 3);
      assert.equal(new Set(Object.values(result.chainImages)).size, 3, 'all chain variants look different');
    }
    console.log(`Lei: ${Object.keys(result.images).length} pixel-identical renders; overlap: ${result.overlap} pixels, wrong layer: ${result.wrongLayer}`);
    console.log(`Anchor gap: base ${before.anchors['ruhe/0'].gap}px, branch ${result.anchors['ruhe/0'].gap}px; chain appearances: base 0, branch ${Object.keys(result.chainImages).length}`);
    console.log(`Fit boxes: ${JSON.stringify(result.boxes)}; all variants fit both directions.`);
  }
} finally {
  await browser.close();
  await server.close();
  if (baseRoot) rmSync(baseRoot, { recursive: true, force: true });
}

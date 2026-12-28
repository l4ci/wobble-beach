import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { assetPort } from './asset-port.mjs';
import { bootAssetBrowser } from '../../scripts/asset-boot.mjs';

// Real Canvas pixels, separate from the screenshot matrix and its tolerance.
const { browser, origin, close } = await bootAssetBrowser({ port: assetPort('eyes') });
after(close);
const page = await browser.newPage();
await page.goto(`${origin}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);
const baseline = JSON.parse(readFileSync(new URL('./fixtures/standard-faces.json', import.meta.url), 'utf8'));
const hash = pixels => createHash('sha256').update(Buffer.from(pixels)).digest('hex');

test('all five unselected faces remain exactly identical to pre-eyes pixels', async () => {
  const faces = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const result = {};
    for (const kind of ['neutral', 'jump', 'smash', 'lost', 'cheer']) for (const facing of [1, -1]) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const ctx = cv.getContext('2d');
      drawFace(ctx, { x: 48, y: 32, scale: 2, rot: 0, palette: PALETTES.Orange, gaze: facing === 1 ? 0 : Math.PI, facing }, kind);
      result[`${kind}:${facing}`] = Array.from(ctx.getImageData(0, 0, 96, 96).data);
    }
    return result;
  });
  assert.deepEqual(Object.fromEntries(Object.entries(faces).map(([key, pixels]) => [key, hash(pixels)])), baseline);
});

test('eye products replace eyes, preserve mouths, follow gaze and agree across consumers', async () => {
  const result = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { resolveSkin, partForItem } = await import('/src/render/skins/registry.ts');
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { renderItemImage } = await import('/src/render/skins/item-image.ts');
    const { drawBlob } = await import('/src/render/blob.ts');
    const { mkBlob } = await import('/src/sim/blob.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const { renderSheet } = await import('/src/render/skins/sheet.ts');
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const canvas = (size = 96) => { const cv = document.createElement('canvas'); cv.width = cv.height = size; return cv; };
    const pixels = cv => Array.from(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data);
    const same = (a, b) => a.length === b.length && a.every((v, n) => v === b[n]);
    const crop = (cv, x, y, w, h) => Array.from(cv.getContext('2d').getImageData(x, y, w, h).data);
    const kinds = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
    const palette = PALETTES.Orange;
    const face = (kind, facing, gaze, eyes) => {
      const cv = canvas();
      drawFace(cv.getContext('2d'), { x: 48, y: 32, scale: 2, rot: 0, palette, gaze, facing }, kind, eyes);
      return cv;
    };
    const parts = ['roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops', 'googlyeyes', 'stareyes', 'hearteyes', 'pixeleyes'];
    let matrix = 0, colorChecks = 0, gazeChecks = 0, consumers = 0;
    for (const part of parts) {
      const items = ITEMS.filter(i => i.part === part);
      check(items.length === 5, `${part}: base + four variants`);
      const colors = new Set();
      for (const item of items) {
        const skin = resolveSkin({ id: 'bumps', parts: [item.id, 'sunglasses'] });
        check(skin.eyes?.id === part && !partForItem(item.id), `${item.id}: real eye product`);
        check(skin.parts.length === 1 && skin.parts[0].id === 'sunglasses', `${item.id}: independent glasses`);
        const expressions = { 1: new Set(), '-1': new Set() };
        for (const kind of kinds) for (const facing of [1, -1]) {
          const gaze = facing === 1 ? 0 : Math.PI;
          const cv = face(kind, facing, gaze, skin.eyes), old = face(kind, facing, gaze);
          check(same(crop(cv, 0, 55, 96, 41), crop(old, 0, 55, 96, 41)), `${item.id}/${kind}: mouth changed`);
          check(!same(crop(cv, 0, 0, 96, 54), crop(old, 0, 0, 96, 54)), `${item.id}/${kind}: eyes not replaced`);
          expressions[facing].add(JSON.stringify(crop(cv, 0, 0, 96, 54)));
          const rgb = (item.tint?.fill ?? '#d9a400').match(/\w\w/g).map(v => parseInt(v, 16));
          const data = pixels(cv);
          check(data.some((_, n) => n % 4 === 0 && rgb.every((v, k) => data[n + k] === v) && data[n + 3] === 255), `${item.id}/${kind}: color absent`);
          const ctx = cv.getContext('2d');
          skin.parts[0].draw(ctx, { x: 48, y: 32, scale: 2, rot: 0, palette, gaze, facing });
          check(!same(pixels(cv), data), `${item.id}/${kind}: glasses not layered`);
          matrix++; colorChecks++;
        }
        check(Object.values(expressions).every(v => v.size === 5), `${item.id}: expressions do not change pixels`);
        colors.add(JSON.stringify(pixels(face('neutral', 1, 0, skin.eyes))));
        // At native geometry compare the actual colored eye pixels, excluding the body/gloss.
        const image = renderItemImage(item.id), thumb = canvas(78);
        drawItemThumb(thumb.getContext('2d'), 78, item.id, palette);
        const mask = data => {
          const rgb = (item.tint?.fill ?? '#d9a400').match(/\w\w/g).map(v => parseInt(v, 16));
          return data.filter((_, n) => n % 4 === 0).map((_, n) => rgb.every((v, k) => data[n * 4 + k] === v) ? 1 : 0);
        };
        const imageMask = mask(crop(image, 69, 60, 40, 24));
        check(imageMask.some(v => v === 1), `${item.id}: empty comparison mask`);
        check(same(imageMask, mask(crop(thumb, 28, 27, 40, 24))), `${item.id}: thumbnail/image eyes differ`);
        const game = canvas(160), blob = mkBlob(80, palette.base, palette.shade, ''); blob.y = 144;
        drawBlob(game.getContext('2d'), blob, 0, { shadow: null, frame: 0, phase: 'menu', face: 'neutral', palette,
          look: { x: 180, y: 74 }, ball: { x: 0, y: 0, vx: 0, vy: 0, ang: 0, lastHitBy: -1, grounded: false },
          skin: resolveSkin({ id: 'bumps', parts: [item.id] }) });
        check(same(pixels(image), pixels(game)), `${item.id}: standalone/game differ`);
        consumers++;
      }
      check(colors.size === 5, `${part}: duplicate colors sold`);
      const eyes = resolveSkin({ id: 'bumps', parts: [`${part}:blau`] }).eyes;
      const directions = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map(g => pixels(face('neutral', 1, g, eyes)));
      check(new Set(directions.map(d => JSON.stringify(d))).size === 4, `${part}: gaze does not move`);
      const pupilCenter = data => {
        let x = 0, y = 0, count = 0;
        for (let n = 0; n < data.length; n += 4) if (data[n] === 36 && data[n + 1] === 26 && data[n + 2] === 20 && data[n + 3] === 255) {
          x += (n / 4) % 96; y += Math.floor(n / 4 / 96); count++;
        }
        check(count > 0, `${part}: no pupil pixels`);
        return { x: x / count, y: y / count };
      };
      const [right, down, left, up] = directions.map(pupilCenter);
      check(right.x > left.x && down.y > up.y, `${part}: pupil does not follow gaze`);
      gazeChecks += 4;
      const labels = [], fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (...args) { labels.push(args[0]); return fillText.apply(this, args); };
      try {
        const sheet = renderSheet(part);
        check(sheet.issues.length === 0 && sheet.canvas.height > 0, `${part}: expression sheet invalid`);
        for (const item of items) for (const facing of ['▶', '◀']) for (const kind of kinds) {
          check(labels.includes(`${item.id} ${facing} ${kind}`), `${item.id}/${facing}/${kind}: missing sheet cell`);
        }
        check(labels.some(l => l.includes('+ sunglasses')), `${part}: no glasses cell`);
        for (const direction of ['right', 'down', 'left', 'up']) check(labels.some(l => l.endsWith(`gaze ${direction}`)), `${part}: missing gaze cell`);
      } finally { CanvasRenderingContext2D.prototype.fillText = fillText; }
    }
    return { forms: parts.length, colorsPerForm: 4, expressions: 5, directions: 2, matrix, colorChecks, gazeChecks, consumers };
  });
  console.log(result);
  assert.equal(result.matrix, result.forms * 5 * 5 * 2);
});

for (const [id, light] of [['roboteyes', [0x19, 0xcf, 0xe8]], ['alieneyes', [0x24, 0x1a, 0x14]]]) test(`${id} show five expressions on both sides, follow the gaze and leave the mouth alone (#2924)`, async () => {
  const result = await page.evaluate(async ([id, light]) => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { resolveSkin } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const eyes = resolveSkin({ id: 'bumps', parts: [id] }).eyes;
    const crop = (kind, facing, gaze, style, y, h) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      drawFace(cv.getContext('2d'), { x: 48, y: 32, scale: 2, rot: 0, palette: PALETTES.Orange, gaze, facing }, kind, style);
      return Array.from(cv.getContext('2d').getImageData(0, y, 96, h).data);
    };
    const kinds = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
    const out = { expressions: [], mouths: 0, lit: 0 };
    for (const [facing, gaze] of [[1, 0], [-1, Math.PI]]) {
      out.expressions.push(new Set(kinds.map(kind => JSON.stringify(crop(kind, facing, gaze, eyes, 0, 54)))).size);
      for (const kind of kinds) {
        if (JSON.stringify(crop(kind, facing, gaze, eyes, 55, 41)) === JSON.stringify(crop(kind, facing, gaze, undefined, 55, 41))) out.mouths++;
        const data = crop(kind, facing, gaze, eyes, 0, 54);
        if (data.some((_, n) => n % 4 === 0 && light.every((v, k) => data[n + k] === v))) out.lit++;
      }
    }
    out.gazes = new Set([0, Math.PI / 2, Math.PI, -Math.PI / 2].map(gaze => JSON.stringify(crop('neutral', 1, gaze, eyes, 0, 54)))).size;
    return out;
  }, [id, light]);
  assert.deepEqual(result, { expressions: [5, 5], mouths: 10, lit: 10, gazes: 4 });
});

test('shaped eyes show white, iris and pupil; gold eyes have a dark outline on every body colour (#2805)', async () => {
  const result = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { resolveSkin } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { ITEMS } = await import('/src/data/items.ts');
    const count = (data, rgb) => { let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255 && rgb.every((v, k) => data[i + k] === v)) n++; return n; };
    const hex = (c) => c.match(/\w\w/g).map(v => parseInt(v, 16));
    const eyes = (id, color) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      drawFace(cv.getContext('2d'), { x: 48, y: 32, scale: 2, rot: 0, palette: PALETTES[color], gaze: 0, facing: 1 }, 'neutral', resolveSkin({ id: 'bumps', parts: [id] }).eyes);
      return cv.getContext('2d').getImageData(0, 0, 96, 54).data;
    };
    const areas = {}, outline = {};
    for (const part of ['hearteyes', 'stareyes', 'pixeleyes']) for (const item of ITEMS.filter(i => i.part === part)) {
      const data = eyes(item.id, 'Orange');
      areas[item.id] = { white: count(data, hex('#fff8ee')), iris: count(data, hex(item.tint?.fill ?? '#d9a400')), pupil: count(data, hex('#241a14')) };
    }
    // The gold rim (#735700) blends into orange and yellow; the ink outline must replace it.
    for (const id of ['hearteyes', 'stareyes', 'pixeleyes', 'cateyes', 'sleepyeyes']) for (const color of ['Orange', 'Gelb']) {
      outline[`${id}/${color}`] = count(eyes(id, color), hex(PALETTES.Gold.line));
    }
    return { areas, outline };
  });
  for (const [id, a] of Object.entries(result.areas)) {
    assert.ok(a.white >= 40, `${id}: white area ${a.white} px`);
    assert.ok(a.iris >= 40, `${id}: iris area ${a.iris} px`);
    assert.ok(a.pupil >= 16, `${id}: pupil area ${a.pupil} px`);
  }
  for (const [id, px] of Object.entries(result.outline)) assert.equal(px, 0, `${id}: ${px} px of gold outline`);
});

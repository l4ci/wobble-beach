// Diving and knight helmet enclose the face (#2807), the owl and badger mask and the squad helmet leave it free (#2947): real canvas pixels over every deformation, side and expression.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { bootAssetBrowser } from '../../scripts/asset-boot.mjs';
import { assetPort } from './asset-port.mjs';

const { browser, origin, close } = await bootAssetBrowser({ port: assetPort('helmet-face') });
after(close);
const page = await browser.newPage();
await page.goto(`${origin}/scripts/asset-sheet.html`);
await page.waitForFunction(() => window.__ready === true);

/** Per pose: face pixels under helmet ink, and which of 16 directions around the face / which cheeks meet helmet ink. */
const rows = await page.evaluate(async () => {
  const { partForItem } = await import('/src/render/skins/registry.ts');
  const { ITEMS } = await import('/src/data/items.ts');
  const { PALETTES } = await import('/src/data/colors.ts');
  const { anchorFrames, blobGeometry } = await import('/src/render/skins/geometry.ts');
  const { drawFace } = await import('/src/render/skins/face.ts');
  const { SHEET_STATES, SHEET_EXPRESSIONS } = await import('/src/render/skins/sheet.ts');
  const N = 480, S = 3, X = 240, Y = 440;
  const raster = draw => {
    const c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(S, 0, 0, S, X, Y); draw(ctx);
    return ctx.getImageData(0, 0, N, N).data;
  };
  const out = [];
  for (const item of ITEMS.filter(i => ['divinghelmet', 'knighthelmet', 'owlmask', 'badgermask', 'squadhelmet', 'foambeard', 'racinghelmet', 'headguard', 'wrestlermask', 'beekeeperhat'].includes(i.part))) for (const state of SHEET_STATES) for (const idx of [0, 1]) {
    const frames = anchorFrames(blobGeometry({ ...state, wobT: 0 }, 0, 0), 0, 0, idx, PALETTES.Orange, idx ? Math.PI : 0);
    const ink = raster(ctx => partForItem(item.id).draw(ctx, frames[partForItem(item.id).anchor]));
    let hidden = 0;
    for (const kind of SHEET_EXPRESSIONS) {
      const face = raster(ctx => drawFace(ctx, frames['eye-line'], kind));
      for (let n = 3; n < face.length; n += 4) if (face[n] > 127 && ink[n] > 40) hidden++;
    }
    const f = frames['eye-line'];
    /** Helmet ink between `from` and `to` face pixels from (0, cy) in direction `a`. */
    const meets = (cy, a, from, to) => {
      for (let r = from; r <= to; r += 0.25) {
        const lx = Math.cos(a) * r, ly = cy + Math.sin(a) * r, c = Math.cos(f.rot), s = Math.sin(f.rot);
        const px = Math.round(X + (f.x + f.scale * (c * lx - s * ly)) * S), py = Math.round(Y + (f.y + f.scale * (s * lx + c * ly)) * S);
        if (ink[(py * N + px) * 4 + 3] > 127) return true;
      }
      return false;
    };
    const ring = Array.from({ length: 16 }, (_, k) => meets(4, k * Math.PI / 8, 18, 27)).filter(Boolean).length;
    const cheeks = [0, 8, 16].flatMap(y => [meets(y, 0, 14, 24), meets(y, Math.PI, 14, 24)]).filter(Boolean).length;
    out.push({ item: item.id, part: item.part, state: state.label, idx, hidden, ring, cheeks });
  }
  return out;
});
const of = part => rows.filter(r => r.part === part);

test('eyes, brows and mouth stay clear of the helmets, masks and foam beard in every pose and expression', () => {
  assert.equal(rows.length, 14 * 7 * 2);
  assert.deepEqual(rows.filter(r => r.hidden > 0), []);
});
test('the diving helmet closes a ring all around the face', () => {
  assert.deepEqual(of('divinghelmet').filter(r => r.ring !== 16), []);
});
test('the knight helmet reaches down beside the face on both sides, from the eyes to the mouth', () => {
  assert.deepEqual(of('knighthelmet').filter(r => r.cheeks !== 6), []);
});

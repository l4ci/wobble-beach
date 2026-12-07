import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';

// #676: mouth parts against the expression mouth. Nothing may be drawn twice or hidden.
const server = await createServer({
  configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: assetPort('mouth-parts'), strictPort: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, entries: [] },
});
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);

test('mouth parts combine with every expression without doubling', async () => {
  const result = await page.evaluate(async () => {
    const { drawFace } = await import('/src/render/skins/face.ts');
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const { mouthTopY, MOUTH_ANCHOR_Y } = await import('/src/render/skins/face.ts');
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const canvas = () => { const cv = document.createElement('canvas'); cv.width = cv.height = 96; return cv; };
    const crop = (cv, x, y, w, h) => Array.from(cv.getContext('2d').getImageData(x, y, w, h).data);
    const same = (a, b) => a.length === b.length && a.every((v, n) => v === b[n]);
    const count = (data, rgb) => { let n = 0; for (let i = 0; i < data.length; i += 4) if (rgb.every((v, k) => data[i + k] === v) && data[i + 3] === 255) n++; return n; };
    const palette = PALETTES.Orange;
    const kinds = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
    // Parts that keep the mouth closed (face.ts CLOSED_MOUTH); one entry per line.
    const closed = [
      'lollipop',
      'pipe',
      'snorkel',
    ];
    const ids = ['tongue', 'fangs', ...closed];
    const TONGUE = [255, 138, 160], TEETH = [255, 248, 238];
    const frame = (facing, expression) => ({ x: 48, y: 32, scale: 2, rot: 0, palette, gaze: facing === 1 ? 0 : Math.PI, facing, expression });
    const face = (kind, facing, mouthPart) => {
      const cv = canvas();
      drawFace(cv.getContext('2d'), frame(facing, kind), kind, facing === 1 ? 0 : 1, undefined, mouthPart);
      return cv;
    };
    const composed = (kind, facing, id) => {
      const cv = face(kind, facing, id);
      PARTS[id].draw(cv.getContext('2d'), { ...frame(facing, kind), y: 32 + MOUTH_ANCHOR_Y * 2 });
      return cv;
    };
    let cells = 0;
    for (const id of ids) for (const kind of kinds) for (const facing of [1, -1]) {
      const label = `${id}/${kind}/${facing}`;
      const plain = face(kind, facing);
      // Eyes stay the same; a foreign part does not change the mouth.
      check(same(crop(face(kind, facing, id), 0, 0, 96, 54), crop(plain, 0, 0, 96, 54)), `${label}: Augen verändert`);
      check(same(crop(face(kind, facing, 'walrus'), 0, 0, 96, 96), crop(plain, 0, 0, 96, 96)), `${label}: Gesicht ohne Mund-Teil verändert`);
      const withPart = composed(kind, facing, id);
      // Smash shows the teeth: the tongue is absent there, the face stays as without the part.
      if (id === 'tongue' && kind === 'smash') check(same(crop(withPart, 0, 0, 96, 96), crop(plain, 0, 0, 96, 96)), `${label}: Zunge im Ausdruck smash`);
      else check(!same(crop(withPart, 0, 55, 96, 41), crop(plain, 0, 55, 96, 41)), `${label}: Teil nicht sichtbar`);
      if (id === 'fangs') {
        // The fangs hang from the mouth edge: the top white row is at most 1.5 px (stroke width) away from it.
        const data = crop(withPart, 0, 0, 96, 96), base = crop(face(kind, facing, id), 0, 0, 96, 96); let top = 999;
        for (let y = 50; y < 96 && top === 999; y++) for (let x = 0; x < 96; x++) { const i = (y * 96 + x) * 4; if (data[i + 3] > 0 && (data[i] !== base[i] || data[i + 1] !== base[i + 1] || data[i + 2] !== base[i + 2])) { top = y; break; } }
        const expected = 32 + MOUTH_ANCHOR_Y * 2 + 2 * Math.min(mouthTopY(kind, 2.5, true), mouthTopY(kind, 5, true));
        check(Math.abs(top - expected) <= 2, `${label}: Hauer ${top} statt ${expected} an der Mundkante`);
      }
      const mouth = crop(face(kind, facing, id), 0, 55, 96, 41);
      if (id === 'tongue') check(count(mouth, TONGUE) === 0, `${label}: Gesicht zeichnet eigene Zunge`);
      if (id === 'fangs') check(count(mouth, TEETH) === 0, `${label}: Gesicht zeichnet eigene Zähne`);
      if (closed.includes(id) && kind !== 'lost') check(same(mouth, crop(face('neutral', facing), 0, 55, 96, 41)), `${label}: Mund nicht geschlossen`);
      cells++;
    }
    return { cells, expected: ids.length * kinds.length * 2 };
  });
  assert.ok(result.expected >= 30);
  assert.equal(result.cells, result.expected);
});

import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 5199), strictPort: true, hmr: false,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
test('Santa beard is wide, long and full at court, inventory and large preview sizes', async () => {
  const measurements = await page.evaluate(async () => {
    const { santabeard } = await import('/src/render/skins/parts/santabeard.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const rows = [];
    for (const scale of [0.55, 1, 1.6]) for (const facing of [1, -1]) for (const expression of ['neutral', 'jump', 'smash', 'lost', 'cheer']) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 240;
      santabeard.draw(canvas.getContext('2d'), { x: 120, y: 90, rot: 0, scale, facing, expression, gaze: 0, palette: PALETTES.Orange });
      const data = canvas.getContext('2d').getImageData(0, 0, 240, 240).data;
      let x0 = 240, x1 = 0, y0 = 240, y1 = 0, white = 0;
      for (let y = 0; y < 240; y++) for (let x = 0; x < 240; x++) {
        const n = (y * 240 + x) * 4;
        if (data[n + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
        if (data[n] >= 240 && data[n + 1] >= 235 && data[n + 2] >= 225 && data[n + 3] >= 240) white++;
      }
      rows.push({ scale, facing, expression, width: x1 - x0, height: y1 - y0, white });
    }
    return rows;
  });
  console.log(JSON.stringify(measurements));
  for (const row of measurements) {
    assert.ok(row.width >= 48 * row.scale - 1, `beard too narrow: ${JSON.stringify(row)}`);
    assert.ok(row.height >= 38 * row.scale - 1, `beard too short: ${JSON.stringify(row)}`);
    assert.ok(row.white >= 900 * row.scale ** 2, `beard too hollow: ${JSON.stringify(row)}`);
  }
});

test('the canonical 64px wardrobe crop contains all the white beard fur', async () => {
  const whiteBorder = await page.evaluate(async () => {
    const { drawItemThumb } = await import('/src/render/skins/thumbnail.ts');
    const { PALETTES } = await import('/src/data/colors.ts');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d'); drawItemThumb(ctx, 64, 'santabeard', PALETTES.Orange);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    let white = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (x === 0 || x === 63 || y === 0 || y === 63) {
      const n = (y * 64 + x) * 4;
      if (data[n] >= 240 && data[n + 1] >= 235 && data[n + 2] >= 225 && data[n + 3] >= 240) white++;
    }
    return white;
  });
  assert.equal(whiteBorder, 0, 'white fur must not be cropped at a thumbnail edge');
});

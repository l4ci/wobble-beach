import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { itemImageFilename } from '../../scripts/item-image-paths.mjs';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('present-ball'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);

test('the ball is a round wrapped present with a bow past the circle at every rule size and spin', async () => {
  const rows = await page.evaluate(async () => {
    const { BALL_STYLES } = await import('/src/render/ball-styles.ts');
    const { ballById } = await import('/src/data/balls.ts');
    const { drawBall } = await import('/src/render/ball.ts');
    const { BALL_R0 } = await import('/src/config/constants.ts');
    const { CUSTOM_CHOICES } = await import('/src/config/rules.ts');
    const present = ballById('ball:present');
    if (!present) return [];
    const result = [];
    for (const factor of CUSTOM_CHOICES.ball) for (const ang of [0, 0.4, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const radius = BALL_R0 * factor, extent = 1.1, size = Math.ceil(radius * extent * 2) + 8;
      const ball = { x: size / 2, y: size / 2, ang, vx: 3, vy: -2, lastHitBy: -1, grounded: false };
      const before = JSON.stringify(ball);
      const render = style => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        drawBall(ctx, ball, radius, null, style);
        return ctx.getImageData(0, 0, size, size).data;
      };
      const actual = render(BALL_STYLES[present.id]);
      const alphaAt = (lx, ly) => {
        const x = Math.floor(ball.x + lx * Math.cos(ang) - ly * Math.sin(ang));
        const y = Math.floor(ball.y + lx * Math.sin(ang) + ly * Math.cos(ang));
        return actual[(y * size + x) * 4 + 3];
      };
      const cornerPaint = [-1, 1].flatMap(x => [-1, 1].map(y => alphaAt(x * radius * 0.8, y * radius * 0.8))).filter(a => a > 0).length;
      const sidePaint = [[-1.05, 0], [1.05, 0], [0, 1.05]].filter(([x, y]) => alphaAt(x * radius, y * radius) > 0).length;
      const roundBody = alphaAt(radius * 0.7, 0) > 200 && alphaAt(0, radius * 0.7) > 200;
      let escaped = 0, outsideCollision = 0, red = 0, gold = 0, bow = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4, [r, g, b, a] = actual.slice(i, i + 4);
        const distance = Math.hypot(x + 0.5 - ball.x, y + 0.5 - ball.y);
        if (a && distance > radius * extent + 1) escaped++;
        if (a > 128 && distance > radius + 0.5) outsideCollision++;
        if (a > 200 && r > g * 1.5 && r > b * 1.2) red++;
        if (a > 200 && r > g && g > b * 1.25 && g > 100) {
          gold++;
          if (distance > radius + 0.5) bow++;
        }
      }
      result.push({ radius, ang, escaped, outsideCollision, cornerPaint, sidePaint, roundBody, red, gold, bow, unchanged: JSON.stringify(ball) === before });
    }
    return result;
  });
  assert.equal(rows.length, 15, 'all rule sizes and spin angles must render');
  for (const row of rows) {
    const label = `radius ${row.radius}, angle ${row.ang}`;
    assert.equal(row.escaped, 0, `${label}: outside declared render bounds`);
    assert.equal(row.cornerPaint, 0, `${label}: box corners are painted outside the round body`);
    assert.equal(row.sidePaint, 0, `${label}: paint beyond the round outline besides the bow`);
    assert.ok(row.roundBody, `${label}: round body is not filled`);
    assert.ok(row.outsideCollision > 0, `${label}: the bow does not leave the circle`);
    assert.ok(row.red > 0 && row.gold > 0 && row.bow > 0, `${label}: missing wrapping, ribbon or bow`);
    assert.ok(row.unchanged, `${label}: renderer mutated ball state`);
    console.log(`${label}: escaped=${row.escaped}, outside collision=${row.outsideCollision}, corner paint=${row.cornerPaint}, side paint=${row.sidePaint}, red=${row.red}, gold=${row.gold}, bow=${row.bow}`);
  }
});

test('the registry thumbnail is round and keeps the bow', async () => {
  const alpha = await page.evaluate(async () => {
    const { BALL_STYLES, ballThumb } = await import('/src/render/ball-styles.ts');
    const { ballById } = await import('/src/data/balls.ts');
    const style = BALL_STYLES['ball:present'];
    const image = new Image(); image.src = ballThumb(style); await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, 64, 64).data, radius = 28;
    const a = (x, y) => pixels[(y * 64 + x) * 4 + 3];
    let bow = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (a(x, y) > 200 && Math.hypot(x + 0.5 - 32, y + 0.5 - 32) > radius + 0.5) bow++;
    return { bow, corners: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => a(Math.floor(32 + x * radius * 0.8), Math.floor(32 + y * radius * 0.8))), full: [24, 8].map(d => a(32, d)) };
  });
  assert.ok(alpha.bow > 0, 'thumbnail lost the bow');
  assert.ok(alpha.corners.every(a => a === 0), 'thumbnail is not round');
  assert.ok(alpha.full.every(a => a > 200), 'thumbnail body is not filled');
});

test('existing ball catalog images stay pixel-identical', async () => {
  await page.waitForFunction(() => window.__ready === true);
  const { images, others } = await page.evaluate(async () => {
    const { BALL_IDS } = await import('/src/config/balls.ts');
    return {
      others: BALL_IDS.filter(id => id !== 'ball:present').length,
      images: window.__items
        .filter(item => item.id.startsWith('ball:') && item.id !== 'ball:present')
        .map(item => ({ id: item.id, png: window.__itemImage(item.id) })),
    };
  });
  assert.ok(others >= 19);
  assert.equal(images.length, others);
  for (const { id, png } of images) {
    const actual = PNG.sync.read(Buffer.from(png.split(',')[1], 'base64'));
    const expected = PNG.sync.read(readFileSync(new URL(`../../docs/item-images/${itemImageFilename(id).replaceAll('%', '%25')}`, import.meta.url)));
    assert.deepEqual(actual.data, expected.data, `${id}: existing catalog pixels changed`);
  }
});

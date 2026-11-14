import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { itemImageFilename } from '../../scripts/item-image-paths.mjs';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 20000), strictPort: true, hmr: false,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);

test('the ball is a wrapped box at every rule size and spin, with unchanged collision state', async () => {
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
      const radius = BALL_R0 * factor, extent = 1.55, size = Math.ceil(radius * extent * 2) + 8;
      const ball = { x: size / 2, y: size / 2, ang, vx: 3, vy: -2, lastHitBy: -1, grounded: false };
      const before = JSON.stringify(ball);
      const render = style => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        drawBall(ctx, ball, radius, null, style);
        return ctx.getImageData(0, 0, size, size).data;
      };
      const actual = render(BALL_STYLES[present.style]);
      const alphaAt = (lx, ly) => {
        const x = Math.floor(ball.x + lx * Math.cos(ang) - ly * Math.sin(ang));
        const y = Math.floor(ball.y + lx * Math.sin(ang) + ly * Math.cos(ang));
        return actual[(y * size + x) * 4 + 3];
      };
      const corners = [-1, 1].flatMap(x => [-1, 1].map(y => alphaAt(x * radius * 0.8, y * radius * 0.8))).filter(a => a > 200).length;
      const outsideBox = [[-1.12, 0], [1.12, 0], [0, 1.12]].filter(([x, y]) => alphaAt(x * radius, y * radius) > 0).length;
      let escaped = 0, outsideCollision = 0, red = 0, gold = 0, bow = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4, [r, g, b, a] = actual.slice(i, i + 4);
        const distance = Math.hypot(x + 0.5 - ball.x, y + 0.5 - ball.y);
        if (a && distance > radius * extent + 1) escaped++;
        if (a > 200 && distance > radius + 1) outsideCollision++;
        if (a > 200 && r > g * 1.5 && r > b * 1.2) red++;
        if (a > 200 && r > g && g > b * 1.25 && g > 100) {
          gold++;
          // Locate the bow in the rotating ball's frame, above the box lid.
          const localY = -(x + 0.5 - ball.x) * Math.sin(ang) + (y + 0.5 - ball.y) * Math.cos(ang);
          if (localY < -radius * 1.05) bow++;
        }
      }
      result.push({ radius, ang, escaped, outsideCollision, corners, outsideBox, red, gold, bow, unchanged: JSON.stringify(ball) === before });
    }
    return result;
  });
  assert.equal(rows.length, 15, 'all rule sizes and spin angles must render');
  for (const row of rows) {
    const label = `radius ${row.radius}, angle ${row.ang}`;
    assert.equal(row.escaped, 0, `${label}: outside declared render bounds`);
    assert.equal(row.corners, 4, `${label}: the present itself must have four filled box corners`);
    assert.equal(row.outsideBox, 0, `${label}: paint remains beyond the box sides`);
    assert.ok(row.outsideCollision > 0, `${label}: box silhouette is still clipped to the collision circle`);
    assert.ok(row.red > 0 && row.gold > 0 && row.bow > 0, `${label}: missing wrapping, ribbon or bow`);
    assert.ok(row.unchanged, `${label}: renderer mutated ball state`);
    console.log(`${label}: escaped=${row.escaped}, outside collision=${row.outsideCollision}, corners=${row.corners}, outside box=${row.outsideBox}, red=${row.red}, gold=${row.gold}, bow=${row.bow}`);
  }
});

test('the registry thumbnail keeps the box corners and bow', async () => {
  const alpha = await page.evaluate(async () => {
    const { BALL_STYLES, ballThumb } = await import('/src/render/ball-styles.ts');
    const { ballById } = await import('/src/data/balls.ts');
    const style = BALL_STYLES[ballById('ball:present').style];
    const image = new Image(); image.src = ballThumb(style); await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, 64, 64).data, radius = 28 / (style.shapeExtent ?? 1);
    const at = (x, y) => pixels[(Math.floor(32 + (x * Math.sin(0.4) + y * Math.cos(0.4)) * radius) * 64
      + Math.floor(32 + (x * Math.cos(0.4) - y * Math.sin(0.4)) * radius)) * 4 + 3];
    return [...[-1, 1].flatMap(x => [-1, 1].map(y => at(x * 0.8, y * 0.8))), at(0, -1.1)];
  });
  assert.ok(alpha.every(a => a > 200), 'production thumbnail clipped the box corners or bow');
});

test('existing ball catalog images stay pixel-identical', async () => {
  await page.waitForFunction(() => window.__ready === true);
  const images = await page.evaluate(() => window.__items
    .filter(item => item.id.startsWith('ball:') && item.id !== 'ball:present')
    .map(item => ({ id: item.id, png: window.__itemImage(item.id) })));
  assert.equal(images.length, 19);
  for (const { id, png } of images) {
    const actual = PNG.sync.read(Buffer.from(png.split(',')[1], 'base64'));
    const expected = PNG.sync.read(readFileSync(new URL(`../../docs/item-images/${itemImageFilename(id).replaceAll('%', '%25')}`, import.meta.url)));
    assert.deepEqual(actual.data, expected.data, `${id}: existing catalog pixels changed`);
  }
});

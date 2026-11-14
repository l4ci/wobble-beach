import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 20000), strictPort: true, hmr: false,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);

test('present fits the ball silhouette and keeps wrapping, ribbon and bow at every rule size and spin', async () => {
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
      const radius = BALL_R0 * factor, size = Math.ceil(radius * 2) + 8;
      const ball = { x: size / 2, y: size / 2, ang, vx: 3, vy: -2, lastHitBy: -1, grounded: false };
      const before = JSON.stringify(ball);
      const render = style => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        drawBall(ctx, ball, radius, null, style);
        return ctx.getImageData(0, 0, size, size).data;
      };
      const actual = render(BALL_STYLES[present.style]), reference = render(BALL_STYLES[0]);
      let escaped = 0, maskDifference = 0, red = 0, gold = 0, bow = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4, [r, g, b, a] = actual.slice(i, i + 4);
        if (a && Math.hypot(x + 0.5 - ball.x, y + 0.5 - ball.y) > radius + 1) escaped++;
        // Compare covered pixels: repeated painting changes edge opacity inside the same circular clip.
        if ((a > 0) !== (reference[i + 3] > 0)) maskDifference++;
        if (a > 200 && r > g * 1.5 && r > b * 1.2) red++;
        if (a > 200 && r > g && g > b * 1.25 && g > 100) {
          gold++;
          // Locate the bow in the rotating ball's frame, above the box lid.
          const localY = -(x + 0.5 - ball.x) * Math.sin(ang) + (y + 0.5 - ball.y) * Math.cos(ang);
          if (localY < -radius * 0.55) bow++;
        }
      }
      result.push({ radius, ang, escaped, maskDifference, red, gold, bow, unchanged: JSON.stringify(ball) === before });
    }
    return result;
  });
  assert.equal(rows.length, 15, 'all rule sizes and spin angles must render');
  for (const row of rows) {
    const label = `radius ${row.radius}, angle ${row.ang}`;
    assert.equal(row.escaped, 0, `${label}: outside collision silhouette`);
    assert.equal(row.maskDifference, 0, `${label}: changed circular silhouette`);
    assert.ok(row.red > 0 && row.gold > 0 && row.bow > 0, `${label}: missing wrapping, ribbon or bow`);
    assert.ok(row.unchanged, `${label}: renderer mutated ball state`);
    console.log(`${label}: escaped=${row.escaped}, mask difference=${row.maskDifference}, red=${row.red}, gold=${row.gold}, bow=${row.bow}`);
  }
});

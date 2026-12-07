import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { assetPort } from './asset-port.mjs';
import pixelmatch from 'pixelmatch';

const server = await createServer({ configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: assetPort('logo-ball'), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
await server.listen();
const browser = await chromium.launch();
after(async () => { await browser.close(); await server.close(); });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-item.html`);
await page.waitForFunction(() => window.__ready === true);

test('logo panels and seams match the menu SVG at game, thumbnail and logo sizes', async () => {
  const renders = await page.evaluate(async () => {
    const { BALL_STYLES, ballThumb } = await import('/src/render/ball-styles.ts');
    const { BALL_PANELS, BALL_DEFS } = await import('/src/ui/components/logo.ts');
    const { ballById, legacyBall } = await import('/src/data/balls.ts');
    const load = async src => { const image = new Image(); image.src = src; await image.decode(); return image; };
    const logo = ballById('ball:logo');
    if (!logo || logo.price !== 0 || legacyBall(14) !== logo.id || !ballThumb(BALL_STYLES[logo.id]).startsWith('data:image/png')) throw new Error('Logo must be free with the preserved renderer thumbnail');
    const result = [];
    for (const radius of [18, 28, 44]) {
      const size = radius * 2 + 8;
      const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
      const actual = make(), expected = make(), g = actual.getContext('2d');
      g.translate(size / 2, size / 2); g.beginPath(); g.arc(0, 0, radius, 0, Math.PI * 2); g.clip();
      BALL_STYLES['ball:logo'].draw(g, radius);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 6 88 88" width="${radius * 2}" height="${radius * 2}"><defs>${BALL_DEFS}</defs>${BALL_PANELS}</svg>`;
      expected.getContext('2d').drawImage(await load('data:image/svg+xml,' + encodeURIComponent(svg)), 4, 4);
      result.push({ radius, size, actual: [...g.getImageData(0, 0, size, size).data], expected: [...expected.getContext('2d').getImageData(0, 0, size, size).data] });
    }
    return result;
  });
  for (const { radius, size, actual, expected } of renders) {
    const changed = pixelmatch(Uint8Array.from(actual), Uint8Array.from(expected), null, size, size, { threshold: 0.1 });
    assert.ok(changed / (size * size) <= 0.001, `radius ${radius}: ${changed} changed pixels`);
  }
});

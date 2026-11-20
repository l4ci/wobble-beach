import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PNG } from 'pngjs';
import { createServer } from 'vite';
import { itemImageFilename, itemImageMarkdownPath } from '../../scripts/item-image-paths.mjs';
import { assetPort } from './asset-port.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const server = await createServer({
  root, configFile: false, logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, entries: [] },
});
let items;
try {
  const { ITEMS } = await server.ssrLoadModule('/src/data/items.ts');
  const { BALL_ITEMS } = await server.ssrLoadModule('/src/data/balls.ts');
  const { COLOR_NAMES, PALETTES } = await server.ssrLoadModule('/src/data/colors.ts');
  items = [...ITEMS, ...COLOR_NAMES.filter(color => PALETTES[color].material === 'snow').map(color => ({ id: `color:${color}`, part: `color:${color}` })), ...BALL_ITEMS.map(ball => ({ ...ball, part: ball.id }))];
}
finally { await server.close(); }

test('filenames are injective and Markdown URLs decode to the actual filenames', () => {
  const ids = [...new Set([...items.map(item => item.id), 'cap:weiß', 'cap%3Aweiß', 'cap/weiß', 'cap(weiß)'])];
  const names = ids.map(itemImageFilename);
  assert.equal(new Set(names).size, ids.length);
  for (const id of ids) {
    assert.equal(decodeURIComponent(basename(itemImageMarkdownPath(id))), itemImageFilename(id));
    assert.equal(decodeURIComponent(itemImageFilename(id).slice(0, -4)), id);
  }
  assert.equal(itemImageFilename('cap:weiß'), 'cap%3Awei%C3%9F.png');
  assert.ok(!itemImageMarkdownPath('cap(weiß)').includes('('));
});

test('committed catalog has exactly one linked PNG per runtime item and ball', () => {
  const files = readdirSync(join(root, 'docs/item-images')).filter(name => name.endsWith('.png')).sort();
  assert.deepEqual(files, items.map(item => itemImageFilename(item.id)).sort());
  const markdown = readFileSync(join(root, 'docs/mechanics/items.md'), 'utf8');
  const links = [...markdown.matchAll(/!\[([^\]]+)\]\(([^)]+)\)/g)];
  assert.deepEqual(links.map(match => match[1]).sort(), items.map(item => item.id).sort());
  let minMargin = Infinity;
  for (const [, id, url] of links) {
    const path = resolve(root, 'docs/mechanics', decodeURIComponent(url));
    assert.equal(path, join(root, 'docs/item-images', itemImageFilename(id)));
    const { width, height, data } = PNG.sync.read(readFileSync(path));
    assert.deepEqual([width, height], [160, 160]);
    let count = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) {
      count++;
      minMargin = Math.min(minMargin, x, y, width - 1 - x, height - 1 - y);
    }
    assert.ok(count > 3000, `${id}: incomplete figure`);
  }
  assert.ok(minMargin > 0, 'a catalog figure touches an image edge');
  console.log(`catalog: ${items.length} items, ${files.length} PNGs, ${links.length} resolved image URLs, 160×160 each, minimum alpha margin ${minMargin}px`);
});

test('CLI renders whole neutral figures, variants and head shapes deterministically', { timeout: 90000 }, () => {
  assert.ok(process.env.ROTA_PORT_BASE || !process.env.ROTA_SLOT, 'workers must supply their allocated port');
  const dir = mkdtempSync(join(tmpdir(), `wobble-item-images-${process.env.ROTA_DB_SUFFIX ?? 'test'}-`));
  const run = (part, output) => {
    const result = spawnSync(process.execPath, ['scripts/asset-item.mjs', part, '--out', output], { cwd: root, encoding: 'utf8', env: { ...process.env, ROTA_PORT_BASE: String(assetPort('item-images')) } });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  };
  try {
    for (const output of ['first', 'second']) for (const part of ['cap', 'sunglasses', 'plain', 'color:Schneemann', 'ball:present']) run(part, join(dir, output));
    const selected = items.filter(item => ['cap', 'sunglasses', 'plain', 'color:Schneemann', 'ball:present'].includes(item.part));
    assert.deepEqual(readdirSync(join(dir, 'first')).sort(), selected.map(item => itemImageFilename(item.id)).sort());
    for (const item of selected) {
      const name = itemImageFilename(item.id);
      const bytes = readFileSync(join(dir, 'first', name));
      assert.deepEqual(bytes, readFileSync(join(dir, 'second', name)), `${item.id}: repeat differs`);
      const { width, height, data } = PNG.sync.read(bytes);
      assert.deepEqual([width, height], [160, 160]);
      let x0 = width, y0 = height, x1 = 0, y1 = 0, count = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); count++;
      }
      assert.ok(count > 3000, `${item.id}: empty or incomplete figure`);
      assert.ok(x0 > 0 && y0 > 0 && x1 < width - 1 && y1 < height - 1, `${item.id}: touches edge`);
      console.log(`${item.id}: ${width}×${height}; alpha bounds ${x0},${y0}–${x1},${y1}; repeat identical`);
    }
    assert.notDeepEqual(readFileSync(join(dir, 'first', itemImageFilename('sunglasses'))), readFileSync(join(dir, 'first', itemImageFilename('sunglasses:weiß'))));
    run('bumps', join(dir, 'first'));
    assert.notDeepEqual(readFileSync(join(dir, 'first', 'plain.png')), readFileSync(join(dir, 'first', 'bumps.png')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

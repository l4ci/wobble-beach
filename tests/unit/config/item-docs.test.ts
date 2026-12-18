import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { COLOR_ITEMS, ITEMS } from '../../../src/data/items';
import { texturedColor } from '../../../src/data/colors';
import { BALL_ITEMS } from '../../../src/data/balls';

const root = fileURLToPath(new URL('../../../', import.meta.url));

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), `wobble-item-docs-${process.env.ROTA_DB_SUFFIX ?? 'test'}-`));
  mkdirSync(join(dir, 'scripts'));
  for (const name of ['gen-docs.mjs', 'item-image-paths.mjs', 'asset-boot.mjs']) {
    if (existsSync(join(root, 'scripts', name))) copyFileSync(join(root, 'scripts', name), join(dir, 'scripts', name));
  }
  copyFileSync(join(root, 'package.json'), join(dir, 'package.json'));
  for (const name of ['src', 'packages', 'node_modules']) symlinkSync(join(root, name), join(dir, name), 'dir');
  return dir;
}

const generate = (dir: string, ...args: string[]) => spawnSync(process.execPath, ['scripts/gen-docs.mjs', ...args], {
  cwd: dir, encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '/no-browser-installed' },
});

it('generates base and variant image links in the catalog rows', () => {
  const dir = fixture();
  try {
    const result = generate(dir);
    expect(result.status, result.stderr).toBe(0);
    const docs = readFileSync(join(dir, 'docs/mechanics/items.md'), 'utf8');
    const cap = docs.split('\n').find(line => line.startsWith('| cap |'))!;
    expect(cap).toContain('![cap](../item-images/cap.png)');
    expect(cap).toContain('![cap:rot](../item-images/cap%253Arot.png)');
    const sunglasses = docs.split('\n').find(line => line.startsWith('| sunglasses |'))!;
    expect(sunglasses).toContain('![sunglasses:weiß](../item-images/sunglasses%253Awei%25C3%259F.png)');
    const present = docs.split('\n').find(line => line.startsWith('| ball:present |'))!;
    expect(present).toContain('| 110 | Shell | christmas |');
    expect(present).toContain('![ball:present](../item-images/ball%253Apresent.png)');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20000);

function imageFixtures(dir: string) {
  mkdirSync(join(dir, 'docs/item-images'), { recursive: true });
  for (const item of [...ITEMS, ...COLOR_ITEMS.filter(c => texturedColor(c.color)), ...BALL_ITEMS]) {
    // Deliberately not valid PNGs: the check promises existence, not pixel freshness.
    writeFileSync(join(dir, 'docs/item-images', `${encodeURIComponent(item.id)}.png`), 'existing image');
  }
}

it('checks complete image fixtures without an available browser', () => {
  const dir = fixture();
  try {
    expect(generate(dir).status).toBe(0);
    imageFixtures(dir);
    const result = generate(dir, '--check');
    expect(result.status, result.stderr).toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20000);

it('reports every missing base, variant, head-shape and ball image even with current Markdown', () => {
  const dir = fixture();
  try {
    expect(generate(dir).status).toBe(0);
    imageFixtures(dir);
    const missing = ['cap', 'sunglasses:weiß', 'plain', 'ball:present'];
    for (const id of missing) rmSync(join(dir, 'docs/item-images', `${encodeURIComponent(id)}.png`));
    const result = generate(dir, '--check');
    expect(result.status, 'missing images must fail the browser-free check').not.toBe(0);
    for (const id of missing) expect(result.stderr).toContain(`Missing item image: ${id} (`);
    expect(result.stderr).not.toContain('out of date');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20000);

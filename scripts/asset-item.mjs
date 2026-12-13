// pnpm asset:item [part-id]: all catalog images, or a part including every variant.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootAssetBrowser } from './asset-boot.mjs';
import { itemImageFilename } from './item-image-paths.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const out = oi < 0 ? 'docs/item-images' : args.splice(oi, 2)[1];
if (!out || args.length > 1 || args[0]?.startsWith('-')) {
  console.error('Usage: pnpm asset:item [part-id] [--out directory]');
  process.exit(2);
}
const outDir = resolve(root, out);
const { browser, origin, close } = await bootAssetBrowser({ root });
try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error(`Page error: ${error.message}`));
  await page.goto(`${origin}/scripts/asset-item.html`);
  await page.waitForFunction(() => window.__ready === true);
  const items = await page.evaluate(() => window.__items);
  const selected = args[0] ? items.filter(item => item.part === args[0]) : items;
  if (!selected.length) throw new Error(`Unknown part: ${args[0]}`);
  mkdirSync(outDir, { recursive: true });
  for (const item of selected) {
    const png = await page.evaluate(id => window.__itemImage(id), item.id);
    writeFileSync(resolve(outDir, itemImageFilename(item.id)), Buffer.from(png.split(',')[1], 'base64'));
  }
  console.log(`${selected.length} item images: ${outDir}`);
} finally {
  await close();
}

// Version 2 (f49bb182a) is the frozen before-price snapshot for #1579, never an active price source.
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const before = new Map(Object.entries(JSON.parse(readFileSync(new URL('./prices-v2.json', import.meta.url), 'utf8')))
  .flatMap(([price, ids]) => ids.map(id => [id, Number(price)])));
const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
try {
  const { saleCatalogue } = await server.ssrLoadModule('/src/profile/shop.ts');
  const { colorTierOf, COLOR_TIER } = await server.ssrLoadModule('/src/data/rarity.ts');
  const { COSMETICS, recordItemIds } = await server.ssrLoadModule('/src/data/cosmetic-records.ts');
  const items = saleCatalogue();
  console.log('| Item | Rarity | Colour tier | Old gold (v2) | New gold (v3) |');
  console.log('|---|---|---:|---:|---:|');
  for (const item of items) {
    if (!before.has(item.id)) throw new Error(`Missing v2 price for ${item.id}`);
    console.log(`| ${item.id} | ${item.rarity ?? 'Gold exception'} | ${colorTierOf(item.id)} | ${before.get(item.id)} | ${item.price} |`);
  }
  const after = new Map(items.map(item => [item.id, item.price]));
  const parts = COSMETICS.filter(record => record.kind === 'part').map(record => recordItemIds(record).filter(id => before.has(id)));
  const inversions = prices => parts.reduce((n, ids) => n + ids.reduce((m, high) => m + ids.filter(low => colorTierOf(high) < colorTierOf(low) && prices.get(high) < prices.get(low)).length, 0), 0);
  const bodies = items.filter(item => item.id.startsWith('color:')).map(item => item.id);
  const lilaRank = prices => 1 + bodies.filter(id => prices.get(id) > prices.get('color:Lila')).length;
  const oldTotal = [...before.values()].reduce((n, p) => n + p, 0);
  const newTotal = items.reduce((n, i) => n + i.price, 0);
  console.log(`\nSold ids: ${before.size} → ${items.length}. Total gold: ${oldTotal} → ${newTotal} (${((newTotal / oldTotal - 1) * 100).toFixed(2)}%).`);
  console.log(`Price endpoints: ${Math.min(...before.values())}–${Math.max(...before.values())} → ${Math.min(...items.map(i => i.price))}–${Math.max(...items.map(i => i.price))} gold.`);
  console.log(`Part colour-ladder inversions: ${inversions(before)} → ${inversions(after)}. Body Lila rank: ${lilaRank(before)} → ${lilaRank(after)}.`);
  console.log('\nColour ladder (1 is highest; base means no named variant):');
  for (const tier of [1, 2, 3, 4, 5]) console.log(`${tier}: ${Object.entries(COLOR_TIER).filter(([, value]) => value === tier).map(([name]) => name).join(', ')}`);
} finally { await server.close(); }

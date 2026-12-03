// Catalogue coverage and repeatable numeric reports; --measure-only captures pre-correction evidence.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const args = process.argv.slice(2), ri = args.indexOf('--report');
const reportFile = ri < 0 ? 'tmp/asset-sheets/catalogue.json' : args[ri + 1];
const bi = args.indexOf('--base-ref'), baseRef = bi < 0 ? null : args[bi + 1];
const assetPaths = new Set(['src/render/skins/parts/hair.ts', 'src/render/skins/parts/headband.ts', 'src/render/skins/parts/piratebelt.ts', 'src/render/skins/eyes.ts']);
const server = await createServer({ plugins: baseRef ? [{ name: 'base-asset-measurement', enforce: 'pre',
  load(id) { const path = relative(process.cwd(), id); if (assetPaths.has(path)) return execFileSync('git', ['show', `${baseRef}:${path}`], { encoding: 'utf8' }); },
}] : [], configFile: false, logLevel: 'error', server: {
  host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 5199), strictPort: true, hmr: false, watch: null,
}, optimizeDeps: { noDiscovery: true, entries: [] } });
let browser, report;
try {
  await server.listen(); browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-sheet.html`);
  await page.waitForFunction(() => window.__ready);
  report = await page.evaluate(async () => {
    const { PARTS } = await import('/src/render/skins/registry.ts');
    const { HEAD_SHAPES } = await import('/src/render/skins/head-shapes.ts');
    const { EYE_STYLES } = await import('/src/render/skins/eyes.ts');
    return Object.keys({ ...PARTS, ...EYE_STYLES, ...HEAD_SHAPES }).map(id => {
      const r = window.__sheet(id);
      return { id, ok: r.ok, error: r.error, box: r.box, metrics: r.metrics, issues: r.issues, warnings: r.warnings, tiles: r.tiles?.length };
    });
  });
  mkdirSync(dirname(reportFile), { recursive: true }); writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ products: report.length, overlays: report.filter(r => r.metrics).length,
    failed: report.filter(r => !r.ok || r.issues.length).map(r => r.id), reportFile }));
  if (!args.includes('--measure-only')) for (const r of report) {
    assert.equal(r.ok, true, `${r.id}: ${r.error}`);
    assert.deepEqual(r.issues, [], `${r.id}: hard quality rule failed`);
  }
} finally { await browser?.close(); await server.close(); }

if (args.includes('--cli')) {
  for (const { id } of report) {
    const out = `tmp/asset-sheets/cli-${process.env.ROTA_DB_SUFFIX ?? 'local'}/${id}.png`;
    const output = execFileSync(process.execPath, ['scripts/asset-sheet.mjs', id, '--out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    assert.match(output, /Prüfung: ok/, `${id}: real CLI must accept warning-only reports`);
  }
  console.log(`CLI: ${report.length}/${report.length} current products exited 0 and wrote PNGs.`);
}

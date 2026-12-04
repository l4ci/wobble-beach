// Kontaktbogen und Passform-Prüfung für ein Teil: `pnpm asset:sheet <teil-id> [--out datei.png]`.
// Zeichnet mit dem echten Spiel-Zeichencode in Chromium (Vite-Dev-Server + Playwright), schreibt ein PNG und
// schreibt auch bei harten Rahmen-/Spiegel-/Farb-/Gesichtsfehlern ein PNG und endet dann mit Exit 1.
// Extrem-Gesichtsüberdeckung und Körperkontakt sind Warnungen.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { writeSheetResult } from './asset-sheet-report.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
const partId = args[0];
if (!partId) { console.error('Aufruf: pnpm asset:sheet <teil-id> [--out datei.png]'); process.exit(2); }
const outFile = resolve(out ?? `tmp/asset-sheets/${partId}.png`);

const server = await createServer({ root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 5199), strictPort: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, entries: [] } });
let code = 0;
const browser = await chromium.launch();
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/scripts/asset-sheet.html`;
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(`Seitenfehler: ${e.message}`); code = 1; });
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const r = await page.evaluate((id) => window.__sheet(id), partId);
  code = Math.max(code, writeSheetResult(r, outFile));
} finally {
  await browser.close();
  await server.close();
}
process.exit(code);

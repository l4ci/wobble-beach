// Kontaktbogen und Passform-Prüfung für ein Teil: `pnpm asset:sheet <teil-id> [--out datei.png]`.
// Zeichnet mit dem echten Spiel-Zeichencode in Chromium (Vite-Dev-Server + Playwright), schreibt ein PNG und
// bricht mit Exit 1 ab, wenn das Teil seinen Slot-Rahmen verlässt, nicht registriert ist oder nichts zeichnet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
const partId = args[0];
if (!partId) { console.error('Aufruf: pnpm asset:sheet <teil-id> [--out datei.png]'); process.exit(2); }
const outFile = resolve(out ?? `tmp/asset-sheets/${partId}.png`);

const server = await createServer({ root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: Number(process.env.ROTA_PORT_BASE ?? 5199), strictPort: false, hmr: false }, optimizeDeps: { noDiscovery: true, entries: [] } });
let code = 0;
const browser = await chromium.launch();
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.config.server.port ?? server.httpServer.address().port}/scripts/asset-sheet.html`;
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(`Seitenfehler: ${e.message}`); code = 1; });
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const r = await page.evaluate((id) => window.__sheet(id), partId);
  if (!r.ok) { console.error(`FEHLER: ${r.error}`); code = 1; }
  else {
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, Buffer.from(r.png.split(',')[1], 'base64'));
    console.log(`Kontaktbogen: ${outFile}`);
    const fmt = (b) => (b ? `x ${b.x0}…${b.x1}, y ${b.y0}…${b.y1}` : 'leer');
    if (r.combinations) {
      console.log(`Kopfform: ${r.combinations.length} Hut-/Haar-Grundteile × 7 Zustände × 2 Blickrichtungen`);
      for (const id of r.combinations) {
        const worst = r.observations.filter(o => o.item === id).sort((a, b) => b.exposedPixels - a.exposedPixels)[0];
        console.log(`${id}: maximal ${worst.exposedPixels} sichtbare Konturpixel gegenüber plain (${worst.state}, ${worst.facing === 1 ? 'rechts' : 'links'})`);
      }
    } else console.log(`Gezeichnet (Anker-px): rechts ${fmt(r.box.rechts)}; links ${fmt(r.box.links)}`);
    if (r.issues.length) {
      for (const i of r.issues) console.error(`PASSFORM ${i.item} (${i.facing === 1 ? 'blickt rechts' : 'blickt links'}): ${i.messages.join('; ')}`);
      console.error('Das Teil verlässt seinen Slot-Rahmen (src/render/skins/fit.ts, SLOT_FRAMES). Teil anpassen, nicht den Rahmen aufweiten.');
      code = 1;
    } else console.log('Passform: ok');
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(code);

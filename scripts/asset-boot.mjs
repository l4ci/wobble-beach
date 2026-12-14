// Shared Vite and Playwright boot for the asset scripts (scripts/) and asset tests (tests/assets/).
// Playwright loads lazily: tests/assets/asset-port.mjs imports the port base from here and also runs under Vitest.
import { createServer } from 'vite';

const DEFAULT_ASSET_PORT = 5199;

/** First asset port: ROTA_PORT_BASE, else 5199. */
export function assetPortBase() {
  return Number(process.env.ROTA_PORT_BASE ?? DEFAULT_ASSET_PORT);
}

const quiet = { configFile: false, logLevel: 'error', optimizeDeps: { noDiscovery: true, entries: [] } };

/** Vite without a listener, for `server.ssrLoadModule` of game source. Close it after use. */
export function createModuleServer({ root, plugins } = {}) {
  return createServer({ ...quiet, root, plugins, appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
}

/**
 * Vite dev server on 127.0.0.1:`port` (strict) plus Chromium.
 * Returns `{ server, browser, origin, close }`; `origin` is `http://127.0.0.1:<port>`, `close` stops both.
 */
export async function bootAssetBrowser({ port = assetPortBase(), root, plugins } = {}) {
  const { chromium } = await import('@playwright/test');
  const server = await createServer({ ...quiet, root, plugins, server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch();
  } catch (error) {
    await server.close();
    throw error;
  }
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  return { server, browser, origin, close: async () => { await browser.close(); await server.close(); } };
}

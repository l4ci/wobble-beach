import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { createLogger, defineConfig, type Logger, type Plugin } from 'vite';
import productionConfig from '../../vite.config';
import { discover } from './discover.ts';
import { scanCandidates } from './scan.ts';

function productionScaffold(): Plugin {
  const scaffold = 'virtual:ui-library-scaffold', fonts = 'virtual:ui-library-fonts.css', found = 'virtual:ui-library-candidates';
  return {
    name: 'ui-library-production-scaffold',
    resolveId: id => id === scaffold || id === fonts || id === found ? `\0${id}` : undefined,
    load(id) {
      if (id === `\0${fonts}`) return readFileSync('tests/visual/fonts/fonts.css', 'utf8').replaceAll('/__fonts__/', '/tests/visual/fonts/');
      if (id === `\0${found}`) return `export default ${JSON.stringify(discover(process.cwd(), scanCandidates))};`;
      if (id !== `\0${scaffold}`) return;
      const html = readFileSync('index.html', 'utf8');
      const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1];
      if (!body) throw new Error('Production index.html has no body scaffold');
      const safe = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replaceAll('%VERSION%', readFileSync('VERSION', 'utf8').trim());
      this.addWatchFile(resolve('index.html'));
      return `export default ${JSON.stringify(safe)};`;
    },
    configureServer(server) {
      // Catalog origin has no API proxy. Resource modules/fonts may load; service routes may not.
      server.middlewares.use((request, response, next) => {
        if (/^\/api(?:\/|\?|$)/.test(request.url ?? '')) { response.writeHead(403); response.end('UI library has no service routes'); return; }
        next();
      });
      // Every preview frame is a new document that imports the whole unbundled module graph; with Vite's
      // `no-cache` each case cost 400–1,700 revalidation round trips to this one Node process, and under gate
      // load cases stayed at "Loading" past 5 s (#1289). Sources do not change during a test run, so the
      // browser may reuse its copies. Pages stay uncached; the maintainer's dev server keeps `no-cache`.
      if (!process.env.UI_LIBRARY_TEST) return;
      server.middlewares.use((request, response, next) => {
        if (/\.html(?:\?|$)/.test(request.url ?? '')) { next(); return; }
        const setHeader = response.setHeader.bind(response);
        response.setHeader = (name, value) => setHeader(name, /^cache-control$/i.test(name) && value === 'no-cache' ? 'max-age=3600' : value);
        next();
      });
    },
    transformIndexHtml(html, context) {
      if (!context.filename.endsWith('frame.html')) return html;
      return html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'none\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; font-src \'self\'; object-src \'none\'; frame-src \'none\'; form-action \'none\'">');
    },
  };
}

/**
 * The suite's server log (#2167): Vite's own output plus every request answered with an error status, aborted before
 * its response or slower than 3 s. It is written into the Playwright output folder, which a failed gate run keeps.
 */
const serverLog = process.env.UI_LIBRARY_SERVER_LOG;
const started = Date.now();
function writeServerLog(line: string): void {
  if (serverLog) appendFileSync(serverLog, `${((Date.now() - started) / 1000).toFixed(2)}s ${stripVTControlCharacters(line)}\n`);
}
function serverLogger(): Logger | undefined {
  if (!serverLog) return undefined;
  mkdirSync(dirname(serverLog), { recursive: true });
  const logger = createLogger();
  for (const level of ['info', 'warn', 'error'] as const) {
    const print = logger[level].bind(logger);
    logger[level] = (message, options) => { writeServerLog(`[${level}] ${message}`); print(message, options); };
  }
  return logger;
}
function requestLog(): Plugin {
  return {
    name: 'ui-library-request-log',
    configureServer(server) {
      if (!serverLog) return;
      server.middlewares.use((request, response, next) => {
        const start = Date.now();
        let finished = false;
        response.on('finish', () => {
          finished = true;
          const ms = Date.now() - start;
          if (response.statusCode >= 400 || ms > 3000) writeServerLog(`${response.statusCode} ${request.method} ${request.url} ${ms} ms`);
        });
        response.on('close', () => { if (!finished) writeServerLog(`aborted ${request.method} ${request.url} after ${Date.now() - start} ms`); });
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  define: productionConfig.define,
  resolve: productionConfig.resolve,
  customLogger: serverLogger(),
  plugins: [requestLog(), productionScaffold()],
  // Test sources stay fixed; watching the repo also walks slot worktrees and can exhaust inotify.
  server: { host: '127.0.0.1', port: Number(process.env.UI_LIBRARY_PORT ?? 57961), strictPort: true, hmr: false, watch: process.env.UI_LIBRARY_TEST ? null : undefined, open: process.env.UI_LIBRARY_TEST ? false : '/tools/ui-library/index.html' },
  build: {
    target: 'es2022', outDir: 'tests/visual/__out__/ui-library/build',
    rollupOptions: { input: { catalog: resolve('tools/ui-library/index.html'), sounds: resolve('tools/ui-library/sounds.html'), frame: resolve('tools/ui-library/frame.html') } },
  },
});

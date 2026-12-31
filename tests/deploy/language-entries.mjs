// Run by `pnpm test:deploy` (gate step `deploy`, also part of `pnpm test:suites`); needs Caddy or Docker.
// Exercises actual built bytes through the repository's production Caddyfile.
// The bytes are served as in the image: a copy of the build with the .br files of scripts/precompress.mjs (#3169).
// Preview upstream is a routing probe; server/test/preview.test.ts tests real preview HTML.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { LANGS } from '../../packages/shared/src/languages.ts';

/** Expected head values straight from the catalogue's meta file (no TS import in this script). */
const metaValue = (lang, key) => {
  const source = readFileSync(`src/i18n/lang/${lang}/meta.ts`, 'utf8');
  const match = new RegExp(`(['"])${key.replace('.', '\\.')}\\1:\\s*(['"])((?:(?!\\2).)*)\\2`).exec(source);
  assert(match, `${lang} meta has ${key}`);
  return match[3];
};
// Without PORT the test takes a free port: a fixed default (it was 20200) is the start of a worker's port block, and
// while that worker ran its own server Caddy could not bind, so the requests below reached the worker's server (#1793).
const freePort = () => new Promise(done => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); }); });
const port = process.env.PORT ? Number(process.env.PORT) : await freePort();
/** One GET without automatic unpacking: the headers and the bytes as sent. */
const wireGet = (to, path, headers) => new Promise((done, fail) => {
  const req = httpRequest({ host: '127.0.0.1', port: to, path, headers }, res => {
    const chunks = [];
    res.on('data', chunk => chunks.push(chunk));
    res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  });
  req.on('error', fail);
  req.end();
});
/** One GET with the path bytes exactly as given (fetch would normalise `\` and `//`), no redirect following. */
const rawGet = (to, path) => new Promise((done, fail) => {
  const req = httpRequest({ host: '127.0.0.1', port: to, path }, res => { res.resume(); res.on('end', () => done({ status: res.statusCode, location: res.headers.location })); });
  req.on('error', fail);
  req.end();
});
assert(Number.isInteger(port) && port > 0, 'Set PORT to an allocated worker port');
// CADDYFILE lets the mutation check (caddyfile-mutation.mjs) run the same assertions against a damaged copy.
const caddyfile = resolve(process.env.CADDYFILE ?? 'deploy/Caddyfile');
const dist = resolve(process.env.LANGUAGE_DIST ?? 'dist');
assert(existsSync(`${dist}/en/index.html`), 'Run pnpm build first');
const native = spawnSync('caddy', ['version'], { stdio: 'ignore' }).status === 0;
if (!native && spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  throw new Error('Caddy runtime unavailable. Install caddy or start Docker, then run PORT=20200 SIGNAL_PORT=20201 node tests/deploy/language-entries.mjs after pnpm build.');
}
// The image packs after `pnpm build` (deploy/Dockerfile.web); the build under test stays as it is.
const root = mkdtempSync(join(tmpdir(), 'wobble-deploy-'));
cpSync(dist, root, { recursive: true });
const packed = spawnSync(process.execPath, ['scripts/precompress.mjs', root], { encoding: 'utf8' });
assert.equal(packed.status, 0, packed.stderr);
let forwarded, forwardedFor;
const api = createServer((req, res) => {
  forwarded = req.url;
  forwardedFor = req.headers['x-forwarded-for'];
  if (req.url === '/missing-probe') { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"not found"}'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
  res.end('<!doctype html><title>preview routing probe</title>');
});
// The upstream takes any free port, so the test needs one allocated port only.
await new Promise(resolve => api.listen(0, '0.0.0.0', resolve));
const apiPort = api.address().port;
const name = `wobble-language-${process.pid}`;
let caddy;
let caddyLog = '';
let dockerStarted = false;
let browser;
try {
  if (native) {
    caddy = spawn('caddy', ['run', '--config', caddyfile, '--adapter', 'caddyfile'], {
      env: { ...process.env, SITE_ADDRESS: `:${port}`, WEB_ROOT: root, API_UPSTREAM: `127.0.0.1:${apiPort}` },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    caddy.stderr.on('data', chunk => { caddyLog += chunk; });
  } else {
    const result = spawnSync('docker', ['run', '--detach', '--rm', '--name', name,
      '-p', `127.0.0.1:${port}:80`, '-e', 'SITE_ADDRESS=:80', '-e', `API_UPSTREAM=host.docker.internal:${apiPort}`,
      '-v', `${caddyfile}:/etc/caddy/Caddyfile:ro`, '-v', `${root}:/srv:ro`, 'caddy:2-alpine'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    dockerStarted = true;
  }
  const origin = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    // Only this test's Caddy counts as ready: another server on the port would answer the probes with its own bytes.
    try { const res = await fetch(origin); if (res.ok && res.headers.get('server') === 'Caddy') { ready = true; break; } } catch { /* startup */ }
    await delay(100);
  }
  assert(ready, `Production Caddy starts successfully on port ${port} (another server on the port fails this too)${caddyLog ? `:\n${caddyLog.split('\n').filter(l => /error/.test(l)).join('\n')}` : ''}`);
  browser = await chromium.launch();
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const lang of LANGS) {
    const redirected = await fetch(`${origin}/${lang}?room=K7QD`, { redirect: 'manual' });
    assert.equal(redirected.status, 308);
    assert.equal(redirected.headers.get('location'), `/${lang}/?room=K7QD`);
    const response = await page.goto(`${origin}/${lang}/?room=K7QD#/settings`);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-cache');
    assert.match(response.headers()['content-security-policy'], /^default-src 'self'; script-src 'self' /);
    assert.match(response.headers()['content-security-policy'], /; frame-ancestors 'none'$/);
    assert.equal(response.headers()['x-frame-options'], 'DENY');
    // response.text inspects delivered bytes; the context cannot repair the head with JavaScript.
    const html = await response.text();
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), `https://wobble-beach.gg/${lang}/`);
    assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), `https://wobble-beach.gg/${lang}/`);
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.equal(await page.locator('meta[property="og:locale"]').getAttribute('content'), metaValue(lang, 'meta.ogLocale'));
    assert.equal(await page.title(), metaValue(lang, 'meta.title'));
    assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), metaValue(lang, 'meta.title'));
    for (const alt of LANGS) {
      assert.equal(await page.locator(`link[hreflang="${alt}"]`).getAttribute('href'), `https://wobble-beach.gg/${alt}/`);
    }
    assert.equal(await page.locator('link[hreflang="x-default"]').getAttribute('href'), 'https://wobble-beach.gg/');
    const assets = [...html.matchAll(/(?:src|href)="(\.\.\/assets\/[^"]+)"/g)].map(m => m[1]);
    assert(assets.length >= 2);
    for (const asset of assets) {
      const res = await fetch(new URL(asset, `${origin}/${lang}/`));
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), asset.endsWith('.js') ? /javascript/ : asset.endsWith('.css') ? /css/ : /^font\//);
      assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    }
    // #2133 AC-2: the index.html spelling is a duplicate URL; one 301 to the directory, query kept.
    const index = await fetch(`${origin}/${lang}/index.html?room=K7QD`, { redirect: 'manual' });
    assert.equal(index.status, 301, `/${lang}/index.html redirects permanently`);
    assert.equal(index.headers.get('location'), `/${lang}/?room=K7QD`);
  }
  for (const [path, directory] of [['/index.html', '/'], ['/impressum/index.html', '/impressum/'], ['/privacy/index.html', '/privacy/']]) {
    const index = await fetch(`${origin}${path}`, { redirect: 'manual' });
    assert.equal(index.status, 301, `${path} redirects permanently`);
    assert.equal(index.headers.get('location'), directory);
  }
  // No open redirect (#2133 review): browsers read `\` as `/` and drop TAB/LF, so a Location that turns into `//host`
  // after that is off-site. Raw requests, because fetch would normalise these paths before sending.
  for (const path of ['/\\evil.com/index.html', '/%5Cevil.com/index.html', '/%5cevil.com/index.html', '/%09/evil.com/index.html',
    '/%0A/evil.com/index.html', '//evil.com/index.html', '/%2F%2Fevil.com/index.html', '/%2F/evil.com/index.html']) {
    const res = await rawGet(port, path);
    const browserReads = (res.location ?? '').replace(/[\t\n\r]/g, '').replace(/\\/g, '/');
    assert(!browserReads.startsWith('//'), `${path} must not redirect off-site: ${res.status} Location ${JSON.stringify(res.location)}`);
    assert(!(res.location ?? '').includes('\\'), `${path} Location has no backslash: ${JSON.stringify(res.location)}`);
  }
  // The API keeps its own paths: no index.html redirect under /api/.
  assert.equal((await fetch(`${origin}/api/x/index.html`, { redirect: 'manual' })).status, 200);
  assert.equal(forwarded, '/x/index.html', '/api/*/index.html reaches the API unchanged');
  assert.equal((await fetch(origin)).headers.get('cache-control'), 'no-cache');
  for (const path of ['/', ...LANGS.map(lang => `/${lang}/`)]) {
    const preview = await fetch(`${origin}${path}?room=K7QD`, { headers: { 'User-Agent': 'Twitterbot' } });
    assert.equal(preview.status, 200);
    assert.match(await preview.text(), /preview routing probe/);
    const routed = new URL(forwarded, origin);
    assert.equal(routed.pathname, '/preview');
    assert.equal(routed.searchParams.get('room'), 'K7QD');
    assert.equal(routed.searchParams.get('path'), path);
    assert.match(preview.headers.get('cache-control'), /(?:^|, )no-store(?:,|$)/);
  }
  // Caddy placeholders are not URL-encoded (#1867): only a well-formed code reaches the API as `room`, so a crafted
  // value cannot add query parameters. Anything else still gets the generic preview, without `room`.
  for (const [query, room] of [['k7qd', 'k7qd'], ['K7QD%26path%3D%2Fevil%26x%3D1', null], ['K7QD%23x', null], ['%20K7QD', null], ['K7QDX', null]]) {
    const preview = await fetch(`${origin}/de/?room=${query}`, { headers: { 'User-Agent': 'Twitterbot' } });
    assert.equal(preview.status, 200, `crafted room ${query} still gets a preview`);
    assert.match(await preview.text(), /preview routing probe/);
    const routed = new URL(forwarded, origin);
    assert.equal(routed.pathname, '/preview');
    assert.deepEqual([...routed.searchParams.keys()].sort(), room ? ['path', 'room'] : ['path'], `crafted room ${query} adds no parameters`);
    assert.equal(routed.searchParams.get('room'), room);
    assert.equal(routed.searchParams.get('path'), '/de/');
  }
  // The edge proxy's X-Forwarded-For must reach the API: it keys the /preview budget on the real client.
  await fetch(`${origin}/de/?room=K7QD`, { headers: { 'User-Agent': 'Twitterbot', 'X-Forwarded-For': '203.0.113.9' } });
  assert.match(forwardedFor, /^203\.0\.113\.9(?:,|$)/, 'preview hop keeps the edge X-Forwarded-For');
  assert.equal((await fetch(`${origin}/unknown`)).status, 404, 'No unbounded SPA fallback');
  const missing = await fetch(`${origin}/unknown`);
  assert.match(await missing.text(), /<title>404 · Wobble Beach<\/title>/, 'Unknown path serves the static 404 page');
  assert.equal(missing.headers.get('cache-control'), 'no-cache');
  assert.match(missing.headers.get('content-type'), /text\/html/);
  assert.equal((await fetch(`${origin}/de/nope`)).status, 404);
  // The API's own 404 passes through untouched: no static 404 page for /api/*.
  const apiMissing = await fetch(`${origin}/api/missing-probe`);
  assert.equal(apiMissing.status, 404);
  assert.match(apiMissing.headers.get('content-type'), /application\/json/);
  assert.equal(await apiMissing.text(), '{"error":"not found"}', 'API 404 is not replaced by the static 404 page');
  // Imprint and privacy (#1378): static pages on stable URLs, opened without JavaScript, under the production CSP.
  for (const [path, lang, title] of [['/impressum/', 'de', 'Impressum'], ['/datenschutz/', 'de', 'Datenschutzerklärung'], ['/imprint/', 'en', 'Imprint'], ['/privacy/', 'en', 'Privacy policy']]) {
    const bare = await fetch(`${origin}${path.slice(0, -1)}`, { redirect: 'manual' });
    assert.equal(bare.status, 308, `${path} without the slash redirects`);
    assert.equal(bare.headers.get('location'), path);
    const legal = await page.goto(`${origin}${path}`);
    assert.equal(legal.status(), 200, path);
    assert.equal(legal.headers()['cache-control'], 'no-cache', `${path} is revalidated, so a corrected legal text shows at once`);
    assert.match(legal.headers()['content-security-policy'], /^default-src 'self'; script-src 'self' /);
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.equal(await page.locator('h1').textContent(), title);
    assert.equal(await page.locator('script').count(), 0, `${path} needs no script`);
  }
  // Home screen app (#3209): worker and manifest are revalidated, the icons live like the other fixed names.
  for (const [path, type] of [['/sw.js', /javascript/], ['/manifest.webmanifest', /^application\/manifest\+json/]]) {
    const res = await fetch(`${origin}${path}`);
    assert.equal(res.status, 200, `${path} is served`);
    assert.match(res.headers.get('content-type'), type);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
  }
  for (const path of ['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png']) {
    const res = await fetch(`${origin}${path}`);
    assert.equal(res.headers.get('content-type'), 'image/png', `${path} is served`);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=86400, must-revalidate');
  }
  // robots.txt and sitemap.xml (#2129): served as files with the static cache header, not as the 404 page.
  const robots = await fetch(`${origin}/robots.txt`);
  assert.equal(robots.status, 200, '/robots.txt is served');
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  assert.equal(robots.headers.get('cache-control'), 'public, max-age=86400, must-revalidate');
  assert.match(await robots.text(), /^Sitemap: https:\/\/wobble-beach\.gg\/sitemap\.xml$/m);
  const sitemap = await fetch(`${origin}/sitemap.xml`);
  assert.equal(sitemap.status, 200, '/sitemap.xml is served');
  assert.match(sitemap.headers.get('content-type'), /xml/);
  assert.equal(sitemap.headers.get('cache-control'), 'public, max-age=86400, must-revalidate');
  const urls = [...(await sitemap.text()).matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
    loc: /<loc>([^<]+)<\/loc>/.exec(body)[1],
    alternates: [...body.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map(m => `${m[1]} ${m[2]}`).sort(),
  }));
  assert.equal(urls.length, 1 + LANGS.length + 4, 'root, every language page and the four legal pages');
  // Every listed URL is a served page whose canonical and hreflang links are exactly the sitemap's.
  for (const { loc, alternates } of urls) {
    const res = await fetch(`${origin}${new URL(loc).pathname}`);
    assert.equal(res.status, 200, loc);
    const head = await res.text();
    assert.equal(/<link rel="canonical" href="([^"]+)">/.exec(head)?.[1], loc, `${loc} canonical`);
    assert.deepEqual([...head.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => `${m[1]} ${m[2]}`).sort(), alternates, `${loc} alternates`);
  }
  // #3169: a browser that accepts Brotli gets the .br file of the build, every other one what it got before.
  const assetNames = readdirSync(`${root}/assets`);
  const firstOf = ext => `/assets/${assetNames.find(name => name.endsWith(ext) && existsSync(`${root}/assets/${name}.br`))}`;
  const immutable = 'public, max-age=31536000, immutable';
  const daily = 'public, max-age=86400, must-revalidate';
  for (const [path, file, cache, status = 200] of [
    ['/', 'index.html', 'no-cache'], ['/de/', 'de/index.html', 'no-cache'], ['/impressum/', 'impressum/index.html', 'no-cache'],
    [firstOf('.js'), firstOf('.js'), immutable], [firstOf('.css'), firstOf('.css'), immutable],
    ['/sitemap.xml', 'sitemap.xml', daily], ['/unknown', '404.html', 'no-cache', 404],
  ]) {
    const source = readFileSync(join(root, file));
    const etags = new Set();
    for (const [accept, encoding, unpack] of [
      ['gzip, deflate, br, zstd', 'br', brotliDecompressSync],
      ['gzip, deflate', 'gzip', gunzipSync],
      ['', undefined, body => body],
    ]) {
      const label = `${path} with Accept-Encoding "${accept}"`;
      const res = await wireGet(port, path, accept ? { 'Accept-Encoding': accept } : {});
      assert.equal(res.status, status, label);
      // The 404 page was never packed on the fly; only its .br file is new.
      const expected = status === 404 && encoding === 'gzip' ? undefined : encoding;
      assert.equal(res.headers['content-encoding'], expected, label);
      assert.deepEqual(expected ? unpack(res.body) : res.body, source, `${label}: the bytes are the built file`);
      if (expected === 'br') assert.deepEqual(res.body, readFileSync(join(root, `${file}.br`)), `${label}: sent from the .br file`);
      assert.match(res.headers.vary ?? '', /Accept-Encoding/, label);
      assert.equal(res.headers['cache-control'], cache, label);
      assert.match(res.headers['content-type'], file.endsWith('.js') ? /javascript/ : file.endsWith('.css') ? /css/ : file.endsWith('.xml') ? /xml/ : /text\/html/, label);
      etags.add(res.headers.etag);
      if (status === 200) {
        const again = await wireGet(port, path, { 'If-None-Match': res.headers.etag, ...(accept ? { 'Accept-Encoding': accept } : {}) });
        assert.equal(again.status, 304, `${label}: revalidation`);
      }
    }
    // The 404 page has two forms only: from the .br file, or as built.
    assert.equal(etags.size, status === 404 ? 2 : 3, `${path}: each encoding has its own ETag`);
  }
  // Fonts and images are packed formats: no .br file, sent as they are.
  const font = assetNames.find(name => name.endsWith('.woff2'));
  const woff = await wireGet(port, `/assets/${font}`, { 'Accept-Encoding': 'br' });
  assert.equal(woff.headers['content-encoding'], undefined, `/assets/${font} is not packed`);
  const image = await wireGet(port, '/og-image.png', { 'Accept-Encoding': 'br' });
  assert.equal(image.headers['content-encoding'], undefined, '/og-image.png is not packed');
  assert(!assetNames.some(name => /\.(woff2|png|webp|ogg|mp3)\.br$/.test(name)), 'no .br file next to fonts, images or audio');
  // The static page in a real browser with scripts: language by path prefix, and the 0 spins on click.
  const live = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce' });
  const nf = await live.newPage();
  for (const [lang, title] of [['de', 'Ball im Aus!'], ['en', 'Ball out of bounds!']]) {
    const res = await nf.goto(`${origin}/${lang}/x`, { waitUntil: 'domcontentloaded' });
    assert.equal(res.status(), 404);
    assert.equal(await nf.locator('html').getAttribute('lang'), lang, 'Path prefix beats browser language');
    assert.deepEqual(await nf.locator('h1:visible').allTextContents(), [title]);
  }
  const ball = nf.locator('.logo-ball');
  await ball.dispatchEvent('pointerdown');
  await nf.waitForFunction(() => /rotate\(/.test(document.querySelector('.logo-ball .spin')?.style.transform ?? ''));
  await live.close();
  console.log(`PASS production Caddy language entries, assets, caching and preview rewrites (${native ? 'native' : 'Docker'})`);
} finally {
  await browser?.close();
  caddy?.kill('SIGTERM');
  if (dockerStarted) spawnSync('docker', ['stop', name], { stdio: 'ignore' });
  await new Promise(resolve => api.close(resolve));
  rmSync(root, { recursive: true, force: true });
}

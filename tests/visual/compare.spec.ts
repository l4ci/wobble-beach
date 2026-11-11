import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { MAX_CLUSTER, diffPng } from './compare';
import { collectErrors } from './errors';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations, type Scenario } from './scenarios';
import { waitForBuildBoot, waitForRealFrames } from './wait-for-state';

const THRESHOLD = 0.001; // measured noise floor is <= 3e-4
const BUILD = '/dist/index.html';
/** Build with the account API origin (`pnpm build:cloud`), for scenarios that show account UI. */
const CLOUD_BUILD = '/dist-cloud/index.html';
const FONTS = ['64px "Luckiest Guy"', '500 16px Fredoka', '600 16px Fredoka', '700 16px Fredoka'];
const FONT_DIR = join(import.meta.dirname, 'fonts');
const DETERMINISM = join(import.meta.dirname, 'determinism.js');
/** Build page URL; `wbdebug=1` is always on so the harness can pin the daytime. */
const buildUrl = (s: Scenario) => `${s.cloud ? CLOUD_BUILD : BUILD}?wbdebug=1${(s.query ?? '').replace(/^\?/, '&')}`;

async function capture(browser: Browser, info: TestInfo, s: Scenario, url: string): Promise<Buffer> {
  const { baseURL, viewport, userAgent, isMobile, hasTouch } = info.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    userAgent,
    isMobile,
    hasTouch,
    deviceScaleFactor: 1,
    timezoneId: 'UTC',
    locale: s.locale ?? 'de-DE',
  });
  try {
    // Google Fonts serves different Fredoka builds for the same request (about 1 in 10), which shifts glyph
    // advances. Serve pinned copies so every run sees the same font files.
    await context.route(/^https:\/\/fonts\.googleapis\.com\/css2/, (route) =>
      route.fulfill({ path: join(FONT_DIR, 'fonts.css'), contentType: 'text/css', headers: { 'access-control-allow-origin': '*' } }));
    await context.route('**/__fonts__/*', (route) =>
      route.fulfill({ path: join(FONT_DIR, basename(new URL(route.request().url()).pathname)), contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' } }));
    await context.route(/^https:\/\/fonts\.gstatic\.com\//, (route) => route.abort());
    // A guest without a session: every API call answers like a signed-out account (no network, no flake).
    if (s.cloud) await context.route('**/api/**', (route) => s.signedIn && new URL(route.request().url()).pathname === '/api/account'
      ? route.fulfill({ json: { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } })
      : route.fulfill({ status: 401, json: {} }));
    await s.routes?.(context);
    const page: Page = await context.newPage();
    const errors = collectErrors(page);
    await page.addInitScript((preset) => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS[s.preset]);
    await page.addInitScript({ path: DETERMINISM });
    await page.goto(url);
    // Async storage boot must finish before the frozen clock advances.
    await waitForBuildBoot(page, info.timeout);
    await page.evaluate((d) => window.__wbDebug!.pinDaytime(d), s.daytime ?? 'noon');
    await page.evaluate((season) => window.__wbDebug!.pinSeason(season), s.season ?? null);
    await page.evaluate(() => window.__tick(5));
    await s.run(page);
    // CSS animations (.fly etc.) must not depend on wall-clock time
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await page.evaluate(async (fonts) => {
      await document.fonts.ready;
      await Promise.all(fonts.map((f) => document.fonts.load(f).catch(() => {})));
      for (const f of fonts) if (!document.fonts.check(f)) throw new Error(`font not loaded: ${f}`);
      (document.activeElement as HTMLElement | null)?.blur();
    }, FONTS);
    await finishAnimations(page); // so text is rasterised at its final position
    await waitForRealFrames(page, 3); // real frames, not time: let the compositor rasterise the final state
    // The browser logs the guest's expected 401 replies as resource errors; nothing else is tolerated.
    const guestReply = (e: string) => !!s.cloud && /^console\.error: Failed to load resource: .* (401 \(Unauthorized\)|503 \(Service Unavailable\))$/.test(e);
    expect(errors.filter(e => !guestReply(e)), `${s.name} ${url}`).toEqual([]);
    return await page.screenshot({ fullPage: false, animations: 'allow', caret: 'hide' });
  } finally {
    await context.close();
  }
}

const REFS = join(import.meta.dirname, '__refs__');

for (const s of SCENARIOS) {
  test(`${s.name} @${s.viewport}`, async ({ browser }, info) => {
    const dir = info.outputPath('pixels');
    await mkdir(dir, { recursive: true });
    const build = await capture(browser, info, s, buildUrl(s));
    const refPath = join(REFS, `${s.name}-${info.project.name}.png`);
    if (process.env.UPDATE_REFS) {
      await mkdir(REFS, { recursive: true });
      await writeFile(refPath, build);
      console.log(`updated ref ${refPath}`);
      return;
    }
    let expected: Buffer;
    try {
      expected = await readFile(refPath);
    } catch {
      throw new Error(`missing ref ${refPath}; run pnpm test:visual:refs`);
    }
    await writeFile(join(dir, 'ref.png'), expected);
    await writeFile(join(dir, 'build.png'), build);
    const { ratio, cluster, diff } = await diffPng(expected, build);
    await writeFile(join(dir, 'diff.png'), diff);
    console.log(`${s.name}: ratio ${ratio.toFixed(6)} cluster ${cluster.size} at ${cluster.x},${cluster.y}`);
    expect(ratio).toBeLessThanOrEqual(THRESHOLD);
    expect(cluster.size, `${s.name}: ${cluster.size} connected changed pixels at ${cluster.x},${cluster.y} (limit ${MAX_CLUSTER})`).toBeLessThanOrEqual(MAX_CLUSTER);
  });
}

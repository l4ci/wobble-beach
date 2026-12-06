import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { collectErrors } from './errors';
import { PRESETS } from './presets';
import type { Scenario } from './scenarios';
import { bootPage } from './boot-page';

const BUILD = '/dist/index.html';
/** Build with the account API origin (`pnpm build:cloud`), for scenarios that show account UI. */
const CLOUD_BUILD = '/dist-cloud/index.html';
/** Build page URL; `wbdebug=1` is always on so the harness can pin the daytime. */
export const buildUrl = (s: Scenario) => `${s.cloud ? CLOUD_BUILD : BUILD}?wbdebug=1${(s.query ?? '').replace(/^\?/, '&')}`;

/**
 * One scenario's page, set up once and shared by the pixel compare and the control-size walk:
 * fresh context with the project's device, guest API routes, preset and determinism scripts,
 * boot, pinned daytime and season, then the scenario's own `run`. The caller closes `context`. `override` opens it at another
 * viewport (no resize after boot) or with another preset.
 */
export async function openScenario(browser: Browser, info: TestInfo, s: Scenario, url: string, override: { viewport?: { width: number; height: number }; preset?: Record<string, string> } = {}): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const { baseURL, userAgent, isMobile, hasTouch } = info.project.use;
  const viewport = override.viewport ?? info.project.use.viewport;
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
    // A guest without a session: every API call answers like a signed-out account (no network, no flake).
    if (s.cloud) await context.route('**/api/**', (route) => s.signedIn && new URL(route.request().url()).pathname === '/api/account'
      ? route.fulfill({ json: { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } })
      : route.fulfill({ status: 401, json: {} }));
    await s.routes?.(context);
    const page = await context.newPage();
    const errors = collectErrors(page);
    await bootPage(page, {
      url,
      preset: override.preset ?? PRESETS[s.preset],
      clock: 'deterministic',
      timeout: info.timeout,
      pins: { daytime: s.daytime ?? 'noon', season: s.season ?? null, ticks: 5 },
    });
    await s.run(page);
    return { context, page, errors };
  } catch (e) {
    await context.close();
    throw e;
  }
}

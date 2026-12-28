import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { isGameError } from '../support/page-errors';

// The enforced policy of the edge snippet, exactly as production sends it.
const CSP = /Content-Security-Policy\s+"([^"]+)"/.exec(readFileSync('deploy/caddy/wobble-beach.fun.caddy', 'utf8'))![1];

for (const build of ['dist', 'dist-cloud'] as const) {
  test(`${build} loads its start screen and fonts under the enforced CSP @desktop`, async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });
    page.on('pageerror', (e) => { if (isGameError(e)) violations.push(`pageerror: ${e.message}`); });
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective}: ${e.blockedURI}`);
      });
    });
    // Same bytes as the harness server, plus the production header.
    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': CSP } });
    });

    await page.goto(`/${build}/index.html`);
    await page.waitForSelector('#m-step1:not([hidden]), #m-onboard:not([hidden])', { timeout: 20_000 });
    const loaded = await page.evaluate(async () => {
      await Promise.allSettled(['500 16px Fredoka', '700 16px Fredoka', '400 16px "Luckiest Guy"'].map((f) => document.fonts.load(f)));
      await document.fonts.ready.catch(() => undefined);
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''));
    });

    // Violations first: they name the blocked URL; a blocked font would only show as a missing face.
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
    expect(violations).toEqual([]);
    expect(loaded).toEqual(expect.arrayContaining(['Fredoka', 'Luckiest Guy']));
  });
}

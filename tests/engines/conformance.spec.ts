import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import * as canonical from '../../src/profile/canonical-match';
import { collectErrors } from '../support/page-errors';
import { observe, type ConformanceFixture } from '../fixtures/conformance/conformance';

// The conformance fixtures of the canonical match boundary (#1078) in the browser engines: the production build of the sim and the
// reward rules must reproduce what Node (and so the server) records, tick for tick and gold for gold.
const HARNESS = '/tests/visual/__out__/engines/index.html';
const { fixtures } = JSON.parse(readFileSync(new URL('../fixtures/conformance/matches.json', import.meta.url), 'utf8')) as { fixtures: ConformanceFixture[] };

test('there are conformance fixtures to check', () => {
  expect(fixtures.length).toBeGreaterThan(0);
});

for (const fx of fixtures) {
  test(`conformance ${fx.name}: end state and rewards equal Node and the recording`, async ({ page, browserName }) => {
    const node = observe(canonical, fx);
    expect(node).toEqual(fx.expected);
    const errors = collectErrors(page);
    await page.goto(HARNESS);
    await page.waitForFunction(() => typeof window.__wbConformance === 'function');
    const browser = await page.evaluate(f => window.__wbConformance(f), fx);
    console.log(`conformance ${fx.name} ${browserName} ${browser.checksum} node ${node.checksum}`);
    expect(errors).toEqual([]);
    expect(browser).toEqual(node);
  });
}

test('the browser build refuses a fixture of another version', async ({ page }) => {
  await page.goto(HARNESS);
  await page.waitForFunction(() => typeof window.__wbConformance === 'function');
  const fx = { ...fixtures[0]!, version: 'sim-0.economy-0' };
  await expect(page.evaluate(f => window.__wbConformance(f), fx)).rejects.toThrow(/recorded for sim-0\.economy-0, the boundary is/);
});

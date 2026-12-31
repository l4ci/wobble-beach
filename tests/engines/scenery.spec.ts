import { expect, test } from '@playwright/test';
import { sceneryChecksum, type SceneryEnv } from '../../src/fx/scenery-plan';
import { collectErrors } from '../support/page-errors';

const HARNESS = '/tests/visual/__out__/engines/index.html';
const hex = (n: number) => `0x${n.toString(16).padStart(8, '0')}`;
const ENVS: [string, SceneryEnv][] = [
  ['day', { night: false, seasons: [] }],
  ['night', { night: true, seasons: [] }],
  ['night, halloween', { night: true, seasons: ['halloween'] }],
];

for (const seed of [1, 279, 123456]) {
  for (const [label, env] of ENVS) {
    test(`scenery plan, seed ${seed}, ${label}: the first 200 entries checksum like Node`, async ({ page, browserName }) => {
      const node = sceneryChecksum(seed, env, 200);
      const errors = collectErrors(page);
      await page.goto(HARNESS);
      await page.waitForFunction(() => typeof window.__wbSceneryChecksum === 'function');
      const browser = await page.evaluate(([s, e]) => window.__wbSceneryChecksum(s as number, e as SceneryEnv, 200), [seed, env] as const);
      expect(errors).toEqual([]);
      expect(hex(browser), `scenery checksum ${browserName} ${hex(browser)} !== node ${hex(node)}`).toBe(hex(node));
    });
  }
}

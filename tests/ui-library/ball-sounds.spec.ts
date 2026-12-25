import { expect, test, type Page } from '@playwright/test';

type Measure = typeof import('./measure-ball-sounds');
declare global { interface Window { ballSounds: Pick<Measure, 'loudness' | 'highestPeak'> } }

/** Loudness in LUFS of the preview the maintainer approved by ear (#2875, `measured.json`). */
const APPROVED = { hitSoft: -39.7, hitNormal: -35.5, hitHard: -30.4, smash: -29.6, net: -35.4, wall: -31.5, sand: -38.5, jump: -46.5, land: -44.5 };

async function openMeasure(page: Page): Promise<void> {
  await page.goto('/tools/ui-library/sounds.html');
  await expect(page.locator('#recordings-status')).toHaveText('Recordings: 7 of 7');
  await page.addScriptTag({ type: 'module', url: '/tests/ui-library/measure-ball-sounds.ts' });
  await page.waitForFunction(() => 'ballSounds' in window);
}

test('each ball and player sound is as loud as in the approved preview (#2877)', async ({ page }) => {
  await openMeasure(page);
  const measured: Record<string, number> = {};
  for (const name of Object.keys(APPROVED)) measured[name] = Number((await page.evaluate(n => window.ballSounds.loudness(n), name)).toFixed(1));
  console.info('loudness (LUFS)', JSON.stringify(measured));
  for (const [name, value] of Object.entries(APPROVED)) expect(Math.abs(measured[name]! - value), name).toBeLessThanOrEqual(1);
});

test('a full-speed smash, a net touch and a landing in one tick do not clip (#2877)', async ({ page }) => {
  await openMeasure(page);
  const peak = await page.evaluate(() => window.ballSounds.highestPeak('together', 300));
  const smash = await page.evaluate(() => window.ballSounds.highestPeak('smashHard', 300));
  console.info('highest peak of 300: together', peak.toFixed(3), 'smash alone', smash.toFixed(3));
  expect(peak).toBeLessThan(1);
  expect(smash).toBeLessThan(0.9);   // no single sound reaches the limit, so the approved mix passes unchanged
});

import { expect, test, type Page } from '@playwright/test';

type Measure = typeof import('./measure-ball-sounds');
declare global { interface Window { ballSounds: Pick<Measure, 'loudness' | 'highestPeak'> } }

/** Loudness in LUFS of the preview the maintainer approved by ear (#2875, `measured.json`). */
const APPROVED = { hitSoft: -39.7, hitNormal: -35.5, hitHard: -30.4, smash: -29.6, net: -35.4, wall: -31.5, sand: -38.5, jump: -46.5, land: -44.5,
  countdown: -43.6, serve: -38.1, point: -22.3, setEnd: -22.4, matchWon: -22.4, matchLost: -22.4,
  crowdPoint: -39.5, crowdPointBig: -37.5, crowdWon: -35.9, crowdWonBig: -34.2, crowdLost: -40.5, crowdMatchPoint: -41.5,
  tap: -51.1, tab: -52.2, open: -47.5, close: -49.8, equip: -48.7, purchase: -45.9, error: -47.4, gold: -43.5, levelUp: -37.7 };

async function openMeasure(page: Page): Promise<void> {
  await page.goto('/tools/ui-library/sounds.html');
  await expect(page.locator('#recordings-status')).toHaveText('Recordings: 24 of 24');
  await page.addScriptTag({ type: 'module', url: '/tests/ui-library/measure-ball-sounds.ts' });
  await page.waitForFunction(() => 'ballSounds' in window);
}

test('each recorded sound is as loud as in the approved preview (#2877, #2878, #2879)', async ({ page }) => {
  await openMeasure(page);
  const measured: Record<string, number> = {};
  for (const name of Object.keys(APPROVED)) measured[name] = Number((await page.evaluate(n => window.ballSounds.loudness(n), name)).toFixed(1));
  console.info('loudness (LUFS)', JSON.stringify(measured));
  for (const [name, value] of Object.entries(APPROVED)) expect(Math.abs(measured[name]! - value), name).toBeLessThanOrEqual(1);
  // A hit during a cheer stays as far above the crowd as in the preview.
  for (const cheer of ['crowdPoint', 'crowdPointBig'] as const) expect(Math.abs((measured['hitNormal']! - measured[cheer]!) - (APPROVED.hitNormal - APPROVED[cheer])), cheer).toBeLessThanOrEqual(1);
  for (const cheer of ['crowdPoint', 'crowdPointBig', 'crowdLost', 'crowdMatchPoint'] as const) expect(measured['hitNormal']! - measured[cheer]!, cheer).toBeGreaterThan(1);
});

test('a bigger reward is louder: the recorded gold and level-up keep their place between the others (#2879)', async ({ page }) => {
  await openMeasure(page);
  const measured: number[] = [];
  for (const name of ['gold', 'quest', 'levelUp', 'item', 'tournament']) measured.push(Number((await page.evaluate(n => window.ballSounds.loudness(n), name)).toFixed(1)));
  console.info('rewards, small to big (LUFS)', JSON.stringify(measured));
  expect(measured).toEqual([...measured].sort((a, b) => a - b));
});

test('a full-speed smash, a net touch and a landing in one tick do not clip (#2877)', async ({ page }) => {
  await openMeasure(page);
  const peak = await page.evaluate(() => window.ballSounds.highestPeak('together', 300));
  const smash = await page.evaluate(() => window.ballSounds.highestPeak('smashHard', 300));
  const won = await page.evaluate(() => window.ballSounds.highestPeak('wonAtOnce', 60));
  console.info('highest peak: together', peak.toFixed(3), 'smash alone', smash.toFixed(3), 'match won by a smash, big crowd', won.toFixed(3));
  expect(won).toBeLessThan(1);
  expect(peak).toBeLessThan(1);
  expect(smash).toBeLessThan(0.9);   // no single sound reaches the limit, so the approved mix passes unchanged
});

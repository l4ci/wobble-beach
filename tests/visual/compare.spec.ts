import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { MAX_CLUSTER, THRESHOLD, classify, diffPng } from './compare';
import { checkControlSizes } from './control-size-lib';
import { SCENARIOS, finishAnimations, type Scenario } from './scenarios';
import { buildUrl, openScenario } from './scenario-page';
import { waitForRealFrames } from './wait-for-state';

const FONTS = ['64px "Luckiest Guy"', '500 16px Fredoka', '600 16px Fredoka', '700 16px Fredoka'];

/** Settle the page and take the screenshot the pixel compare uses. */
async function screenshot(page: Page, errors: string[], s: Scenario, url: string): Promise<Buffer> {
  // CSS animations (.fly etc.) must not depend on wall-clock time
  const noMotion = await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.evaluate(async (fonts) => {
    await document.fonts.ready;
    await Promise.all(fonts.map((f) => document.fonts.load(f).catch(() => {})));
    for (const f of fonts) if (!document.fonts.check(f)) throw new Error(`font not loaded: ${f}`);
    // Flags are files fetched when shown (#1878), no longer data URLs: draw them before the capture.
    await Promise.all([...document.images].map(img => img.complete ? undefined : img.decode().catch(() => undefined)));
    (document.activeElement as HTMLElement | null)?.blur();
  }, FONTS);
  await finishAnimations(page); // so text is rasterised at its final position
  await waitForRealFrames(page, 3); // real frames, not time: let the compositor rasterise the final state
  // The browser logs the guest's expected 401 replies as resource errors; nothing else is tolerated.
  const guestReply = (e: string) => !!s.cloud && /^console\.error: Failed to load resource: .* (401 \(Unauthorized\)|503 \(Service Unavailable\))$/.test(e);
  expect(errors.filter(e => !guestReply(e)), `${s.name} ${url}`).toEqual([]);
  const shot = s.crop
    ? await page.locator(s.crop).first().screenshot({ animations: 'allow', caret: 'hide' })
    : await page.screenshot({ fullPage: false, animations: 'allow', caret: 'hide' });
  // Give the page its real motion back: the control-size walk that follows waits for panel exits to end.
  await noMotion.evaluate(el => (el as HTMLElement).remove());
  return shot;
}

const REFS = join(import.meta.dirname, '__refs__');

async function comparePixels(info: TestInfo, s: Scenario, build: Buffer): Promise<void> {
  const dir = info.outputPath('pixels');
  await mkdir(dir, { recursive: true });
  const refPath = join(REFS, `${s.sameAs ?? s.name}-${info.project.name}.png`);
  if (process.env.UPDATE_REFS) {
    if (s.sameAs) return; // owns no ref: its target's file is what it is compared against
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
  console.log(`${s.name} @${info.project.name}: ratio ${ratio.toFixed(6)} cluster ${cluster.size} at ${cluster.x},${cluster.y}`);
  expect(ratio).toBeLessThanOrEqual(THRESHOLD);
  expect(cluster.size, `${s.name}: ${cluster.size} connected changed pixels at ${cluster.x},${cluster.y} (limit ${MAX_CLUSTER})`).toBeLessThanOrEqual(MAX_CLUSTER);
  if (classify(ratio, cluster.size) === 'drift') {
    // Machine-readable, parsed by scripts/gate-lib.mjs (parseDrift): `DRIFT <scenario> @<project> ratio R cluster N at X,Y`.
    console.log(`DRIFT ${s.name} @${info.project.name} ratio ${ratio.toFixed(6)} cluster ${cluster.size} at ${cluster.x},${cluster.y}`);
    info.annotations.push({ type: 'drift', description: `cluster ${cluster.size} at ${cluster.x},${cluster.y}, ratio ${ratio.toFixed(6)}; renew the reference in the round-end batch` });
  }
}

/**
 * One page load per scenario and project. Two named checks run on it, in this order: the pixel compare, then
 * (chromium only) the control-size walk of control-size-lib.ts, which lays stages flat and resizes the
 * viewport and so must come after the screenshot. Both always run; a failure names its step, so a pixel
 * failure and a control-size failure stay apart. Layout is engine independent: webkit skips the walk.
 */
for (const s of SCENARIOS) {
  if (s.sameAs) {
    const target = SCENARIOS.find(t => t.name === s.sameAs);
    if (!target) throw new Error(`${s.name}: sameAs '${s.sameAs}' is not a scenario`);
    if (target.sameAs) throw new Error(`${s.name}: sameAs '${s.sameAs}' is itself sameAs; point at the scenario that owns the ref`);
    if (target.viewport !== s.viewport) throw new Error(`${s.name}: sameAs '${s.sameAs}' runs in another viewport project`);
  }
  test(`${s.name} @${s.viewport}`, async ({ browser }, info) => {
    test.skip(!!s.chromiumOnly && info.project.name.startsWith('webkit'), 'requires Chromium CDP or bot-match performance');
    const url = buildUrl(s);
    const { context, page, errors } = await openScenario(browser, info, s, url);
    const failures: { step: string; error: unknown }[] = [];
    const run = async (step: string, body: () => Promise<void>) => {
      try { await test.step(step, body); } catch (error) { failures.push({ step, error }); }
    };
    try {
      await run('pixel compare', async () => comparePixels(info, s, await screenshot(page, errors, s, url)));
      if (!s.crop && !info.project.name.startsWith('webkit')) await run('control sizes', () => checkControlSizes(page, s, info));
    } finally {
      await context.close();
    }
    if (failures.length) throw new Error(failures.map(f => `[${f.step}] ${f.error instanceof Error ? f.error.message : String(f.error)}`).join('\n\n'));
  });
}

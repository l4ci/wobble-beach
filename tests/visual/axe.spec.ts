import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { PRESETS } from './presets';
import { SCENARIOS } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

// Automated accessibility scan (#796) of the screens the scenarios already reach. Nothing is compared pixel by pixel.
const BUILD = '/dist/index.html';

/** Scenario names (see scenarios.ts) that open the screens the scan covers. */
const SCREENS = ['onboarding', 'main-menu', 'settings', 'inventory-balls', 'pause', 'game-over'] as const;

/**
 * WCAG 2 A and AA only; newer and best-practice rules are out of scope for this scan.
 * Note: axe reports `color-contrast` as "incomplete" (needs review) for most controls, because their `::after` hit areas count as
 * pseudo content, so this scan does not prove contrast. tests/visual/contrast.spec.ts computes the ratios of the colours (#834).
 */
const TAGS = ['wcag2a', 'wcag2aa'];

/** Elements the scan skips, one list for every screen. */
const EXCLUDED = [
  // The match canvas is a bitmap with role=img and an aria-label (#831). Its pixels carry the game; HUD contrast in src/render is a separate audit.
  'canvas#c',
];

/**
 * Rules that report on a screen and are not violations to fix, one entry per screen with the reason. A rule that fails
 * today and is only deferred needs a line naming its follow-up issue; there is none at the moment.
 */
const DISABLED_RULES: Partial<Record<(typeof SCREENS)[number], Record<string, string>>> = {
  'game-over': {
    'meta-viewport': 'The page locks zoom on purpose while the match canvas is the surface (#837); the menu screens allow it (a11y-markup.spec.ts).',
  },
};

type Screen = (typeof SCREENS)[number];

/** Opens the screen the way its scenario does. */
async function openScreen(page: Page, info: TestInfo, name: Screen): Promise<void> {
  const s = SCENARIOS.find(x => x.name === name);
  if (!s) throw new Error(`no scenario named ${name}`);
  await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS[s.preset]);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto(`${BUILD}?wbdebug=1${(s.query ?? '').replace(/^\?/, '&')}`);
  await waitForBuildBoot(page, info.timeout);
  await page.evaluate(d => window.__wbDebug!.pinDaytime(d), s.daytime ?? 'noon');
  await page.evaluate(() => window.__tick(5));
  await s.run(page);
}

/** Runs the scan on the open screen and returns its violations as rule and node selectors. */
async function scan(page: Page, name: Screen): Promise<{ rule: string; nodes: string[] }[]> {
  let builder = new AxeBuilder({ page }).withTags(TAGS).disableRules(Object.keys(DISABLED_RULES[name] ?? {}));
  for (const selector of EXCLUDED) builder = builder.exclude(selector);
  // Panel and board entrances run on the real clock, which the harness clock does not hold (#1463): end every finite animation
  // so the scan reads the settled screen. Infinite animations keep running; finish() would throw on them.
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); });
  // The harness freezes timers (determinism.js) and axe waits on them, so advance the fake clock while it runs.
  const pump = setInterval(() => { void page.evaluate(() => window.__tick(1)).catch(() => {}); }, 25);
  const { violations } = await builder.analyze().finally(() => clearInterval(pump));
  return violations.map(v => ({ rule: v.id, nodes: v.nodes.map(n => n.target.join(' ')) }));
}

for (const name of SCREENS) {
  test(`axe: ${name} has no WCAG 2 A/AA violations @desktop`, async ({ page }, info) => {
    await openScreen(page, info, name);
    expect(await scan(page, name), name).toEqual([]);
  });
}

// #1463: the board's entrance fades its opacity on the real clock, which the harness clock does not hold. A scan that started
// early in the fade read the pause buttons at part opacity and reported color-contrast. Hold the fade near its start: the scan
// must still read the settled board.
test('axe: pause scan reads the settled board, not its entrance @desktop', async ({ page }, info) => {
  await openScreen(page, info, 'pause');
  const held = await page.evaluate(() => {
    const anims = document.querySelector('#m-pause .board')!.getAnimations();
    for (const a of anims) { a.pause(); a.currentTime = 40; }
    return anims.length;
  });
  expect(held, 'the pause board opens with an entrance animation').toBeGreaterThan(0);
  expect(await scan(page, 'pause'), 'pause').toEqual([]);
});

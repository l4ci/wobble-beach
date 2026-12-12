import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { reachGameOver } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

type PadWindow = Window & { skipPad: { buttons: { pressed: boolean; value: number }[] } };

/** The harness clock is frozen: the result board's reward animations stay at their start until something finishes them. */
async function boot(page: Page, info: { timeout: number }, holdPadButton?: number): Promise<void> {
  await seedPage(page, { preset: PRESETS.twoProfiles, clock: 'deterministic' }, () => {
    const pad = { index: 0, mapping: 'standard', connected: true, timestamp: 0, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.assign(window, { skipPad: pad });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, info.timeout);
  if (holdPadButton !== undefined) await setPad(page, holdPadButton, true);   // held through the rally into the board
  await reachGameOver(page);
}

const setPad = (page: Page, button: number, pressed: boolean) => page.evaluate(({ button, pressed }) => {
  const b = (window as unknown as PadWindow).skipPad.buttons[button]!;
  b.pressed = pressed; b.value = pressed ? 1 : 0;
  window.__tick(2);
}, { button, pressed });

/** Per reward animation of the board: done, and where it would stand after the full run. */
const rewardState = (page: Page) => page.evaluate(() => {
  const awards = document.querySelector('#gameover .awards')!;
  const animations = awards.getAnimations({ subtree: true });
  return {
    count: animations.length,
    unfinished: animations.filter(a => a.playState !== 'finished' || a.effect?.getComputedTiming().progress !== 1).length,
    // `fill: both` holds the last keyframe: the bar's computed width matches the end width written into the card.
    bars: [...awards.querySelectorAll<HTMLElement>('.xpbar i')].map(i => ({ end: i.style.width, now: `${Math.round(parseFloat(getComputedStyle(i).width) / parseFloat(getComputedStyle(i.parentElement!).width) * 1000) / 10}%` })),
    lines: [...awards.querySelectorAll('.awline')].map(l => l.className),
  };
});

async function expectSkipped(page: Page, before: Awaited<ReturnType<typeof rewardState>>): Promise<void> {
  const after = await rewardState(page);
  console.log(`AC-4 animations ${after.count}, unfinished before ${before.unfinished}, after ${after.unfinished}; bars ${JSON.stringify(after.bars)}`);
  expect(after.unfinished).toBe(0);
  for (const bar of after.bars) expect(parseFloat(bar.now)).toBeCloseTo(parseFloat(bar.end), 0);
  expect(after.lines).toEqual(before.lines);   // the rewards and level-up lines still show
}

test.describe('#2300 AC-4: a press skips the XP bar', () => {
  test('a key press jumps the bar to its end and still reaches the focused button @desktop', async ({ page }, info) => {
    await boot(page, info);
    const before = await rewardState(page);
    expect(before.count).toBeGreaterThan(0);
    expect(before.unfinished).toBe(before.count);
    const exit = page.locator('#go-exit');
    await exit.focus();
    await page.keyboard.press('Tab');                  // a key the board answers with a focus move
    await expectSkipped(page, before);
    await expect(exit).not.toBeFocused();              // the press kept its own job
  });

  test('a pointer press jumps the bar to its end and still activates the button under it @desktop', async ({ page }, info) => {
    await boot(page, info);
    const before = await rewardState(page);
    expect(before.unfinished).toBeGreaterThan(0);
    await page.locator('#gameover .awards').click({ position: { x: 4, y: 4 } });   // a press on the board, no button
    await expectSkipped(page, before);
    await page.locator('#go-exit').click();
    await page.evaluate(() => window.__tick(5));        // the frozen clock: let the exit run its frames
    await expect(page.locator('#gameover')).toBeHidden();
  });

  test('a button press on the board activates the button and skips in the same press @desktop', async ({ page }, info) => {
    await boot(page, info);
    const before = await rewardState(page);
    expect(before.unfinished).toBeGreaterThan(0);
    await page.locator('#go-exit').click();
    await page.evaluate(() => window.__tick(5));        // the frozen clock: let the exit run its frames
    await expect(page.locator('#gameover')).toBeHidden();
    expect((await rewardState(page)).unfinished).toBe(0);
  });

  test('a gamepad press jumps the bar to its end @desktop', async ({ page }, info) => {
    await boot(page, info);
    const before = await rewardState(page);
    expect(before.unfinished).toBeGreaterThan(0);
    await page.evaluate(() => {
      const pad = (window as unknown as PadWindow).skipPad;
      pad.buttons[0]!.pressed = true; pad.buttons[0]!.value = 1;
      window.__tick(2);
      pad.buttons[0]!.pressed = false; pad.buttons[0]!.value = 0;
      window.__tick(2);
    });
    await expectSkipped(page, before);
  });

  // Review of #2358: a key or a pad button held since the rally must not skip the bar the moment the board appears.
  test('a held key does not skip; a new press does @desktop', async ({ page }, info) => {
    await boot(page, info);
    const before = await rewardState(page);
    await page.evaluate(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', repeat: true, bubbles: true })); });
    expect((await rewardState(page)).unfinished).toBe(before.unfinished);
    await page.keyboard.press('Tab');
    await expectSkipped(page, before);
  });

  test('a pad button held since the rally does not skip; a new press does @desktop', async ({ page }, info) => {
    await boot(page, info, 3);                         // Y: no menu button, so holding it through the menu clicks does nothing there
    const before = await rewardState(page);
    expect(before.unfinished).toBe(before.count);
    await setPad(page, 3, false);                      // releasing is no press
    expect((await rewardState(page)).unfinished).toBe(before.count);
    await setPad(page, 3, true);
    await expectSkipped(page, before);
  });
});

import { expect, test, type Page } from '@playwright/test';

// Chromium only: keys, focus and Back on the production dialog, with a clock the test holds.
interface Rig { now: number; answers: string[]; back(): boolean; layers(): number }
declare global { interface Window { rig: Rig } }

async function open(page: Page): Promise<void> {
  await page.goto('/tools/ui-library/frame.html?case=friend-challenge&state=idle');
  await expect(page.locator('#fc-fixture-opener')).toBeVisible();
  await page.locator('#fc-fixture-opener').focus();
  await page.evaluate(async () => {
    const at = (path: string): Promise<never> => import(/* @vite-ignore */ path) as Promise<never>;
    const { mountTourOffer } = await at('/src/ui/components/tour-offer.ts') as typeof import('../../src/ui/components/tour-offer');
    const { dismissStack } = await at('/src/ui/dismiss-stack.ts') as typeof import('../../src/ui/dismiss-stack');
    const { QUICK_RULES } = await at('/src/config/rules.ts') as typeof import('../../src/config/rules');
    let offer: ReturnType<Parameters<typeof mountTourOffer>[1]['offer']> = { name: 'Marlin', taken: 5, settings: { places: 8, rules: QUICK_RULES } };
    const rig: Rig = window.rig = { now: 0, answers: [], back: () => dismissStack.back(), layers: () => dismissStack.seen };
    const answer = (name: string) => (): void => { rig.answers.push(name); offer = null; };
    mountTourOffer(document.getElementById('menu')!, { offer: () => offer, accept: answer('accept'), decline: answer('decline') }, () => rig.now);
  });
  await expect(page.locator('#to-accept')).toBeFocused();
}
const answers = (page: Page) => page.evaluate(() => window.rig.answers);

test('a press in the first moment answers nothing: Enter, Space, a tap, Escape and Back', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.rig.now = 999; });
  await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await page.keyboard.press('Escape');
  await page.locator('#to-accept').click(); await page.locator('#to-decline').click();
  expect(await page.evaluate(() => [window.rig.back(), window.rig.back(), window.rig.layers()])).toEqual([true, true, 1]);
  await expect(page.locator('#tour-offer')).toBeVisible();
  expect(await answers(page)).toEqual([]);
});

for (const [way, act, answer] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape'), 'decline'],
  ['Back', (page: Page) => page.evaluate(() => window.rig.back()), 'decline'],
  ['Enter on Accept', (page: Page) => page.keyboard.press('Enter'), 'accept'],
] as const) {
  test(`${way} answers after the first moment and gives the focus back`, async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.rig.now = 1000; });
    await act(page);
    await expect(page.locator('#tour-offer')).toBeHidden();
    expect(await answers(page)).toEqual([answer]);
    expect(await page.evaluate(() => window.rig.layers())).toBe(0);
    await expect(page.locator('#fc-fixture-opener')).toBeFocused();
  });
}

test('a key held down since before the dialog came answers nothing', async ({ page }) => {
  await open(page);
  await page.keyboard.down('Enter');
  await page.evaluate(() => { window.rig.now = 5000; });
  await page.keyboard.down('Enter');   // a second `down` is a repeat
  expect(await answers(page)).toEqual([]);
  await page.keyboard.up('Enter');
});

import { expect, test, type Locator, type Page } from '@playwright/test';
import { openCase } from './open-case';

/**
 * Press feedback of controls that answered a press wrongly or not at all (#3088). The house style: a pressed control sinks
 * into its own lower edge. The edge gets shorter by exactly the distance the control moves, so nothing below it is covered.
 */
const LAYOUTS = [
  { name: 'desktop with a mouse', use: { viewport: { width: 1280, height: 800 } } },
  { name: 'upright phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  { name: 'landscape phone', use: { viewport: { width: 844, height: 390 }, hasTouch: true } },
];

interface Look { moved: number; edge: number; ring: boolean; fill: string }

/** The settled look: distance moved down, height of the ink edge below, the blue ring of a selected tile, and the fill. */
const look = (el: Locator): Promise<Look> => el.evaluate(node => {
  node.getAnimations().forEach(animation => animation.finish());
  const s = getComputedStyle(node);
  // Each shadow reads `rgb(…) x y blur spread`; the lower edge is the one without a spread.
  const shadows = s.boxShadow === 'none' ? [] : s.boxShadow.split(/,(?![^(]*\))/).map(shadow => ({ lengths: [...shadow.matchAll(/(-?[\d.]+)px/g)].map(m => Number(m[1])), color: shadow.match(/rgba?\([^)]+\)/)?.[0] }));
  return { moved: s.transform === 'none' ? 0 : new DOMMatrix(s.transform).m42, edge: shadows.find(({ lengths }) => lengths[1]! > 0 && lengths[3] === 0)?.lengths[1] ?? 0,
    ring: shadows.some(({ lengths, color }) => lengths[3]! > 0 && color === 'rgb(39, 117, 214)'), fill: `${s.backgroundColor} ${s.backgroundImage}` };
});

/** The look of `subject` before and during a press on `control`. The press ends away from the control, so nothing is chosen. */
async function press(page: Page, control: Locator, subject = control): Promise<{ rest: Look; held: Look }> {
  await control.scrollIntoViewIfNeeded();
  const rest = await look(subject), box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => control.evaluate(el => el.matches(':active')), 'the control is held').toBe(true);
  const held = await look(subject);
  await page.waitForTimeout(350);   // WebKit ended the press within 300 ms when another part of the moved button came under the pointer
  expect(await control.evaluate(el => el.matches(':active')), 'still held').toBe(true);
  await page.mouse.move(0, 0); await page.mouse.up();
  return { rest, held };
}

const sinks = ({ rest, held }: { rest: Look; held: Look }): void => {
  expect(held.moved, 'moves down').toBeGreaterThan(0);
  expect(held.moved + held.edge, 'the lower end stays in place').toBe(rest.edge);
};

for (const layout of LAYOUTS) test.describe(layout.name, () => {
  test.use(layout.use);

  test('a pressed wardrobe category sinks into its own edge', async ({ page }) => {
    await openCase(page, 'wardrobe-owned', { frame: true, query: 'verify=off' });
    const chips = page.locator('#inv-cats .chip');
    sinks(await press(page, chips.and(page.locator(':not(.on)')).first()));
    sinks(await press(page, chips.and(page.locator('.on')).first()));
  });

  test('a pressed wardrobe item moves as a whole card', async ({ page }) => {
    await openCase(page, 'wardrobe-owned', { frame: true, query: 'verify=off' });
    const pressed = async (tile: Locator) => {
      const button = tile.locator('> button.inv-main'), result = await press(page, button, tile);
      expect((await press(page, button)).held.moved, 'the content does not move inside the card').toBe(0);
      return result;
    };
    const plain = page.locator('#inv-grid .inv-tile:not(.on,.picked)').first(), worn = page.locator('#inv-grid .inv-tile.on').first();
    sinks(await pressed(plain));
    const onWorn = await pressed(worn);
    expect(onWorn.held.moved).toBeGreaterThan(0);
    expect(onWorn.held.ring, 'the worn item keeps its blue edge').toBe(true);
    await plain.locator('> button.inv-main').click();
    await page.mouse.move(0, 0);
    const onPicked = await pressed(page.locator('#inv-grid .inv-tile:is(.on,.picked)').first());
    expect(onPicked.held.moved).toBeGreaterThan(0);
    expect(onPicked.held.ring, 'the selected item keeps its blue edge').toBe(true);
  });

  test('a pressed home icon and the gold sink into their edge', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCase(page, 'home-profile', { frame: true, query: 'verify=off' });
    for (const id of ['#m-replays1', '#m-news-icon', '#m-gold']) sinks(await press(page, page.locator(id)));
  });

  // WebKit lost the press on the X only at some points (4 of 50), so this checks the cause: which element the pointer meets.
  test('the pointer meets the close X itself, not its label', async ({ page }) => {
    await openCase(page, 'settings-default', { frame: true, query: 'verify=off' });
    const touch = await page.evaluate(() => matchMedia('(pointer:coarse)').matches);
    const hit = await page.locator('#m-settings-back').evaluate(el => {
      const r = el.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2 - 12);   // above the drawn X, which is the button's own
      return at === el ? 'button' : at?.className;
    });
    expect(hit).toBe(touch ? 'x-label' : 'button');   // on touch the label carries the 44 px area
  });

  test('a tab that is not selected shows the press, the selected one stays as it is', async ({ page }) => {
    await openCase(page, 'goals-tabs', { frame: true, query: 'verify=off' });
    const other = page.locator('#goals-tabs [aria-selected=false]').first();
    await other.hover();
    const hover = await look(other);   // the press also shows on top of the mouse hover colour
    const { held } = await press(page, other);
    expect(held.fill).not.toBe(hover.fill);
    const selected = await press(page, page.locator('#goals-tabs [aria-selected=true]'));
    expect(selected.held.fill).toBe(selected.rest.fill);
  });

  test('"+ Player" in the tournament setup sinks and gets lighter', async ({ page }) => {
    await openCase(page, 'tournament-setup', { frame: true, query: 'verify=off' });
    const result = await press(page, page.locator('#t-players > .slot.add'));
    sinks(result);
    expect(result.held.fill).not.toBe(result.rest.fill);
  });
});

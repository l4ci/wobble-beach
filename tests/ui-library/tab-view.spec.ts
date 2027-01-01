import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

// #3181: a tab change keeps the tab bar in view with the start of the new content under it. WebKit drops the scroll position of a card
// that is as tall as its content whenever the height of the content changes, so both engines run this file.
test.describe.configure({ mode: 'parallel' });
test.use({ hasTouch: true });

const SIZES = [[1280, 720], [390, 844], [844, 390]] as const;
const INPUTS = ['mouse', 'touch', 'keyboard'] as const;
type Input = (typeof INPUTS)[number];

/** Where the bar, the visible content after it and the scrolling area stand, in window pixels from the top of that area; `gap` without the space that always stands between the two. */
const place = (page: Page, row: string) => page.locator(row).evaluate(el => {
  const area = el.closest<HTMLElement>('.cv, .board-body')!, head = el.closest<HTMLElement>('.tab-head') ?? el, top = area.getBoundingClientRect().top, bar = head.getBoundingClientRect();
  let start = head.nextElementSibling;
  while (start && !start.getBoundingClientRect().height) start = start.nextElementSibling;
  const max = area.scrollHeight - area.clientHeight, gapNow = start!.getBoundingClientRect().top - bar.bottom;
  head.style.position = 'static';   // where the bar would stand if it did not stick
  const space = start!.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
  head.style.position = '';
  return { bar: bar.top - top, tabs: el.getBoundingClientRect().top - top, tabsEnd: el.getBoundingClientRect().bottom - top, gap: gapNow - space, height: area.clientHeight, scroll: area.scrollTop, max };
});
const settle = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function change(page: Page, row: string, from: number, to: number, input: Input): Promise<void> {
  const tabs = page.locator(`${row} [role=tab]`), tab = tabs.nth(to);
  if (input === 'keyboard') {
    await tabs.nth(from).evaluate(el => { el.focus({ preventScroll: true }); });
    for (let i = from; i !== to; i += Math.sign(to - from)) await page.keyboard.press(to > from ? 'ArrowRight' : 'ArrowLeft');
  } else {
    const box = (await tab.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
    if (input === 'touch') await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  }
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await settle(page);
}

/** Walks through the tabs from the lowest place of each one that still shows the bar, where a jump is widest. */
async function walk(page: Page, row: string, input: Input): Promise<void> {
  const count = await page.locator(`${row} [role=tab]`).count();
  for (const [from, to] of [...Array(count - 1).keys()].flatMap(i => [[i, i + 1]]).concat([[count - 1, 0]])) {
    await page.locator(row).evaluate(el => {
      const area = el.closest('.cv, .board-body')!, above = () => area.getBoundingClientRect().top - el.getBoundingClientRect().top;
      area.scrollTop = area.scrollHeight;
      while (above() > .5) area.scrollTop -= Math.max(1, above() / 2);
    });
    await settle(page);
    const before = await place(page, row);
    await change(page, row, from!, to!, input);
    const after = await place(page, row), said = `tab ${from} to ${to}: ${JSON.stringify({ before, after })}`;
    expect(after.tabs, `the bar is in view, ${said}`).toBeGreaterThanOrEqual(-1);
    expect(after.tabsEnd, `the bar is in view, ${said}`).toBeLessThanOrEqual(after.height + 1);
    expect(Math.abs(after.gap), `the content starts right under the bar, ${said}`).toBeLessThanOrEqual(2);
    // The end of the rules may push a bar partly out of view; it comes back whole. Content that is too short to fill the area pulls the bar down; then the area stands at its end and shows all of it.
    if (after.scroll < after.max - 2) expect(Math.abs(after.bar - Math.max(0, before.bar)), `the bar stays where it was, ${said}`).toBeLessThanOrEqual(3);
  }
}

const RULES = [
  ['setup-bot', 'bot', '#tabs-cu-', '#c-rules > :nth-child(2)'], ['setup-custom-rules', 'custom-rules', '#tabs-cu-', null], ['tournament-rules-popup', 'open', '#tabs-tcu-', null],
  ['online-lobby', 'custom-rules', '#tabs-olcu-', null], ['cup-new', 'custom', '#tabs-cupcu-', null], ['friend-challenge', 'rules-custom', '#tabs-fccu-', null],
] as const;
const FIXED = [['settings-default', 'default', '#settings-tabs', null], ['feedback-form', 'bug', '#fb-tabs', null]] as const;

for (const [width, height] of SIZES) for (const [id, state, row, open] of [...RULES, ...FIXED]) {
  test(`${id} keeps its tabs in view at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    // The rules of the match setup stand folded (#3257).
    if (open) { await page.locator('#m-rules-head').click(); await page.locator(open).click(); }
    await page.locator(`${row} [role=tab]`).first().click();
    for (const input of INPUTS) await test.step(input, () => walk(page, row, input));
  });
}

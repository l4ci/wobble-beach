import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { homeFactor, menuScale } from './scale';
import { uiScale } from '../../src/config/ui-scale';

// #2724 (T3 of #2584): overlays placed from window-pixel rects land on their element inside the zoomed menu. The home logo block and
// bottom rows (#m-brand, #m-step1) zoom to --home-k inside the menu's zoom, so a help tip or dropdown there divides by --home-k, not
// by the menu factor. No production help tip or dropdown sits in those blocks yet: the probes mount the production components there.
// 800x600 has factor 1 (AC-4), 1600x1200 factor 1.6 (AC-3).

// The brand probe sits in #m-brand itself: the logo inside it (.menu-brand) is turned by -4deg, which no axis-aligned overlay follows.
const BLOCKS = { brand: '#m-brand', step1: '#m-step1 .home-top' } as const;

/** The home with its logo block (`home-large`, whose states check only the block) as the whole page, so the window is exactly `viewport`. */
async function openHome(page: Page, viewport: string): Promise<void> {
  const [width, height] = viewport.split('x').map(Number);
  await page.setViewportSize({ width, height });
  await openVerifiedFrame(page, 'home-large', 'large-1280');
  await page.locator('#m-step1').evaluate(async el => {
    await el.ownerDocument.fonts.ready;
    for (const a of el.ownerDocument.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
  });
  const inner = await page.locator('html').evaluate(() => [innerWidth, innerHeight]);
  expect(inner, 'the frame has the requested window size').toEqual([width, height]);
}

/** Mounts a help tip and a dropdown in a row at the end of each home block, through the production modules the frame runs. */
async function mountProbes(page: Page): Promise<void> {
  await page.locator('body').evaluate(async (body, blocks) => {
    const tipPath = '/src/ui/components/help-tip.ts', ddPath = '/src/ui/components/dropdown.ts';
    const { mountHelpTip } = await import(/* @vite-ignore */ tipPath) as typeof import('../../src/ui/components/help-tip');
    const { dropdown } = await import(/* @vite-ignore */ ddPath) as typeof import('../../src/ui/components/dropdown');
    for (const [name, selector] of Object.entries(blocks)) {
      const row = body.ownerDocument.createElement('div');
      row.className = 'row'; row.id = `probe-${name}`; row.style.cssText = 'position:relative;display:flex;gap:8px;align-items:center;pointer-events:auto';
      const tip = body.ownerDocument.createElement('span'), dd = body.ownerDocument.createElement('span');
      row.append(tip, dd);
      body.querySelector(selector)!.append(row);
      mountHelpTip(tip, { label: 'menu.main.play', text: 'menu.main.play' });
      dropdown(dd, Array.from({ length: 6 }, (_, i) => ({ value: i, label: `Option ${i + 1}` })), 0, () => {}, { ariaLabel: `probe ${name}` });
    }
  }, BLOCKS);
}

/** Opens the probe's help tip and returns its panel, row and button and the window. */
async function openTip(page: Page, name: string) {
  await page.locator(`#probe-${name} .helpbtn`).evaluate(el => (el as HTMLElement).click());   // placement, not hit testing: the logo block may sit under the stage
  return page.locator(`#probe-${name}`).evaluate(row => {
    const panel = row.querySelector<HTMLElement>('.helppanel')!, btn = row.querySelector('.helpbtn')!;
    const asBox = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
    return { hidden: panel.hidden, up: panel.classList.contains('up'), panel: asBox(panel.getBoundingClientRect()), row: asBox(row.getBoundingClientRect()), btn: asBox(btn.getBoundingClientRect()), w: innerWidth, h: innerHeight };
  });
}

/** `z`: the zoom at the panel, window px per own px (the home factor in the home blocks). */
function expectTipAtRow(t: Awaited<ReturnType<typeof openTip>>, z: number, label: string): void {
  expect(t.hidden, `${label}: open`).toBe(false);
  // The panel keeps its CSS place in the row (left:0, top:calc(100% + 6px), or the mirror above it).
  expect(Math.abs(t.panel.left - t.row.left), `${label}: left edge at the row (panel ${t.panel.left}, row ${t.row.left})`).toBeLessThanOrEqual(1);
  const gap = t.up ? t.row.top - t.panel.bottom : t.panel.top - t.row.bottom;
  expect(Math.abs(gap - 6 * z), `${label}: 6 px gap at zoom ${z} (gap ${gap})`).toBeLessThanOrEqual(1);
  expect(t.panel.left <= t.btn.left + 1 && t.panel.right >= t.btn.right - 1, `${label}: spans its button`).toBe(true);
  expect(t.panel.left >= 0 && t.panel.right <= t.w && t.panel.top >= 0 && t.panel.bottom <= t.h, `${label}: inside the window`).toBe(true);
}

/** Opens the probe's dropdown and returns its list and button, its `max-height` in its own lengths and the safe-area insets. */
async function openList(page: Page, name: string) {
  await page.locator(`#probe-${name} .dd-btn`).evaluate(el => (el as HTMLElement).click());
  return page.locator(`#probe-${name}`).evaluate(async row => {
    const domPath = '/src/ui/dom.ts';
    const { readSafeAreaInsets } = await import(/* @vite-ignore */ domPath) as typeof import('../../src/ui/dom');
    const list = row.querySelector<HTMLElement>('.dd-list')!, btn = row.querySelector('.dd-btn')!;
    const asBox = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
    return { hidden: list.hidden, up: list.classList.contains('up'), list: asBox(list.getBoundingClientRect()), btn: asBox(btn.getBoundingClientRect()),
      maxHeight: parseFloat(getComputedStyle(list).maxHeight), safe: readSafeAreaInsets(), w: innerWidth, h: innerHeight };
  });
}

/** `z`: the zoom at the list, window px per own px (the home factor in the home blocks). */
function expectListAtButton(l: Awaited<ReturnType<typeof openList>>, z: number, label: string): void {
  expect(l.hidden, `${label}: open`).toBe(false);
  // dropdown.ts: 4 window px from the button, its left edge at the button's unless the window edge pushes it in.
  const gap = l.up ? l.btn.top - l.list.bottom : l.list.top - l.btn.bottom;
  expect(Math.abs(gap - 4), `${label}: 4 px from its button (gap ${gap})`).toBeLessThanOrEqual(1);
  expect(Math.abs(l.list.left - Math.min(l.btn.left, l.w - 8 - l.list.width)), `${label}: left edge at the button (list ${l.list.left}, button ${l.btn.left})`).toBeLessThanOrEqual(1);
  expect(l.list.left >= 0 && l.list.right <= l.w && l.list.top >= 0 && l.list.bottom <= l.h, `${label}: inside the window`).toBe(true);
  // place() picks width and room in window px and writes them divided by the zoom: a wrong zoom shrinks or widens both (#2724).
  const width = Math.min(Math.max(l.btn.width, 160), l.w - l.safe.left - l.safe.right - 16);
  expect.soft(Math.abs(l.list.width - width), `${label}: width ${l.list.width}, want ${width}`).toBeLessThanOrEqual(1);
  const room = Math.max(96, l.up ? l.btn.top - l.safe.top - 8 : l.h - l.safe.bottom - l.btn.bottom - 8);
  expect.soft(Math.abs(l.maxHeight * z - room), `${label}: max height ${l.maxHeight * z}, want ${room}`).toBeLessThanOrEqual(1);
}

/** Opens the home at `viewport`, checks its factor, mounts the probes and returns the home factor. */
async function homeWithProbes(page: Page, viewport: string): Promise<number> {
  await openHome(page, viewport);
  const [width, height] = viewport.split('x').map(Number);
  expect(await menuScale(page)).toBeCloseTo(uiScale(width, height), 3);
  const homeK = await homeFactor(page);   // above factor 1 the scene keeps it under the menu factor (1.128 against 1.48 at 1920x1080), so both zooms differ
  await mountProbes(page);
  return homeK;
}

for (const viewport of ['800x600', '1280x800', '1920x1080', '2560x1440', '1600x1200']) {
  test(`help tip in the home blocks lands at its control at ${viewport} (#2724)`, async ({ page }) => {
    const homeK = await homeWithProbes(page, viewport);
    for (const name of Object.keys(BLOCKS)) expectTipAtRow(await openTip(page, name), homeK, `${name} at ${viewport}, home factor ${homeK} help tip`);
  });

  test(`dropdown in the home blocks opens at its control at ${viewport} (#2724)`, async ({ page }) => {
    const homeK = await homeWithProbes(page, viewport);
    for (const name of Object.keys(BLOCKS)) {
      expectListAtButton(await openList(page, name), homeK, `${name} at ${viewport}, home factor ${homeK} dropdown`);
      await page.locator('body').press('Escape');
    }
  });
}

test('at factor 1.6 the icon tooltip, reaction wheel and arrow focus land on their element (#2724)', async ({ page }) => {
  await openHome(page, '1600x1200');
  expect(await menuScale(page)).toBeCloseTo(1.6, 3);
  // Icon tooltip (body, unzoomed) at the zoomed icon of the home's top row.
  await page.locator('#m-replays1').hover();
  const tip = await page.locator('#m-replays1').evaluate(el => {
    const panel = [...el.ownerDocument.querySelectorAll<HTMLElement>('.icon-tooltip')].find(p => !p.hidden)!;
    const b = el.getBoundingClientRect(), p = panel.getBoundingClientRect();
    return { below: p.top - b.bottom, dx: (p.left + p.width / 2) - (b.left + b.width / 2), room: p.right < innerWidth - 9, beside: panel.dataset.placement };
  });
  // The icons sit in a row here (#3080), so the label opens below; beside the icon it would cover the next one.
  expect(tip.beside).toBeUndefined();
  expect(Math.abs(tip.below - 12), `12 px below the icon (gap ${tip.below})`).toBeLessThanOrEqual(1);
  expect(tip.room, 'the screen edge does not push the label').toBe(true);
  expect(Math.abs(tip.dx), 'centred on the icon').toBeLessThanOrEqual(1);
  // Reaction wheel (body, unzoomed) opened at a zoomed control: centred there, and each slot is found under its own centre.
  const wheel = await page.locator('#m-playbig').evaluate(async el => {
    const path = '/src/ui/components/reaction-wheel.ts';
    const { mountReactionWheel, centreOf } = await import(/* @vite-ignore */ path) as typeof import('../../src/ui/components/reaction-wheel');
    const w = mountReactionWheel(el.ownerDocument.body, () => {});
    const c = centreOf(el);
    w.render({ open: true, slot: null, waitMs: 0, x: c.x, y: c.y, touch: true, grid: false });
    const r = w.el.getBoundingClientRect();
    const slots = [...w.el.querySelectorAll('.reaction-slot')].map((s, k) => { const q = s.getBoundingClientRect(); return w.slotAt(q.left + q.width / 2, q.top + q.height / 2) === k; });
    w.el.remove();
    return { dx: r.left - c.x, dy: r.top - c.y, slots };
  });
  expect([wheel.dx, wheel.dy].map(v => Math.abs(v) <= 1), 'the wheel centre sits on the control').toEqual([true, true]);
  expect(wheel.slots).toEqual(wheel.slots.map(() => true));
  // Arrow focus: the production menu keyboard moves between zoomed home controls by window-pixel geometry.
  const path = await page.locator('#menu').evaluate(async menu => {
    const mod = '/src/ui/keyboard-nav.ts';
    const { createMenuKeyboard } = await import(/* @vite-ignore */ mod) as typeof import('../../src/ui/keyboard-nav');
    const keyboard = createMenuKeyboard(menu as HTMLElement, { visible: () => 'm-step1' } as unknown as Parameters<typeof createMenuKeyboard>[1]);
    keyboard.noteInput('other');
    const doc = menu.ownerDocument, seen: string[] = [];
    doc.getElementById('m-inv1')!.focus();
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowUp']) {
      keyboard.menuKey(new KeyboardEvent('keydown', { key, code: key }));
      seen.push(doc.activeElement?.id || '?');
    }
    return seen;
  });
  expect(path.slice(0, 4)).toEqual(['m-playbig', 'm-quests', 'm-playbig', 'm-inv1']);
  expect(['m-again', 'm-event', 'm-replays1', 'm-news-icon', 'm-profile1'], `up from the wardrobe: ${path[4]}`).toContain(path[4]);
});

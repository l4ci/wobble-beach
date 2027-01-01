import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '../support/test';

// #1801 (first rem slice of #1784, spike #1796): shared controls, the data-fit floor and fixed list row heights follow the root font
// size, so a player who raises the browser's default text size gets larger controls. 130% stands in for that setting.
const SCALE = 1.3;

/** Opens a case; `root` sets the root font size before the first render, as a browser text-size setting would. */
async function open(page: Page, id: string, viewport: string, root?: string): Promise<FrameLocator> {
  if (root) await page.addInitScript(size => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`html{font-size:${size}}`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }, root);
  await navigateCase(page, id, { query: `&verify=off&viewport=${viewport}` });
  // A case with several states shows one preview per state; the first is the default state.
  const frame = page.locator('iframe[title="Production UI preview"]').first().contentFrame();
  await frame.locator('body').evaluate(async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
  return frame;
}

type Box = { h: number; w: number; font: number };
const box = (frame: FrameLocator, selector: string): Promise<Box> => frame.locator(selector).first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return { h: r.height, w: r.width, font: parseFloat(getComputedStyle(el).fontSize) };
});

test.describe('AC-1 shared controls', () => {
  // Case, control and its text size at a 100% root (the toggle prints its short On/Off word at 13px).
  const CONTROLS = [['chips-basic', '.chip', 15], ['toggle-switch', '.swt', 13], ['dropdown', '.dd-btn', 15], ['help-tip', '.helpbtn', 15], ['tab-row', '.tabrow [role=tab]', 15]] as const;
  for (const [root, scale] of [[undefined, 1], ['130%', SCALE]] as const) for (const [id, selector, font] of CONTROLS) {
    test(`${id}: ${selector} is ${32 * scale}px high with ${font * scale}px text at a ${root ?? '100%'} root`, async ({ page }) => {
      const frame = await open(page, id, '1280x800', root);
      const b = await box(frame, `${selector}:visible`);
      // A tab sits inside the row's 3px edge, so it is the control height less both edges.
      expect(b.h).toBeCloseTo(selector.includes('tab') ? 32 * scale - 6 : 32 * scale, 1);
      expect(b.font).toBeCloseTo(font * scale, 1);
      // The toggle keeps its 2:1 shape, so the knob still travels the full track.
      if (selector === '.swt') expect(b.w).toBeCloseTo(64 * scale, 1);
    });
  }
});

/** Appends a label that cannot fit its box to the menu (the frame keeps every data-fit label under #menu fitted) and returns its fitted size. */
const fittedSize = (frame: FrameLocator, fit: string, min: string, width: number, text: string) => frame.locator('#menu').evaluate(async (menu, a) => {
  const host = document.createElement('div');
  host.style.cssText = `width:${a.width}px`;
  host.innerHTML = `<span data-fit="${a.fit}" ${a.min ? `data-fit-min="${a.min}"` : ''} style="display:inline-block;max-width:${a.width}px;white-space:nowrap;overflow:hidden;font-size:var(--ctl-font)">${a.text}</span>`;
  menu.append(host);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const label = host.firstElementChild as HTMLElement, size = parseFloat(getComputedStyle(label).fontSize);
  host.remove();
  return size;
}, { fit, min, width, text });

test.describe('AC-2 data-fit floor', () => {
  for (const [root, scale] of [[undefined, 1], ['130%', SCALE]] as const) {
    test(`a label that never fits stops at ${12 * scale}px (data-fit-min 12) and ${9 * scale}px (default) at a ${root ?? '100%'} root`, async ({ page }) => {
      const frame = await open(page, 'settings-default', '1280x800', root);
      expect(await fittedSize(frame, '', '12', 40, 'Wwwwwwwwwwwwwwwwwwww')).toBeCloseTo(12 * scale, 1);
      expect(await fittedSize(frame, '', '', 40, 'Wwwwwwwwwwwwwwwwwwww')).toBeCloseTo(9 * scale, 1);
    });
    test(`a label fitted through --ctl-font shrinks in steps, not straight to the floor, at a ${root ?? '100%'} root`, async ({ page }) => {
      const frame = await open(page, 'settings-default', '1280x800', root);
      // About 10% too wide for its box: a few half-pixel steps fit it, far above the 9px floor.
      const fitted = await frame.locator('#menu').evaluate(async (menu, scale) => {
        const host = document.createElement('div');
        host.innerHTML = '<span data-fit="--ctl-font" style="display:inline-block;white-space:nowrap;overflow:hidden"><b style="font-size:var(--ctl-font)">Diese Woche Diese</b></span>';
        menu.append(host);
        const label = host.firstElementChild as HTMLElement;
        // The rect is in window pixels, a style length in the menu's own: divide by the menu zoom (#2584).
        const z = Number.parseFloat(getComputedStyle(menu).zoom) || 1;
        const natural = label.getBoundingClientRect().width / z;
        label.style.maxWidth = `${Math.floor(natural * 0.9)}px`;
        host.style.width = `${Math.floor(natural * 0.9)}px`;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const result = { size: parseFloat(getComputedStyle(label.firstElementChild!).fontSize), start: 15 * scale };
        host.remove();
        return result;
      }, scale);
      expect(fitted.size).toBeLessThan(fitted.start);
      expect(fitted.size).toBeGreaterThan(fitted.start * 0.8);
    });
  }
});

test.describe('AC-3 list row heights', () => {
  for (const [viewport, property] of [['900x600', 'height'], ['320x568', 'minHeight']] as const) {
    test(`quest cards take ${68 * SCALE}px (${property}) at a 130% root on ${viewport}`, async ({ page }) => {
      const frame = await open(page, 'quests-daily-claimable-mobile', viewport, '130%');
      const value = await frame.locator('.quest-line .quest-main').first().evaluate((el, p) => parseFloat(getComputedStyle(el)[p]), property);
      expect(value).toBeCloseTo(68 * SCALE, 1);
    });
  }
});

type Fit = { clipped: string[]; outside: string[]; card: { top: number; bottom: number; left: number; right: number }; vw: number; vh: number; fits: boolean };
/** Text cut by its own box (overflow, ellipsis or line clamp), elements past the viewport's sides and whether the card fits the viewport. */
const fitFacts = (frame: FrameLocator): Promise<Fit> => frame.locator('body').evaluate(() => {
  const card = [...document.querySelectorAll<HTMLElement>('.cardwrap')].find(c => c.getClientRects().length && c.querySelector('.cv:not([hidden])'))!;
  const vw = innerWidth, vh = innerHeight;
  const label = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')}: ${(e.textContent ?? '').trim().slice(0, 30)}`;
  const hasText = (e: Element) => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
  const clipped: string[] = [], outside: string[] = [];
  for (const e of card.querySelectorAll<HTMLElement>('*')) {
    if (!e.getClientRects().length || e.closest('.sr-only,[hidden]')) continue;
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    if (hasText(e) && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || cs.webkitLineClamp !== 'none')
      && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) clipped.push(label(e));
    // Wardrobe chips scroll in their row or column; their reachability is checked individually below.
    if ((r.right > vw + 0.5 || r.left < -0.5) && !e.closest('#inv-cats > .chip')) outside.push(label(e));
  }
  const c = card.getBoundingClientRect();
  return { clipped, outside, vw, vh, card: { top: c.top, bottom: c.bottom, left: c.left, right: c.right }, fits: c.top >= -0.5 && c.bottom <= vh + 0.5 && c.left >= -0.5 && c.right <= vw + 0.5 };
});

test.describe('AC-4 screens fit at a 130% root', () => {
  // A long quest name that stays too long at the data-fit floor ends in an ellipsis by design (#1377): it happens at a 100% root already.
  // So the 130% root may clip nothing beyond what the same case clips at 100%.
  const CASES = ['quests-daily-claimable-mobile', 'quests-weekly-claimable-mobile', 'wardrobe-seasonal', 'settings-default'];
  for (const id of CASES) for (const viewport of ['320x568', '1280x800']) {
    test(`${id} at ${viewport}: the card fits and a 130% root clips no text beyond the 100% root`, async ({ browser }, info) => {
      const facts: Record<string, Fit> = {};
      for (const root of ['100%', '130%']) {
        const page = await browser.newPage();
        const frame = await open(page, id, viewport, root);
        if (id === 'wardrobe-seasonal') {
          const chips = frame.locator('#inv-cats > .chip');
          for (const chip of await chips.all()) {
            await chip.scrollIntoViewIfNeeded();
            const fit = await chip.evaluate(el => {
              const box = el.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect();
              return { reachable: box.left >= Math.max(0, row.left) - 0.5 && box.right <= Math.min(innerWidth, row.right) + 0.5
                && box.top >= Math.max(0, row.top) - 0.5 && box.bottom <= Math.min(innerHeight, row.bottom) + 0.5,
                textFits: el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1 };
            });
            expect(fit, `${root} ${await chip.textContent()}`).toEqual({ reachable: true, textFits: true });
          }
        }
        facts[root] = await fitFacts(frame);
        await page.close();
        // The numbers for the PR (#1801 AC-4).
        console.log(`FIT ${id} ${viewport} ${root} ${info.project.name} ${JSON.stringify(facts[root])}`);
      }
      const [base, big] = [facts['100%'], facts['130%']];
      expect(big.fits, JSON.stringify(big.card)).toBe(true);
      expect(big.outside.filter(e => !base.outside.includes(e))).toEqual([]);
      expect(big.clipped.filter(e => !base.clipped.includes(e))).toEqual([]);
    });
  }
});

test.describe('#1803 settings tabs', () => {
  // The tab row clips its overflow, so a tab past the row's edge is cut even while it stays inside the viewport.
  for (const root of ['100%', '130%']) for (const viewport of ['320x568', '390x844', '1280x800']) {
    test(`every settings tab label shows in full at a ${root} root on ${viewport}`, async ({ page }) => {
      const frame = await open(page, 'settings-default', viewport, root);
      const tabs = await frame.locator('#settings-tabs').evaluate(row => {
        const r = row.getBoundingClientRect();
        return [...row.querySelectorAll<HTMLElement>('[role=tab]')].map(tab => {
          const b = tab.getBoundingClientRect();
          return { tab: tab.textContent, inside: b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5, fits: tab.scrollWidth <= tab.clientWidth + 1 };
        });
      });
      expect(tabs).toHaveLength(4);
      for (const tab of tabs) expect(tab).toMatchObject({ inside: true, fits: true });
    });
  }
});

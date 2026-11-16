import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

/**
 * #1114: every menu control is 32px high and the painted box is the touch target. The walk opens
 * every visual scenario, measures each visible control and checks that no two controls overlap.
 * A later screen that brings a 44px rule or an overlap back fails here, naming the selector.
 */
export const CONTROL_HEIGHT = 32;
/** Controls that keep their own size on purpose. */
export const EXEMPT_SELECTORS = [
  '.stickbox', '.jumpbtn',        // match touch controls: sized by touch.css
  '.dock button',                 // home dock, replaced by the Lobby home (#1126)
  '.weekly-event button',          // the event card is one multi-line button, a card and not a control
  '.ot-cat',                      // achievement category tiles are tiles, not controls (44px)
  '.inv-vbar .inv-sw',            // the variant bar keeps its larger swatches (layout, not control size)
] as const;
/** What counts as a control for the walk: the shared classes plus the header buttons. */
export const CONTROL_SELECTORS = [
  '.btn', '.chip', '.swt', '.helpbtn', '.pclose', '.tabrow', '.actions button',
  '.sub button', '#settings-button', '#menubtn', 'input[type=range]', 'input[type=number]',
  '#online-quick-bar button', '.osurl button', '.osurl input', '#op-end', '.shopitem [data-buy]', '.inv-buybar button',
  '#m-quests', '.news-icon', '.news-step', '.replay-buttons button', '#quest-profile',
  '.inv-sw:not(.inv-vbar .inv-sw)',
] as const;

const DETERMINISM = join(import.meta.dirname, 'determinism.js');

interface Measured { selector: string; height: number; x: number; y: number; w: number }

async function measure(page: Page): Promise<{ boxes: Measured[]; overlaps: string[] }> {
  return page.evaluate(({ controls, exempt, height }) => {
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden]');
    };
    const label = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${el.parentElement?.id ? ' in #' + el.parentElement.id : (el.parentElement?.className ? ' in .' + String(el.parentElement.className).trim().split(/\s+/)[0] : '')}`;
    /** Hidden behind an overlay: the centre of the control hits something else. */
    const covered = (el: Element): boolean => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && hit !== el && !el.contains(hit); };
    const all = [...document.querySelectorAll(controls.join(','))].filter(el => visible(el) && !covered(el) && !el.matches(exempt.join(',')) && !el.closest(exempt.join(',')));
    const boxes = all.map(el => { const r = el.getBoundingClientRect(); return { selector: label(el), height: (el as HTMLElement).offsetHeight || r.height, x: r.x, y: r.y, w: r.width, el }; });
    const overlaps: string[] = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), dy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (dx > 0.5 && dy > 0.5) overlaps.push(`${a.selector} x ${b.selector}`);
    }
    void height;
    return { boxes: boxes.map(({ el: _el, ...rest }) => rest), overlaps };
  }, { controls: [...CONTROL_SELECTORS], exempt: [...EXEMPT_SELECTORS], height: CONTROL_HEIGHT });
}

for (const s of SCENARIOS) {
  test(`${s.name}: controls are ${CONTROL_HEIGHT}px high and never overlap @${s.viewport}`, async ({ browser }, info) => {
    const { baseURL, viewport, userAgent, isMobile, hasTouch } = info.project.use;
    const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor: 1, timezoneId: 'UTC', locale: s.locale ?? 'de-DE' });
    try {
      if (s.cloud) await context.route('**/api/**', route => s.signedIn && new URL(route.request().url()).pathname === '/api/account'
        ? route.fulfill({ json: { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } })
        : route.fulfill({ status: 401, json: {} }));
      await s.routes?.(context);
      const page = await context.newPage();
      await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS[s.preset]);
      await page.addInitScript({ path: DETERMINISM });
      await page.goto(`${s.cloud ? '/dist-cloud/index.html' : '/dist/index.html'}?wbdebug=1${(s.query ?? '').replace(/^\?/, '&')}`);
      await waitForBuildBoot(page, info.timeout);
      await page.evaluate(d => window.__wbDebug!.pinDaytime(d), s.daytime ?? 'noon');
      await page.evaluate(season => window.__wbDebug!.pinSeason(season), s.season ?? null);
      await page.evaluate(() => window.__tick(5));
      await s.run(page);
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
      await finishAnimations(page);
      const { boxes, overlaps } = await measure(page);
      const wrong = boxes.filter(b => Math.abs(b.height - CONTROL_HEIGHT) > 0.5).map(b => `${b.selector} is ${b.height}px`);
      expect(wrong, `${s.name}: controls not ${CONTROL_HEIGHT}px`).toEqual([]);
      expect(overlaps, `${s.name}: overlapping controls`).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test('the match stick and jump keep the touch.css sizes @mobile', async ({ page }) => {
  await page.goto('/dist/index.html?wbdebug=1');
  const sizes = await page.evaluate(() => {
    const make = (cls: string) => { const el = document.createElement('div'); el.className = cls; document.body.append(el); return el; };
    const stick = make('stickbox idle'), jump = make('jumpbtn idle');
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parseFloat(root.getPropertyValue(name));
    return {
      stick: [stick.clientWidth, stick.clientHeight], jump: [jump.clientWidth, jump.clientHeight],
      expectStick: [token('--stick-w'), token('--stick-h')], expectJump: [token('--jump-size'), token('--jump-size')],
    };
  });
  expect(sizes.expectStick.every(Number.isFinite) && sizes.expectJump.every(Number.isFinite), 'touch.css tokens resolve').toBe(true);
  expect(sizes.stick).toEqual(sizes.expectStick);
  expect(sizes.jump).toEqual(sizes.expectJump);
});

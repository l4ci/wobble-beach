import { join } from 'node:path';
import { createServer } from 'vite';
import { expect, test, type Page } from '@playwright/test';
import { playwrightPorts } from '../support/playwright-ports';
import { PRESETS } from './presets';
import { SCENARIOS, finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

/**
 * #1114: every menu control is 32px high, the painted box is the touch target, neighbours in a row
 * keep the `--ctl-gap`, and no label is cut. The walk opens every visual scenario and measures EVERY
 * visible button, tab, switch, link, input and select against an explicit exempt list. A new screen with
 * a 44px rule, an overlap or a cut label fails here and names the element.
 *
 * The generic walk uses chromium desktop and chromium mobile only. The CSS box model is the same in WebKit, and the
 * scenarios already run on four projects in compare.spec.ts, so two projects prove the same thing for
 * half of the ~730 tests (the other two projects are skipped below). The popup-specific check runs on all four.
 */
export const CONTROL_HEIGHT = 32;
export const CTL_GAP = 8;
/** The smallest text in a control (decision D1). */
export const MIN_TEXT = 13;
/** A whole dismissible notice is a button, with the approved 48px minimum and two-line layout.
 * Only its exact 32px menu-control height is exempt: text, clipping, overlap and row gaps still apply.
 * The notification stack separately keeps its approved 6px vertical gap, not the menu's 8px row gap.
 */
const POPUP_CONTROL = '#toast > button.toast-item';
const POPUP_STACK_GAP = 6;

/** Every control kind. A tab row counts as one control; its tabs are measured through it. */
const CONTROLS = 'button, [role=tab], [role=switch], a[role=button], input:not([type=hidden]), select, textarea, .tabrow';

/** Controls that keep their own size on purpose. Every entry needs its reason. */
export const EXEMPT: readonly { selector: string; reason: string }[] = [
  { selector: '.stickbox, .jumpbtn, .reactbtn, .reaction-slot, #tilthud button, #tiltperm', reason: 'match touch overlay, sized by touch.css and reactions.css (AC-8)' },
  { selector: '.home-nav button', reason: 'Lobby home bottom bar (#1126): icon-over-label entries of at least 44px and the raised Spielen button (display type); the 44px touch rule of the mockup, not the 32px menu rule' },
  { selector: '.home-quick button', reason: 'Lobby home quick-play chips (#1126): 40px pills (36px on a short landscape) and the two-line event banner; mockup sizes, checked by menu-taglines.spec.ts' },
  { selector: '.ot-cat', reason: 'achievement category tiles are tiles, not controls: 44px (decision D1)' },
  { selector: '#weekly-event-toggle', reason: 'the event banner is one wide two-line button, a card and not a control' },
  { selector: '.tabrow [role=tab]', reason: 'measured through the .tabrow that holds them' },
  { selector: '.modebtn, .inv-tile, .inv-main, .shopitem, .news-item, #m-playbig, .logo', reason: 'card, tile and display-type buttons: layout, not menu controls' },
  { selector: '.go, .plist button, .slot.add', reason: 'display-type call-to-action and pause-list buttons (Luckiest Guy, 24 to 38px): not drawn in the mockup, maintainer decision pending' },
];

/** Ancestors that scale or rotate the screen. They are laid flat before measuring and their scale is annotated; any other transformed ancestor fails the walk. */
export const TRANSFORMED_STAGES: readonly { selector: string; reason: string }[] = [];

/** Scenarios that truly show no menu control (a bare canvas). */
export const NO_CONTROL_SCENARIOS = new Set<string>([]);

interface Box { label: string; kind: string; minText: number; paintedHeight: number; x: number; y: number; w: number; h: number; cut: boolean; staged: string | null; popup: boolean }

async function settle(page: Page): Promise<void> {
  await finishAnimations(page);
  // #1116: a closing panel stays in the DOM for its close animation, an opening one animates the same time.
  // Fail when a closing card is still painted, or when an animation still runs on a control or on an element that holds one.
  // The check polls from Node: the replay viewer keeps the page busy for seconds, and an in-page poll would starve and time out.
  const deadline = Date.now() + 5000;
  for (;;) {
    const state = await page.evaluate(controls => {
      const closing = document.querySelector('#cardwrap.is-closing');
      const stuck = !!closing && getComputedStyle(closing).visibility !== 'hidden' && closing.getBoundingClientRect().width > 0;
      const running = document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity && a.playState === 'running').flatMap(a => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        return target && (target.closest(controls) || target.querySelector(controls)) ? [`${target.tagName.toLowerCase()}#${target.id}.${target.className}`] : [];
      });
      return { stuck, running };
    }, CONTROLS);
    if (!state.stuck && state.running.length === 0) return;
    if (Date.now() > deadline) throw new Error(`still animating after 5s: ${state.stuck ? '#cardwrap.is-closing ' : ''}${state.running.join(', ')}`);
    await page.waitForTimeout(50);
  }
}

async function measure(page: Page): Promise<{ boxes: Box[]; skipped: string[] }> {
  return page.evaluate(({ controls, exempt, stages, popupSelector }) => {
    const label = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${el.parentElement?.id ? ' in #' + el.parentElement.id : (el.parentElement?.className ? ' in .' + String(el.parentElement.className).trim().split(/\s+/)[0] : '')} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden]');
    };
    const flat = (t: string): boolean => { const m = new DOMMatrix(t === 'none' ? undefined : t); return Math.abs(m.a - 1) < 1e-3 && Math.abs(m.d - 1) < 1e-3 && Math.abs(m.b) < 1e-3 && Math.abs(m.c) < 1e-3; };
    // Named stages (the tilted, scaled home stack) are laid flat before measuring, so a painted box is the layout box.
    const stageScales: string[] = [];
    for (const stage of stages.length ? document.querySelectorAll<HTMLElement>(stages.join(',')) : []) {
      const m = new DOMMatrix(getComputedStyle(stage).transform === 'none' ? undefined : getComputedStyle(stage).transform);
      if (!flat(getComputedStyle(stage).transform)) stageScales.push(`${stage.tagName.toLowerCase()}${stage.id ? '#' + stage.id : ''} scale ${m.a.toFixed(3)}`);
      stage.style.setProperty('transform', 'none', 'important'); stage.style.setProperty('transition', 'none', 'important'); stage.style.setProperty('animation', 'none', 'important');
    }
    const stagedBy = (el: Element): string | null => {
      for (let n = el.parentElement; n; n = n.parentElement) if (!flat(getComputedStyle(n).transform)) return `UNNAMED ${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}.${String(n.className)}`;
      return stageScales.length ? 'named' : null;
    };
    const covered = (el: Element): boolean => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && hit !== el && !el.contains(hit); };
    /** A label is cut when a visible text node reaches past the control's own box. */
    const textOverflows = (el: Element): boolean => {
      const box = el.getBoundingClientRect(), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim() || !visible(n.parentElement!)) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) return true;
      }
      return false;
    };
    /** Smallest font size among the visible text of a control. */
    const smallestText = (el: Element): number => {
      let size = Infinity;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) { const px = parseFloat(getComputedStyle(n.parentElement!).fontSize); if (n.textContent?.trim() && visible(n.parentElement!) && px > 0) size = Math.min(size, px); }  // font-size 0 is the close X's accessible name, not drawn text
      return Number.isFinite(size) ? size : 99;  // icon-only controls have no text
    };
    const skipped: string[] = [];
    const boxes: Box[] = [];
    for (const el of document.querySelectorAll(controls)) {
      if (!visible(el)) continue;
      if (exempt.some(s => el.matches(s))) continue;
      if (covered(el)) { skipped.push(`covered: ${label(el)}`); continue; }
      const r = el.getBoundingClientRect(), own = new DOMMatrix(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
      const staged = stagedBy(el);
      // A skewed control (the home sub buttons) keeps its layout width for gap checks.
      const w = Math.abs(own.c) > 1e-3 ? (el as HTMLElement).offsetWidth : r.width, x = Math.abs(own.c) > 1e-3 ? r.x + (r.width - w) / 2 : r.x;
      const textual = !el.matches('input, select, textarea, .tabrow');
      const popup = el.matches(popupSelector);
      const popupCopy = popup ? [...el.querySelectorAll<HTMLElement>('.tt, .ts')].filter(copy => copy.textContent?.trim()) : [];
      const popupTextSize = popupCopy.length ? Math.min(...popupCopy.map(copy => parseFloat(getComputedStyle(copy).fontSize))) : 0;
      const clippedPopupCopy = popup && popupCopy.some(copy => {
        const c = copy.getBoundingClientRect();
        return copy.clientWidth <= 0 || copy.clientHeight <= 0 || copy.scrollWidth > copy.clientWidth + 1 || copy.scrollHeight > copy.clientHeight + 1
          || c.top < r.top - 1 || c.bottom > r.bottom + 1;
      });
      boxes.push({ label: label(el), kind: el.tagName.toLowerCase(), minText: popup ? popupTextSize : smallestText(el), paintedHeight: r.height, x, y: r.y, w, h: r.height, cut: textual && (textOverflows(el) || clippedPopupCopy), staged, popup });
    }
    return { boxes, skipped: [...skipped, ...stageScales.map(x => `stage laid flat: ${x}`)] };
  }, { controls: CONTROLS, exempt: EXEMPT.map(e => e.selector), stages: TRANSFORMED_STAGES.map(s => s.selector), popupSelector: POPUP_CONTROL });
}

function problems(boxes: Box[]): { small: string[]; wrong: string[]; overlaps: string[]; tight: string[]; cut: string[]; unnamed: string[] } {
  const wrong = boxes.filter(b => !b.popup && Math.abs(b.paintedHeight - CONTROL_HEIGHT) > 0.5).map(b => `${b.label} is ${b.paintedHeight}px`);
  const unnamed = boxes.filter(b => b.staged?.startsWith('UNNAMED')).map(b => `${b.label} sits under ${b.staged}`);
  const overlaps: string[] = [], tight: string[] = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (dx > 0.5 && dy > 0.5) { overlaps.push(`${a.label} x ${b.label}`); continue; }
    // Neighbours in one row: share most of their height and sit closer than the gap token.
    const sameRow = dy > 0.5 * Math.min(a.h, b.h);
    const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
    if (sameRow && gap >= -0.5 && gap < CTL_GAP - 0.5) tight.push(`${a.label} ${gap.toFixed(1)}px from ${b.label}`);
  }
  const small = boxes.filter(b => b.minText < MIN_TEXT).map(b => `${b.label} has ${b.minText}px text`);
  return { small, wrong, overlaps, tight, cut: boxes.filter(b => b.cut).map(b => b.label), unnamed };
}

function checkPopups(boxes: Box[]): void {
  const popups = boxes.filter(b => b.popup).sort((a, b) => a.y - b.y);
  expect(popups.filter(b => b.paintedHeight < CONTROL_HEIGHT).map(b => b.label), 'popup tap height below 32px').toEqual([]);
  expect(popups.filter(b => b.minText < MIN_TEXT).map(b => b.label), 'popup text below the control minimum').toEqual([]);
  expect(popups.filter(b => b.cut).map(b => b.label), 'popup text is cut').toEqual([]);
  for (let i = 1; i < popups.length; i++) {
    const gap = popups[i]!.y - (popups[i - 1]!.y + popups[i - 1]!.h);
    expect(gap, 'popup stack gap (overlap is negative)').toBeGreaterThanOrEqual(POPUP_STACK_GAP - 0.5);
  }
}

for (const s of SCENARIOS) {
  test(`${s.name}: controls are ${CONTROL_HEIGHT}px high, ${CTL_GAP}px apart and uncut @${s.viewport}`, async ({ browser }, info) => {
    test.skip(info.project.name.startsWith('webkit'), 'layout is engine independent; chromium desktop and mobile prove it');
    const { baseURL, viewport, userAgent, isMobile, hasTouch } = info.project.use;
    const context = await browser.newContext({ baseURL, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor: 1, timezoneId: 'UTC', locale: s.locale ?? 'de-DE' });
    try {
      if (s.cloud) await context.route('**/api/**', route => s.signedIn && new URL(route.request().url()).pathname === '/api/account'
        ? route.fulfill({ json: { accountId: 'player', isAdmin: false, email: 'p@example.com', csrfToken: 'csrf' } })
        : route.fulfill({ status: 401, json: {} }));
      await s.routes?.(context);
      const page = await context.newPage();
      await page.addInitScript(preset => { (window as unknown as { __preset: unknown }).__preset = preset; }, PRESETS[s.preset]);
      await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
      await page.goto(`${s.cloud ? '/dist-cloud/index.html' : '/dist/index.html'}?wbdebug=1${(s.query ?? '').replace(/^\?/, '&')}`);
      await waitForBuildBoot(page, info.timeout);
      await page.evaluate(d => window.__wbDebug!.pinDaytime(d), s.daytime ?? 'noon');
      await page.evaluate(season => window.__wbDebug!.pinSeason(season), s.season ?? null);
      await page.evaluate(() => window.__tick(5));
      await s.run(page);
      await settle(page);
      const { boxes, skipped } = await measure(page);
      if (skipped.length) info.annotations.push({ type: 'covered controls not measured', description: skipped.join('; ') });
      if (!NO_CONTROL_SCENARIOS.has(s.name)) expect(boxes.length, `${s.name}: no control was measured`).toBeGreaterThan(0);
      const found = problems(boxes);
      expect(found.unnamed, `${s.name}: a transformed stage that is not named in TRANSFORMED_STAGES`).toEqual([]);
      expect(found.wrong, `${s.name}: controls not ${CONTROL_HEIGHT}px`).toEqual([]);
      expect(found.small, `${s.name}: control text below ${MIN_TEXT}px`).toEqual([]);
      expect(found.overlaps, `${s.name}: overlapping controls`).toEqual([]);
      expect(found.tight, `${s.name}: neighbours closer than ${CTL_GAP}px`).toEqual([]);
      expect(found.cut, `${s.name}: labels cut at ${viewport?.width}px`).toEqual([]);
      checkPopups(boxes);
      // The same screen on the narrowest phone: no label may be cut there either.
      await page.setViewportSize({ width: 320, height: 568 });
      await settle(page);
      const narrow = await measure(page);
      expect(problems(narrow.boxes).cut, `${s.name}: labels cut at 320px`).toEqual([]);
      checkPopups(narrow.boxes);
    } finally {
      await context.close();
    }
  });
}

test('dismissible notices retain button targets, readable copy and stack gaps @desktop @mobile', async ({ page }, info) => {
  const port = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  const server = await createServer({ cacheDir: join(import.meta.dirname, '__out__', `control-popup-vite-${process.env.ROTA_DB_SUFFIX ?? 'test'}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, define: { __WB_DEBUG_HOOK__: 'true' } });
  try {
    await server.listen();
    await page.addInitScript(preset => { Object.assign(window, { __preset: preset }); }, PRESETS.player);
    await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
    await page.goto(`http://127.0.0.1:${port}/?wbdebug=1`);
    await waitForBuildBoot(page, info.timeout);
    // The harness freezes the 250ms boot fade timer too: advance it before waiting for removal.
    await page.evaluate(() => window.__tick(20));
    await page.locator('#boot-loading').waitFor({ state: 'detached' });
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await page.evaluate(() => document.fonts.ready);
    for (const singleField of [false, true]) {
      await page.evaluate(async ({ path, singleField }) => {
        const { toast } = await import(/* @vite-ignore */ path);
        for (const el of document.querySelectorAll<HTMLButtonElement>('#toast .toast-item')) el.click();
        for (let n = 0; n < 3; n++) toast(singleField
          ? `Quest complete ${n} · Your profile changes have been saved.`
          : { ic: 'achievement:medal', title: `Achievement ${n}`, sub: 'Volker · First win' });
      }, { path: `http://127.0.0.1:${port}/src/ui/components/toast.ts`, singleField });
      await finishAnimations(page);
      const { boxes } = await measure(page);
      const popups = boxes.filter(b => b.popup);
      expect(popups).toHaveLength(3);
      checkPopups(popups);
      // This foreground stack can cover the Home side rail. Check its own layout here;
      // the scenario walk above retains the full control set, and toast-layout checks the protected bars.
      expect(problems(popups).overlaps, 'popup buttons do not overlap one another').toEqual([]);
      expect(problems(popups).tight, 'popup buttons retain the row-gap rule').toEqual([]);
      const hit = await page.locator('#toast').evaluate(root => {
        const items = [...root.querySelectorAll('.toast-item')], a = items[0]!.getBoundingClientRect(), b = items[1]!.getBoundingClientRect();
        return { root: getComputedStyle(root).pointerEvents, item: getComputedStyle(items[0]!).pointerEvents,
          gapHitsPopup: !!document.elementFromPoint(a.x + a.width / 2, (a.bottom + b.top) / 2)?.closest('#toast') };
      });
      expect(hit).toEqual({ root: 'none', item: 'auto', gapHitsPopup: false });
    }
  } finally { await server.close(); }
});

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

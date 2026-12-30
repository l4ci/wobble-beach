import { expect, type Page, type TestInfo } from '@playwright/test';
import { finishAnimations, type Scenario } from './scenarios';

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

/** Every control kind. A tab row counts as one control; its tabs are measured through it. The options of a joined strip take the height of the strip. */
const CONTROLS = 'button, [role=tab], [role=switch], a[role=button], input:not([type=hidden]), select, textarea, .tabrow';
/** The parts of the visibility choice in the Account window (#2888) join into one pill, so they keep no gap between each other. */
const JOINED = ' in #account-vis ';

/** Controls that keep their own size on purpose. Every entry needs its reason. */
export const EXEMPT: readonly { selector: string; reason: string }[] = [
  { selector: '.stickbox, .jumpbtn, .reactbtn, .reaction-slot, #tilthud button, #tiltperm', reason: 'match touch overlay, sized by touch.css and reactions.css (AC-8)' },
  { selector: '.home-nav button', reason: 'Lobby home bottom bar (#1126): icon-over-label entries of at least 44px and the raised Spielen button (display type); the 44px touch rule of the mockup, not the 32px menu rule' },
  { selector: '.home-quick button', reason: 'Lobby home chips, event and Again (#1126, #3080): 40px pills (36px on a short landscape); mockup sizes, checked by menu-taglines.spec.ts' },
  { selector: '.sign-board', reason: 'boards of the signpost on the desktop home (#3083): two lines of text on a plank, larger than the 32px control' },
  { selector: '.pm-row, .pm-account', reason: 'rows of the profile menu (#2888): rows with a figure or an icon, not menu controls' },
  { selector: '#inv-cats.cat-nav > .chip', reason: 'category row or column of the wardrobe (#2934): icon-over-label buttons of at least 44px like the home bottom bar; sizes and spacing checked by wardrobe-upright.spec.ts and wardrobe-side.spec.ts' },
  { selector: '.ot-cat', reason: 'achievement category tiles are tiles, not controls: 44px (decision D1)' },
  { selector: '#weekly-event-toggle', reason: 'the event banner is one wide two-line button, a card and not a control' },
  { selector: '#m-news-playtest', reason: 'the way into the playtest (#2982) is one wide banner above the news posts, a card and not a control' },
  { selector: '.tabrow [role=tab]', reason: 'measured through the .tabrow that holds them' },
  { selector: '.modebtn, .mode-career, .inv-tile, .inv-main, .news-item, #m-playbig, .logo, #m-purist, .rp-round', reason: 'card, tile and display-type buttons: layout, not menu controls (.rp-round is a 34px disc in a 44px touch target on a replay card, #2883) (#m-purist is the badge under the logo, out of flow so the home camera stays put)' },
  { selector: '.slot.add', reason: 'display-type call-to-action button (Luckiest Guy, 26px): not drawn in the mockup, maintainer decision pending' },
];

/** Controls with their own exact height instead of 32px. Only the height differs: text, clipping, overlap and row gaps still apply.
 *  `'ctl-h'` expects the `--ctl-h` in effect at the control: a screen that scales its own controls with the viewport. */
export const OWN_HEIGHT: readonly { selector: string; height: number | 'ctl-h'; reason: string }[] = [
  { selector: '#ob-lang', height: 44, reason: 'shared onboarding language dropdown (#2318 AC-6): the phone touch target is at least 44px; clipping, text and spacing checks still apply' },
  { selector: '#menu .pform-line :is(input, select, .btn), #account-form input', height: 46, reason: 'fields of the profile forms and the e-mail field of the Account window (#2888): fixed 46px in profile.css' },
  { selector: '#account-logout, #account-vis .chip', height: 44, reason: 'Log out and the visibility choice in the Account window (#2888): fixed 44px touch targets in profile.css' },
  { selector: '#m-inventory:has(#inv-cats[aria-orientation="horizontal"]) :is(#inv-pull, #inv-back, #inv-rarity-help > .helpbtn, #inv-buybar button, .inv-sw)', height: 44, reason: 'edge controls, item bar buttons and swatches of the upright wardrobe (#2934): 44px touch targets; text, spacing and overlap checks still apply' },
  { selector: ':is(.menu-style, .rule-set, .custom-rule-controls) :is(.tabrow, .btn, .chip, .dd-btn), .strip-opt, .menu-style :is(.prow, .who) input, #m-play, #reset-cu-', height: 40, reason: 'rule 9 of the menu style (#3074, docs/ui-library.md): 40px before the menu zoom, a strip with its border; switches and help buttons keep 32px. The rule controls (#3075) bring that height into other screens, and the buttons of Match Setup stand in the foot outside its panel' },
  { selector: '.actions .big', height: 40, reason: 'board call-to-action (Anpfiff!): 40px `.btn.big` in docs/design/2026-11-23-match-screens.html (#1441)' },
  { selector: '#m-onboard .actions button', height: 'ctl-h', reason: 'onboarding buttons (#2163): 44px touch targets under a coarse pointer (their --ctl-h), 32px with a mouse' },
  { selector: '.menu-style :is(.ach-claim, select)', height: 40, reason: 'rule 9 of the menu style: the claim button and the filter of the achievements in Goals (#3085)' },
  { selector: ':is(.rp-foot, .rp-acts) .btn', height: 'ctl-h', reason: 'replay Share, Delete and the delete confirmation (#2612, #2883): 36px with a mouse, 44px under a coarse pointer (the --ctl-h of the card foot)' },
  { selector: '#ob-rnd', height: 28, reason: 'onboarding dice beside the name input (#2317): its 28px box plus the 4px chip ledge spans the 32px input, so it sits centred on the input and its pressed ledge ends on the input bottom' },
];

/** Ancestors that scale or rotate the screen. They are laid flat before measuring and their scale is annotated; any other transformed ancestor fails the walk. */
export const TRANSFORMED_STAGES: readonly { selector: string; reason: string }[] = [];

/** Scenarios that truly show no menu control (a bare canvas). */
export const NO_CONTROL_SCENARIOS = new Set<string>([]);

export interface Box { label: string; kind: string; minText: number; paintedHeight: number; x: number; y: number; w: number; h: number; cut: boolean; staged: string | null; popup: boolean; height: number; strip: number }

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
    await page.waitForTimeout(50);   // poll interval of the Node-side loop above (bounded by its deadline), not a wait for a state
  }
}

export async function measure(page: Page): Promise<{ boxes: Box[]; skipped: string[] }> {
  return page.evaluate(({ controls, exempt, ownHeight, stages, popupSelector, controlHeight }) => {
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
    /** The `--ctl-h` in effect at a control, measured with a probe because a scaled value is a calc. */
    const ctlHeight = (el: Element): number => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:var(--ctl-h)';
      el.parentElement!.append(probe);
      const h = probe.getBoundingClientRect().height;
      probe.remove();
      return h;
    };
    /** The zoom a control sits in (#2584): the menu and its inner home blocks lay out in their own lengths, a box is measured in window pixels. */
    const zoomOf = (el: Element): number => { let z = 1; for (let n: Element | null = el; n; n = n.parentElement) z *= Number.parseFloat(getComputedStyle(n).zoom) || 1; return z; };
    const expectedHeight = (el: Element): number => {
      const own = ownHeight.find(o => el.matches(o.selector))?.height ?? controlHeight, z = zoomOf(el);
      // A scaled control may grow, never drop below the shared 32px (times the menu zoom; the probe is measured in window pixels already).
      return own === 'ctl-h' ? Math.max(controlHeight * z, ctlHeight(el)) : own * z;
    };
    /** A transparent border around a fill that ends inside it is touch area, not size: the achievements filter on touch (#3088). */
    const touchBorder = (el: Element): { top: number; both: number } => {
      const s = getComputedStyle(el), z = zoomOf(el);
      if (s.backgroundClip.split(', ').some(clip => clip !== 'padding-box') || s.borderTopColor !== 'rgba(0, 0, 0, 0)') return { top: 0, both: 0 };
      return { top: parseFloat(s.borderTopWidth) * z, both: (parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth)) * z };
    };
    const skipped: string[] = [];
    const boxes: Box[] = [];
    for (const el of document.querySelectorAll(controls)) {
      if (!visible(el)) continue;
      if (exempt.some(s => el.matches(s))) continue;
      if (covered(el)) { skipped.push(`covered: ${label(el)}`); continue; }
      const strip = el.matches('.strip-opt') ? el.closest('.strip') : null;
      const r = el.getBoundingClientRect(), tall = (strip ?? el).getBoundingClientRect(), own = new DOMMatrix(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
      const staged = stagedBy(el), border = touchBorder(strip ?? el), painted = tall.height - border.both;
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
      boxes.push({ label: label(el), kind: el.tagName.toLowerCase(), minText: popup ? popupTextSize : smallestText(el), paintedHeight: painted, x, y: tall.y + border.top, w, h: painted, strip: strip ? [...document.querySelectorAll('.strip')].indexOf(strip) : -1, cut: textual && (textOverflows(el) || clippedPopupCopy), staged, popup, height: expectedHeight(el) });
    }
    return { boxes, skipped: [...skipped, ...stageScales.map(x => `stage laid flat: ${x}`)] };
  }, { controls: CONTROLS, exempt: EXEMPT.map(e => e.selector), ownHeight: OWN_HEIGHT.map(o => ({ selector: o.selector, height: o.height })), controlHeight: CONTROL_HEIGHT, stages: TRANSFORMED_STAGES.map(s => s.selector), popupSelector: POPUP_CONTROL });
}

export function problems(boxes: Box[]): { small: string[]; wrong: string[]; overlaps: string[]; tight: string[]; cut: string[]; unnamed: string[] } {
  const wrong = boxes.filter(b => !b.popup && Math.abs(b.paintedHeight - b.height) > 0.5).map(b => `${b.label} is ${b.paintedHeight}px`);
  const unnamed = boxes.filter(b => b.staged?.startsWith('UNNAMED')).map(b => `${b.label} sits under ${b.staged}`);
  const overlaps: string[] = [], tight: string[] = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (dx > 0.5 && dy > 0.5) { overlaps.push(`${a.label} x ${b.label}`); continue; }
    // Neighbours in one row: share most of their height and sit closer than the gap token.
    const sameRow = dy > 0.5 * Math.min(a.h, b.h);
    const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
    const joined = (a.label.includes(JOINED) && b.label.includes(JOINED)) || (a.strip >= 0 && a.strip === b.strip);
    if (sameRow && !joined && gap >= -0.5 && gap < CTL_GAP - 0.5) tight.push(`${a.label} ${gap.toFixed(1)}px from ${b.label}`);
  }
  const small = boxes.filter(b => b.minText < MIN_TEXT).map(b => `${b.label} has ${b.minText}px text`);
  return { small, wrong, overlaps, tight, cut: boxes.filter(b => b.cut).map(b => b.label), unnamed };
}

export function checkPopups(boxes: Box[]): void {
  const popups = boxes.filter(b => b.popup).sort((a, b) => a.y - b.y);
  expect(popups.filter(b => b.paintedHeight < CONTROL_HEIGHT).map(b => b.label), 'popup tap height below 32px').toEqual([]);
  expect(popups.filter(b => b.minText < MIN_TEXT).map(b => b.label), 'popup text below the control minimum').toEqual([]);
  expect(popups.filter(b => b.cut).map(b => b.label), 'popup text is cut').toEqual([]);
  for (let i = 1; i < popups.length; i++) {
    const gap = popups[i]!.y - (popups[i - 1]!.y + popups[i - 1]!.h);
    expect(gap, 'popup stack gap (overlap is negative)').toBeGreaterThanOrEqual(POPUP_STACK_GAP - 0.5);
  }
}

/**
 * The control-size checks of one scenario (#1114), run on the page the pixel compare already used.
 * It lays stages flat and resizes the viewport, so it must run AFTER the screenshot.
 */
export async function checkControlSizes(page: Page, s: Scenario, info: TestInfo): Promise<void> {
  const { viewport } = info.project.use;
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
}

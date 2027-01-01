import { expect, test } from '../support/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { openCase } from './open-case';

/**
 * Touch hit areas (#2014): under a coarse pointer every listed control reaches 44x44 px where its neighbours leave room.
 * Where a neighbour sits closer, the hit area stops at the midpoint of the gap: it touches the neighbour's hit area and
 * never overlaps it. Hit areas are measured from geometry (border box plus the `::before` extender) and confirmed by
 * hit tests just inside each edge, so an ancestor clip that eats the extender fails too.
 */
const LISTED = '.pclose,.helpbtn,.home-icon,.chip,.swt,.dd-btn,[role=tab],.legal-links a,.news-step,.strip-opt,:is(.menu-style,.board,.po-card) :is(.btn,.actions button),.menu-style :is(select,input:is([type=range],[type=text],[type=email],:not([type]))),.item-bar-row button,#m-inventory .rarity-filter-trigger,.home-top .pfpill,.home-top .gold-chip,body:has(#m-step1:not([hidden])) #settings-button,.ach-claim';
/** Per test title: controls that reach the full 44 px height, not only a neighbour's edge. The home's top row (#3080), Credits,
    the gold to collect and the filter of the achievements (#3088). */
const FULL_HEIGHT: Record<string, string[]> = {
  'home-pad-navigation': ['#m-profile1', '#m-gold', '#settings-button'],
  'settings-default': ['#settings-credits'],
  'quests-daily-claimable-mobile': ['.ach-claim'],
  'wardrobe-variant-bar bar-open': ['#inv-no', '#inv-buy'],
  'wardrobe-preview-purchase affordable': ['#inv-no', '#inv-buy'],
  'goals-tabs #goals-tab-ach': ['.ach-claim', '#pf-achfilter'],
  // The Alerts tab and the offer of messages (#3210).
  'settings-alerts on': ['#al-test'],
  'settings-alerts guest': ['#al-signin'],
  'push-offer waiting': ['#po-no', '#po-yes'],
  'push-offer request': ['#po-no', '#po-yes'],
};
// A case with a click opens that view first (onboarding: the profile and login views end the card with the legal links);
// `wait` lets the screen's own refresh run first (the weekend popup rewrites its texts every second).
type Case = string | { id: string; click?: string; wait?: number; state?: string };
const GOALS: Case[] = ['quests-daily-claimable-mobile', 'goals-tabs', { id: 'goals-tabs', click: '#goals-tab-ach' }];
const CASES: Case[] = ['settings-default', ...['input', 'display', 'sound'].map(tab => ({ id: 'settings-default', click: `#settings-tab-${tab}` })),
  // Tilt slider, touch jump strip and Recalibrate.
  { id: 'settings-tilt-permission', click: '#settings-tab-input' },
  'account-session', 'profile-settings', 'profile-new', 'weekly-event-supported', 'home-news', 'home-pad-navigation', 'news-steps', 'legal-links', ...GOALS,
  'pause-actions', 'team-setup', 'team-room', { id: 'online-status-views', state: 'host-waiting' }, 'replays-list', 'career-fresh', { id: 'wardrobe-variant-bar', state: 'bar-open' }, { id: 'wardrobe-preview-purchase', state: 'affordable' },   // screens and boards of #3078
  'onboarding', { id: 'onboarding', click: '#ob-new' }, { id: 'onboarding', click: '#ob-login' }, { id: 'weekend-bonus-home-open', wait: 1500 },
  { id: 'settings-alerts', state: 'on' }, { id: 'settings-alerts', state: 'guest' }, { id: 'push-offer', state: 'waiting' }, { id: 'push-offer', state: 'request' }];
// On the smallest phone the gold to collect stands on the second line of a quest, beside the bar.
// The friends list and the cup room are measured where their content does not scroll by a few pixels.
const VIEWPORTS = [{ width: 390, height: 844, cases: [...CASES, 'friends'] }, { width: 844, height: 390, cases: [...CASES, 'cup-room-host'] }, { width: 320, height: 568, cases: GOALS }];

interface Box { left: number; top: number; right: number; bottom: number }
interface InView { visible: Box; hit: Box; clip: Box }
interface Measured { name: string; listed: boolean; half: { x: number; y: number }; visible: Box; hit: Box; inView?: InView; probes: Array<{ x: number; y: number; ok: boolean; at: string }> }

for (const { cases, ...viewport } of VIEWPORTS) test.describe(`touch hit areas ${viewport.width}x${viewport.height}`, () => {
  test.use({ hasTouch: true, viewport });
  for (const entry of cases) { const title = typeof entry === 'string' ? entry : `${entry.id} ${entry.state ?? entry.click ?? `after ${entry.wait} ms`}`; test(title, async ({ page }) => {
    const { id, click, wait, state }: Exclude<Case, string> = typeof entry === 'string' ? { id: entry } : entry;
    await openCase(page, id, { frame: true, query: state ? `&state=${state}` : '&verify=off' });
    if (click) await page.locator(click).click();
    if (wait) await page.waitForTimeout(wait);
    // A label write on the button itself (textContent) drops the span that carries the close X's extender.
    expect(await page.evaluate(() => [...document.querySelectorAll('.pclose')].filter(x => !x.closest('[hidden]') && !x.querySelector(':scope > .x-label')).map(x => x.outerHTML.slice(0, 120))),
      'close X without its .x-label span').toEqual([]);
    expect(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), 'coarse pointer').toBe(true);
    // Entry animations (the home rail flies in, scaled) move and shrink the boxes: measure the settled layout.
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map(a => a.finished.catch(() => undefined))));
    const items = await page.evaluate(async (listedSelector): Promise<Measured[]> => {
      const interactive = 'button,a[href],input,select,textarea,summary,[role=tab],[role=switch],[role=button]';
      const shown = (el: Element): boolean => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.pointerEvents !== 'none' && !el.closest('[hidden],[inert]');
      };
      const describe = (el: Element): string => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].map(c => `.${c}`).join('')}`;
      // The extender may sit on the control itself or on its label child (the close X draws its glyph with its own pseudos).
      const extenders = (el: Element): Box[] => [el, ...el.querySelectorAll(':scope > .x-label')].flatMap(host => {
        const p = getComputedStyle(host, '::before');
        if (p.content === 'none' || p.position !== 'absolute') return [];
        const box = el.getBoundingClientRect(), hs = getComputedStyle(el);
        const pad = { left: box.left + parseFloat(hs.borderLeftWidth), top: box.top + parseFloat(hs.borderTopWidth),
          right: box.right - parseFloat(hs.borderRightWidth), bottom: box.bottom - parseFloat(hs.borderBottomWidth) };
        return [{ left: pad.left + parseFloat(p.left), top: pad.top + parseFloat(p.top), right: pad.right - parseFloat(p.right), bottom: pad.bottom - parseFloat(p.bottom) }];
      });
      const up = (n: Element): Element | null => {
        const position = getComputedStyle(n).position;
        return position === 'fixed' ? null : position === 'absolute' ? (n as HTMLElement).offsetParent : n.parentElement;
      };
      // Ancestors that clip (scroll containers, the tab row's sideways clip) cut the hit area at their padding box.
      const clipOf = (el: Element): Box => {
        const c = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        // Follow the containing-block chain: an absolutely positioned control (the close X) skips the scrollers between it and
        // its positioned ancestor, which do not clip it.
        for (let n = up(el); n; n = up(n)) {
          const s = getComputedStyle(n), r = n.getBoundingClientRect();
          const box = { left: r.left + n.clientLeft, top: r.top + n.clientTop, right: r.left + n.clientLeft + n.clientWidth, bottom: r.top + n.clientTop + n.clientHeight };
          if (s.overflowX !== 'visible') { c.left = Math.max(c.left, box.left); c.right = Math.min(c.right, box.right); }
          if (s.overflowY !== 'visible') { c.top = Math.max(c.top, box.top); c.bottom = Math.min(c.bottom, box.bottom); }
        }
        return c;
      };
      const hitBox = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return extenders(el).reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }),
          { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      };
      const cut = (b: Box, c: Box): Box => ({ left: Math.max(b.left, c.left), top: Math.max(b.top, c.top), right: Math.min(b.right, c.right), bottom: Math.min(b.bottom, c.bottom) });
      // The half gap a dense layout declares for its controls (touch-hit.css), 0 when unset.
      const halfOf = (el: Element): { x: number; y: number } => {
        const s = getComputedStyle(el);
        return { x: parseFloat(s.getPropertyValue('--hit-half-x')) || 0, y: parseFloat(s.getPropertyValue('--hit-half-y')) || 0 };
      };
      // Overlap and touching use unclipped boxes, all at one scroll position. Then each listed control that is cut off is
      // scrolled into view for its size, clip edges and hit tests, so a scroller's edge does not stand in for a short extender.
      const controls = [...document.querySelectorAll(interactive)].filter(shown);
      const measured: Measured[] = controls.map(el => {
        const r = el.getBoundingClientRect();
        return { name: describe(el), listed: el.matches(listedSelector), visible: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, hit: hitBox(el),
          half: halfOf(el), probes: [] };
      });
      for (const [i, el] of controls.entries()) {
        if (!measured[i].listed) continue;
        // Scroll only a control that is cut off: centring every control would slide some under a sticky header (the profile's).
        const seen = el.getBoundingClientRect(), clip = clipOf(el);
        // A sticky footer lies over the rows that scroll under it (the Goals list, #3255): a control behind it is cut off too.
        const foot = el.closest('.cv')?.querySelector<HTMLElement>(':scope > .actions:not([hidden])');
        const floor = foot && !foot.contains(el) ? foot.getBoundingClientRect().top : Infinity;
        if (seen.top < Math.max(0, clip.top) || seen.bottom > Math.min(innerHeight, clip.bottom, floor) || seen.left < Math.max(0, clip.left) || seen.right > Math.min(innerWidth, clip.right)) {
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        }
        const r = el.getBoundingClientRect(), clipNow = clipOf(el), hit = cut(hitBox(el), clipNow), cx = (hit.left + hit.right) / 2, cy = (hit.top + hit.bottom) / 2;
        measured[i].inView = { visible: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, hit, clip: clipNow };
        // 2 px inside each edge: WebKit snaps fractional boxes, so 1 px inside a touching edge can land in the neighbour.
        measured[i].probes = [{ x: cx, y: hit.top + 2 }, { x: cx, y: hit.bottom - 2 }, { x: hit.left + 2, y: cy }, { x: hit.right - 2, y: cy }]
          .filter(p => p.x >= 0 && p.y >= 0 && p.x < innerWidth && p.y < innerHeight)
          .map(p => { const at = document.elementFromPoint(p.x, p.y); return { ...p, ok: !!at && (at === el || el.contains(at)), at: at ? describe(at) : 'nothing' }; });
      }
      return measured;
    }, LISTED);

    const nested = (a: Box, b: Box): boolean => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
    const overlap = (a: Box, b: Box): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const listed = items.filter(item => item.listed);
    expect(listed.length, `${id}: listed controls on screen`).toBeGreaterThan(0);
    const problems: string[] = [], short: string[] = [];
    for (const control of FULL_HEIGHT[title] ?? []) {
      const heights = listed.filter(item => item.name.includes(control)).map(({ inView }) => inView!.hit.bottom - inView!.hit.top);
      expect(heights.length, `${control} on screen`).toBeGreaterThan(0);
      expect(Math.min(...heights), `${control} touch height`).toBeGreaterThanOrEqual(43.5);
    }
    const foot = await page.locator('.inv-foot').filter({ visible: true }).boundingBox({ timeout: 100 }).catch(() => null);
    for (const item of listed) {
      for (const p of item.probes) if (!p.ok) problems.push(`${item.name}: hit test at ${p.x.toFixed(1)},${p.y.toFixed(1)} misses the control (hits ${p.at})`);
      for (const other of items) {
        // A control nested in another interactive box is a containment, not a neighbour; boxes that already overlap without
        // extenders are a layout matter, not this check's.
        if (other === item || nested(item.visible, other.visible) || nested(other.visible, item.visible) || overlap(item.visible, other.visible)) continue;
        // The wardrobe's footer lies over its item list (#3262): a tile whose box reaches under the footer is no neighbour of a
        // footer button, and the button's own hit tests above prove that it takes the taps.
        if (foot && other.name.startsWith('button.inv-main') && other.visible.bottom > foot.y && item.visible.top >= foot.y) continue;
        if (overlap(item.hit, other.hit)) problems.push(`${item.name} hit area overlaps ${other.name}`);
      }
      const view = item.inView ?? { visible: item.visible, hit: item.hit, clip: item.hit };
      const w = view.hit.right - view.hit.left, h = view.hit.bottom - view.hit.top;
      // Below 44 px on an axis is allowed only when, on one side of that axis, the hit area reaches the nearest neighbour:
      // its hit area, or the midpoint of the gap when that neighbour has no extender of its own.
      const seen: string[] = [];
      const touches = (axis: 'x' | 'y'): string | undefined => {
        const [lo, hi, crossLo, crossHi] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] as const : ['top', 'bottom', 'left', 'right'] as const;
        const near = items.filter(other => other !== item && !nested(item.visible, other.visible) && !nested(other.visible, item.visible)
          && Math.min(item.hit[crossHi], other.hit[crossHi]) > Math.max(item.hit[crossLo], other.hit[crossLo]));
        for (const side of ['before', 'after'] as const) {
          const beyond = near.filter(o => side === 'after' ? o.visible[lo] >= item.visible[hi] - 0.5 : o.visible[hi] <= item.visible[lo] + 0.5);
          const gap = (o: Measured): number => side === 'after' ? o.visible[lo] - item.visible[hi] : item.visible[lo] - o.visible[hi];
          const nearest = beyond.sort((a, b) => gap(a) - gap(b))[0];
          if (!nearest) continue;
          const edge = side === 'after' ? item.hit[hi] : item.hit[lo], theirs = side === 'after' ? nearest.hit[lo] : nearest.hit[hi];
          const mid = side === 'after' ? (item.visible[hi] + nearest.visible[lo]) / 2 : (item.visible[lo] + nearest.visible[hi]) / 2;
          if (Math.abs(edge - theirs) <= 1 || Math.abs(edge - mid) <= 1) return nearest.name;
          seen.push(`${side} ${nearest.name}: gap ${gap(nearest).toFixed(1)}, edge ${edge.toFixed(1)}, theirs ${theirs.toFixed(1)}`);
        }
        return undefined;
      };
      // Or the axis keeps exactly the half gap its dense layout declares (rows whose height follows the label), or it ends at
      // the edge of a clipping ancestor (the top of a scrolling card).
      const declared = (axis: 'x' | 'y'): string | undefined => {
        const half = item.half[axis], size = axis === 'x' ? w : h, seen = axis === 'x' ? view.visible.right - view.visible.left : view.visible.bottom - view.visible.top;
        return half > 0 && Math.abs(size - (seen + 2 * half)) <= 1 ? `the layout's ${2 * half} px gap` : undefined;
      };
      const clipped = (axis: 'x' | 'y'): string | undefined => {
        const [lo, hi] = axis === 'x' ? ['left', 'right'] as const : ['top', 'bottom'] as const;
        return Math.abs(view.hit[lo] - view.clip[lo]) <= 1 || Math.abs(view.hit[hi] - view.clip[hi]) <= 1 ? 'a clip edge (scroller or screen)' : undefined;
      };
      for (const [axis, size] of [['x', w], ['y', h]] as const) if (size < 43) {
        const by = touches(axis) ?? declared(axis) ?? clipped(axis);
        if (by) short.push(`${item.name} ${w.toFixed(1)}x${h.toFixed(1)} (${axis === 'x' ? 'width' : 'height'} limited by ${by})`);
        else problems.push(`${item.name}: hit ${w.toFixed(1)}x${h.toFixed(1)}, ${axis === 'x' ? 'width' : 'height'} under 44 px with no touching neighbour (${seen.join('; ') || 'no neighbour'})`);
      }
    }
    if (short.length) test.info().annotations.push({ type: 'below-44', description: [...new Set(short)].join('\n') });
    // An extender must not make a card scroll: that shows its scroll fade over the controls (#2014, onboarding).
    const scrollers = await page.evaluate(() => [...document.querySelectorAll('.cv')].filter(el => !el.closest('[hidden]'))
      .filter(el => el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight < 20).map(el => `${el.id}: ${el.scrollHeight}/${el.clientHeight}`));
    expect(scrollers, 'cards that scroll by less than 20 px (an extender past the end)').toEqual([]);
    expect(problems, `${id} ${viewport.width}x${viewport.height}`).toEqual([]);
  }); }
});

test('the filter of the achievements looks the same with and without touch (#3088)', async ({ browser, baseURL, browserName }) => {
  const shots: PNG[] = [], sizes: number[] = [];
  for (const hasTouch of [false, true]) {
    const context = await browser.newContext({ baseURL, hasTouch, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }), page = await context.newPage();
    await openCase(page, 'goals-tabs', { frame: true, query: '&verify=off' });
    await page.locator('#goals-tab-ach').click();
    await page.mouse.move(0, 0);
    const row = (await page.locator('.ach-head').boundingBox())!;
    sizes.push((await page.locator('#pf-achfilter').boundingBox())!.height);
    shots.push(PNG.sync.read(await page.screenshot({ path: test.info().outputPath(`touch-${hasTouch}.png`), clip: { x: row.x - 4, y: row.y - 4, width: row.width + 8, height: row.height + 8 } })));
    await context.close();
  }
  expect(sizes[1]! - sizes[0]!, 'the control itself is higher on touch').toBeGreaterThan(0);
  const [mouse, touch] = shots as [PNG, PNG];
  expect([touch.width, touch.height]).toEqual([mouse.width, mouse.height]);
  // Safari smooths the outer curve of a side without a border a little differently: two edge pixels at each end (#3078).
  expect(pixelmatch(mouse.data, touch.data, undefined, mouse.width, mouse.height, { threshold: 0.1 }), 'different pixels, as the picture comparison counts them').toBeLessThanOrEqual(browserName === 'webkit' ? 4 : 0);
});

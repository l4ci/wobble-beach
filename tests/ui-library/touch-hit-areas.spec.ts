import { expect, test } from '@playwright/test';
import { openCase } from './open-case';

/**
 * Touch hit areas (#2014): under a coarse pointer every listed control reaches 44x44 px where its neighbours leave room.
 * Where a neighbour sits closer, the hit area stops at the midpoint of the gap: it touches the neighbour's hit area and
 * never overlaps it. Hit areas are measured from geometry (border box plus the `::before` extender) and confirmed by
 * hit tests just inside each edge, so an ancestor clip that eats the extender fails too.
 */
const LISTED = '.pclose,.event-close,.helpbtn,.home-icon,.chip,.swt,.dd-btn,[role=tab],.legal-links a,.news-step';
const CASES = ['settings-default', 'profile-tabs', 'profile-settings', 'weekly-event-supported', 'home-news', 'news-steps', 'legal-links'];
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 844, height: 390 }];

interface Box { left: number; top: number; right: number; bottom: number }
interface Measured { name: string; listed: boolean; visible: Box; hit: Box; probes: Array<{ x: number; y: number; ok: boolean }> }

for (const viewport of VIEWPORTS) test.describe(`touch hit areas ${viewport.width}x${viewport.height}`, () => {
  test.use({ hasTouch: true, viewport });
  for (const id of CASES) test(id, async ({ page }) => {
    await openCase(page, id, { frame: true, query: '&verify=off' });
    expect(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), 'coarse pointer').toBe(true);
    const items = await page.evaluate((listedSelector): Measured[] => {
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
      return [...document.querySelectorAll(interactive)].filter(shown).map(el => {
        const r = el.getBoundingClientRect();
        const visible = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        const hit = extenders(el).reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }), visible);
        const listed = el.matches(listedSelector);
        const cx = (hit.left + hit.right) / 2, cy = (hit.top + hit.bottom) / 2;
        const points = listed ? [{ x: cx, y: hit.top + 1 }, { x: cx, y: hit.bottom - 1 }, { x: hit.left + 1, y: cy }, { x: hit.right - 1, y: cy }] : [];
        const probes = points.filter(p => p.x >= 0 && p.y >= 0 && p.x < innerWidth && p.y < innerHeight)
          .map(p => { const at = document.elementFromPoint(p.x, p.y); return { ...p, ok: !!at && (at === el || el.contains(at)) }; });
        return { name: describe(el), listed, visible, hit, probes };
      });
    }, LISTED);

    const nested = (a: Box, b: Box): boolean => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
    const overlap = (a: Box, b: Box): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const listed = items.filter(item => item.listed);
    expect(listed.length, `${id}: listed controls on screen`).toBeGreaterThan(0);
    const problems: string[] = [], short: string[] = [];
    for (const item of listed) {
      for (const p of item.probes) if (!p.ok) problems.push(`${item.name}: hit test at ${p.x.toFixed(1)},${p.y.toFixed(1)} misses the control`);
      for (const other of items) {
        // A control nested in another interactive box (a tab inside its row) is a containment, not a neighbour.
        if (other === item || nested(item.visible, other.visible) || nested(other.visible, item.visible)) continue;
        if (overlap(item.hit, other.hit)) problems.push(`${item.name} hit area overlaps ${other.name}`);
      }
      const w = item.hit.right - item.hit.left, h = item.hit.bottom - item.hit.top;
      // Below 44 px on an axis is allowed only when a neighbour's hit area touches one side of that axis.
      const touches = (axis: 'x' | 'y'): string | undefined => items.find(other => other !== item && !nested(item.visible, other.visible) && !nested(other.visible, item.visible) && (axis === 'x'
        ? Math.min(item.hit.bottom, other.hit.bottom) > Math.max(item.hit.top, other.hit.top) && (Math.abs(other.hit.left - item.hit.right) <= 1 || Math.abs(item.hit.left - other.hit.right) <= 1)
        : Math.min(item.hit.right, other.hit.right) > Math.max(item.hit.left, other.hit.left) && (Math.abs(other.hit.top - item.hit.bottom) <= 1 || Math.abs(item.hit.top - other.hit.bottom) <= 1)))?.name;
      for (const [axis, size] of [['x', w], ['y', h]] as const) if (size < 43.5) {
        const by = touches(axis);
        if (by) short.push(`${item.name} ${w.toFixed(1)}x${h.toFixed(1)} (${axis === 'x' ? 'width' : 'height'} limited by ${by})`);
        else problems.push(`${item.name}: hit ${w.toFixed(1)}x${h.toFixed(1)}, ${axis === 'x' ? 'width' : 'height'} under 44 px with no touching neighbour`);
      }
    }
    if (short.length) test.info().annotations.push({ type: 'below-44', description: [...new Set(short)].join('\n') });
    expect(problems, `${id} ${viewport.width}x${viewport.height}`).toEqual([]);
  });
});

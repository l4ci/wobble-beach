import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { toast } from '../../../src/ui/components/toast';
import type { UiContext } from '../../../src/ui/context';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
// #1962: the home mounts the UTC weekend notice on Saturday and Sunday; pin a Thursday so the fake document needs no createElement.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-11-19T12:00:00Z')); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let html = '';
  function node() {
    const listeners = new Map<string, () => void>();
    const classes = new Set<string>();
    return { hidden: true, disabled: false, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {},
      classes, classList: { toggle: (c: string, on?: boolean) => { if (on) classes.add(c); else classes.delete(c); } },
      setAttribute() {}, removeAttribute() {},
      addEventListener: (event: string, handler: () => void) => listeners.set(event, handler), fire: (event: string) => listeners.get(event)?.(),
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  stubDocument({ addEventListener() {}, getElementById: get, querySelector: () => null });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}
function context(profile: object | null, inventory = true) {
  const openInventory = vi.fn();
  const ctx = { admin: undefined, router: { show: vi.fn() }, session: { profile, stats: {} }, query: { features: { inventory, replays: true, achievements: true } }, actions: { openInventory }, deviceEnv: () => ({ hasFine: true, hasCoarse: false, gamepads: [] }) } as unknown as UiContext;
  return { ctx, openInventory };
}

describe('471 Wardrobe entry in the bottom bar (#1126)', () => {
  it('is the first bar entry, labelled Umkleide, and the old text link is gone', () => {
    const d = dom(); mountMainMenu(d.root, context(null).ctx);
    const html = d.html();
    expect(html).not.toContain('id="m-wardrobe"');
    expect(html.indexOf('id="m-inv1"')).toBeGreaterThan(html.indexOf('<nav class="home-nav'));
    expect(html.indexOf('id="m-inv1"')).toBeLessThan(html.indexOf('id="m-playbig"'));
    expect(html.slice(html.indexOf('id="m-inv1"'), html.indexOf('id="m-playbig"'))).toContain('data-i18n="menu.main.wardrobe"');
  });
  it('is locked without a profile and opens the inventory with one', () => {
    const d = dom(), c = context(null); mountMainMenu(d.root, c.ctx);
    expect(d.get('m-inv1').classes.has('locked')).toBe(true);
    d.get('m-inv1').fire('click'); expect(c.openInventory).not.toHaveBeenCalled(); expect(toast).toHaveBeenCalledOnce();
    const d2 = dom(), c2 = context({ id: 'p' }); mountMainMenu(d2.root, c2.ctx);
    expect(d2.get('m-inv1').classes.has('locked')).toBe(false);
    d2.get('m-inv1').fire('click'); expect(c2.openInventory).toHaveBeenCalledOnce();
  });
  it('is hidden in purist mode and follows the toggle without a reload', () => {
    const d = dom(); mountMainMenu(d.root, context(null, false).ctx);
    expect(d.get('m-inv1').style.display).toBe('none');
    const d2 = dom(), c = context({ id: 'p' }); const handle = mountMainMenu(d2.root, c.ctx);
    const features = c.ctx.query.features as { inventory: boolean };
    handle.render(); expect(d2.get('m-inv1').style.display).toBe('');
    features.inventory = false; handle.render(); expect(d2.get('m-inv1').style.display).toBe('none');
    features.inventory = true; handle.render(); expect(d2.get('m-inv1').style.display).toBe('');
  });
});

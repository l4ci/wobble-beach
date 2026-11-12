import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { toast } from '../../../src/ui/components/toast';
import type { UiContext } from '../../../src/ui/context';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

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
  vi.stubGlobal('document', { addEventListener() {}, getElementById: get, querySelector: () => null });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}
function context(profile: object | null, inventory = true) {
  const openInventory = vi.fn();
  const ctx = { admin: undefined, router: { show: vi.fn() }, session: { profile }, query: { features: { inventory, replays: true, achievements: true } }, actions: { openInventory }, deviceEnv: () => ({ hasFine: true, hasCoarse: false, gamepads: [] }) } as unknown as UiContext;
  return { ctx, openInventory };
}

describe('471 Wardrobe text entry on the main menu', () => {
  it('sits after the mode row and before the dock wardrobe icon in DOM order', () => {
    const d = dom(); mountMainMenu(d.root, context(null).ctx);
    const html = d.html(), at = (s: string) => html.indexOf(s);
    expect(at('id="m-wardrobe"')).toBeGreaterThan(html.lastIndexOf('data-quick='));
    expect(at('id="m-wardrobe"')).toBeLessThan(at('id="m-inv1"'));
  });
  it('is locked without a profile and opens the inventory with one', () => {
    const d = dom(), c = context(null); mountMainMenu(d.root, c.ctx);
    expect(d.get('m-wardrobe').classes.has('locked')).toBe(true);
    d.get('m-wardrobe').fire('click'); expect(c.openInventory).not.toHaveBeenCalled(); expect(toast).toHaveBeenCalledOnce();
    const d2 = dom(), c2 = context({ id: 'p' }); mountMainMenu(d2.root, c2.ctx);
    expect(d2.get('m-wardrobe').classes.has('locked')).toBe(false);
    d2.get('m-wardrobe').fire('click'); expect(c2.openInventory).toHaveBeenCalledOnce();
  });
  it('is hidden together with the icon in purist mode', () => {
    const d = dom(); mountMainMenu(d.root, context(null, false).ctx);
    expect(d.get('m-wardrobe').style.display).toBe('none');
    expect(d.get('m-inv1').style.display).toBe('none');
  });
  it('follows the purist toggle without a reload, hiding and restoring the entry with the icon', () => {
    const d = dom(), c = context({ id: 'p' }); const handle = mountMainMenu(d.root, c.ctx);
    const features = c.ctx.query.features as { inventory: boolean };
    handle.render(); expect([d.get('m-wardrobe').style.display, d.get('m-inv1').style.display]).toEqual(['', '']);
    features.inventory = false; handle.render();
    expect([d.get('m-wardrobe').style.display, d.get('m-inv1').style.display]).toEqual(['none', 'none']);
    features.inventory = true; handle.render();
    expect([d.get('m-wardrobe').style.display, d.get('m-inv1').style.display]).toEqual(['', '']);
  });
});

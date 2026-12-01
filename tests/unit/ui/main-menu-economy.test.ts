import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';
import { newProfileStats } from '../../../src/profile/model';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let html = '';
  function node() {
    const classes = new Set<string>(), attrs = new Map<string, string>();
    return { appendChild() {}, remove() {}, hidden: true, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {} as Record<string, string>,
      classes, attrs, classList: { toggle: (c: string, on?: boolean) => { if (on) classes.add(c); else classes.delete(c); } },
      setAttribute: (k: string, v: string) => { attrs.set(k, v); }, getAttribute: (k: string) => attrs.get(k) ?? null, removeAttribute() {},
      addEventListener() {}, focus() {}, contains: () => false, closest: () => null,
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { createElement: node, getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}

// #1346 T4: the home gold chip shows the server's gold while its economy is live, and a note for results not booked yet.
function mount(economy?: { shown(id: string): { gold: number; xp: number; pending: number } | null }) {
  const d = dom();
  const ctx = {
    router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: { ...newProfileStats(), gold: 42 } }, purist: false },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: true, accountNudges: true } },
    actions: { showSettings: vi.fn() }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
    ...(economy ? { economy } : {}),
  } as unknown as UiContext;
  const handle = mountMainMenu(d.root, ctx);
  handle.render();
  return { d, handle };
}

describe('1346 gold chip with the server economy', () => {
  it('without the port or while the economy is not live: the profile gold, no note', () => {
    for (const m of [mount(), mount({ shown: () => null })]) {
      expect(m.d.get('m-gold-n').textContent).toBe('42');
      expect(m.d.get('m-gold-pending').hidden).toBe(true);
      expect(m.d.get('m-gold').attrs.get('aria-label')).toBe(`${t('screens.common.gold', { n: 42 })}, ${t('menu.main.shop')}`);
    }
  });
  it('live: the server balance and no note while nothing waits', () => {
    const m = mount({ shown: () => ({ gold: 300, xp: 5, pending: 0 }) });
    expect(m.d.get('m-gold-n').textContent).toBe('300');
    expect(m.d.get('m-gold-pending').hidden).toBe(true);
  });
  it('live with waiting results: the note names the gold estimate and the chip name carries it', () => {
    let pending = 12;
    const m = mount({ shown: () => ({ gold: 300, xp: 5, pending }) });
    expect(m.d.get('m-gold-pending').hidden).toBe(false);
    expect(m.d.get('m-gold-pending').textContent).toBe(t('screens.menu.goldPending', { n: 12 }));
    expect(m.d.get('m-gold').attrs.get('aria-label')).toContain(t('screens.menu.goldPending', { n: 12 }));
    pending = 0; m.handle.render();
    expect(m.d.get('m-gold-pending').hidden).toBe(true);
    expect(m.d.get('m-gold-pending').textContent).toBe('');
  });
});

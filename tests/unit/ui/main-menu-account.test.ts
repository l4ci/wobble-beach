import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import type { UiContext } from '../../../src/ui/context';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let html = '';
  function node() {
    const classes = new Set<string>(), attrs = new Map<string, string>();
    return { hidden: true, textContent: '', innerHTML: '', style: { display: '' }, title: '', dataset: {} as Record<string, string>,
      classes, attrs, classList: { toggle: (c: string, on?: boolean) => { if (on) classes.add(c); else classes.delete(c); } },
      setAttribute: (k: string, v: string) => { attrs.set(k, v); }, getAttribute: (k: string) => attrs.get(k) ?? null, removeAttribute() {},
      addEventListener() {}, focus() {}, contains: () => false, closest: () => null,
      querySelectorAll: () => [], querySelector: () => node(), insertAdjacentHTML: (_p: string, h: string) => { html += h; for (const m of h.matchAll(/id="([^"]+)"/g)) get(m[1]); } };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { getElementById: get, querySelector: () => null, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  return { get, html: () => html, root: node() as unknown as HTMLElement };
}

function mount(opts: { enabled: boolean; signedIn?: boolean; previousVisit?: string; ready?: boolean; nudges?: boolean; label?: string; }) {
  const d = dom();
  const pill = d.get('m-profile1');
  const ctx = {
    admin: undefined, router: { show: vi.fn() }, session: { profile: { id: 'p' }, newsRead: [], stats: {} },
    account: { ready: opts.ready ?? true, view: { enabled: opts.enabled, session: opts.signedIn ? { accountId: 'a', previousVisit: opts.previousVisit } : null }, open: vi.fn() },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, accountNudges: opts.nudges ?? true } },
    actions: {}, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
  } as unknown as UiContext;
  const handle = mountMainMenu(d.root, ctx);
  pill.dataset.label = opts.label ?? 'Volker · Level 1';
  handle.render();
  return { d, pill, handle, ctx };
}

it('942 hides the news badge until identity resolves, then uses the account visit day', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T12:00:00Z'));
  const m = mount({ enabled: true, ready: false });
  const badge = m.d.get('m-news-badge');
  expect(badge.hidden).toBe(true);
  const account = m.ctx.account! as { ready: boolean; view: { session: object | null } };
  account.view.session = { accountId: 'a', previousVisit: '2026-11-11T23:59:59Z' };
  account.ready = true;
  m.handle.render();
  expect(badge.textContent).toBe('5');
  expect(badge.hidden).toBe(false);
});

describe('523 account state on the profile pill', () => {
  it('has no account dock button', () => {
    expect(mount({ enabled: true }).d.html()).not.toContain('m-account1');
  });
  it('signed in: check class, name with state suffix', () => {
    const { pill } = mount({ enabled: true, signedIn: true });
    expect(pill.classes.has('account-signed-in')).toBe(true);
    expect(pill.classes.has('account-signed-out')).toBe(false);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · angemeldet');
  });
  it('signed out with nudges on: dot class and suffix', () => {
    const { pill } = mount({ enabled: true });
    expect(pill.classes.has('account-signed-out')).toBe(true);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · nicht angemeldet');
  });
  it('purist signed out: no class, suffix stays', () => {
    const { pill } = mount({ enabled: true, nudges: false, label: 'Volker' });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · nicht angemeldet');
  });
  it('service disabled: no class, name equals data-label', () => {
    const { pill } = mount({ enabled: false });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1');
  });
});

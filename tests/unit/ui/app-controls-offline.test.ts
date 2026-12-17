import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAppControls } from '../../../src/ui/components/app-controls';
import type { EconomyPorts } from '../../../src/ui/contracts/economy';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';

type AppControlsCtx = Parameters<typeof mountAppControls>[1];

vi.mock('../../../src/ui/components/help-tip', () => ({ mountChipTip: () => ({ refresh() {}, close() {} }), dismissHelpTip() {} }));

afterEach(() => vi.unstubAllGlobals());

/** The toolbar with an offline indicator over a controlled economy; `update` is what each frame tick calls. */
function mount(economy: EconomyPorts) {
  const el = () => {
    const attrs = new Map<string, string>();
    return { hidden: true, disabled: false, title: '', textContent: '', id: '', offsetLeft: 0, offsetTop: 0, offsetWidth: 0, offsetHeight: 0,
      addEventListener() {}, prepend() {}, setAttribute: (k: string, v: string) => { attrs.set(k, v); }, removeAttribute: (k: string) => { attrs.delete(k); }, getAttribute: (k: string) => attrs.get(k) ?? null };
  };
  const nodes: Record<string, ReturnType<typeof el>> = { 'app-controls': el(), 'offline-indicator': el(), 'settings-button': el(), 'settings-unavailable': el(), menubtn: el() };
  stubDocument({ addEventListener() {}, getElementById: (id: string) => nodes[id] });
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  const ctx = fakePorts<AppControlsCtx>({ actions: { showSettings() {} }, session: { profile: { id: 'p1' } }, query: { online: { reach: 'ok' } }, cloud: { economy } });
  const controls = mountAppControls({ insertAdjacentHTML() {} } as unknown as HTMLElement, ctx);
  return { shown: () => { controls.update({ visible: true }); return !nodes['offline-indicator']!.hidden; } };
}

describe('offline indicator on an account device without a confirmed session (#2520)', () => {
  it('shows while the session is not confirmed and hides when it arrives, without a reload', () => {
    let mode: 'local' | 'live' | 'offline' = 'offline', unconfirmed = true;
    const t = mount({ shown: () => null, mode: () => mode, offline: () => false, unconfirmed: () => unconfirmed });
    expect(t.shown()).toBe(true);
    mode = 'live'; unconfirmed = false;
    expect(t.shown()).toBe(false);
  });

  it('a pending first read of a confirmed session still shows nothing (#1908)', () => {
    const t = mount({ shown: () => null, mode: () => 'offline', offline: () => false, unconfirmed: () => false });
    expect(t.shown()).toBe(false);
  });

  it('a guest device (local) shows nothing', () => {
    const t = mount({ shown: () => null, mode: () => 'local', offline: () => false, unconfirmed: () => false });
    expect(t.shown()).toBe(false);
  });
});

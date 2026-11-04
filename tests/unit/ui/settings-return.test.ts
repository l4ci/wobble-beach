import { afterEach, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { UiContext } from '../../../src/ui/context';

vi.mock('../../../src/ui/components/chips', () => ({ chips() {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips() {} }));
vi.mock('../../../src/ui/components/tilt-sensitivity', () => ({ mountTiltSensitivity: () => ({ render() {} }) }));
afterEach(() => vi.unstubAllGlobals());

it('Settings Back returns the captured token through the semantic command', () => {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners = new Map<string, () => void>();
    return { classList: { toggle() {} }, hidden: true, textContent: '', style: {}, disabled: false,
      addEventListener: (k: string, f: () => void) => listeners.set(k, f), click: () => listeners.get('click')?.(),
      querySelectorAll: () => [], querySelector: () => null,
      insertAdjacentHTML: (_p: string, html: string) => { for (const m of html.matchAll(/id="([^"]+)"/g)) nodes.set(m[1], node()); },
      append() {}, appendChild() {}, replaceChildren() {}, setAttribute() {}, focus() {},
    };
  }
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  vi.stubGlobal('document', { getElementById: get, createElement: node, activeElement: null });
  vi.stubGlobal('navigator', {});
  const back = vi.fn();
  const ctx = { router: { show: vi.fn() }, session: { fx: {}, profile: null }, query: { phase: 'menu', inputSelection: () => ({}) },
    actions: { returnFromSettings: back }, screens: { matchSetup: { render() {} } } } as unknown as UiContext;
  const settings = mountSettings(node() as unknown as HTMLElement, ctx);
  const token = { kind: 'screen', screen: 'm-online', profileIdentity: null };
  settings.show(token as never);
  get('m-settings-back').click();
  expect(back).toHaveBeenCalledExactlyOnceWith(token);
});

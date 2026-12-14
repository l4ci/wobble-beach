import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import { mountTiltHud } from '../../../src/ui/screens/tilt-hud';
import type { UiContext } from '../../../src/ui/context';
import { setLang } from '../../../src/i18n';
import { stubDocument } from './fake-dom';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

afterEach(() => { setLang('de'); vi.unstubAllGlobals(); });

function dom() {
  function node() {
    const listeners = new Map<string, () => void>();
    return {
      hidden: true, disabled: false, textContent: '', style: {}, id: '', classList: { add() {} },
      addEventListener: (name: string, callback: () => void) => listeners.set(name, callback),
      fire: (name: string) => listeners.get(name)?.(),
      querySelectorAll: () => [], querySelector: (selector: string): unknown => get(selector.slice(1)),
      insertAdjacentHTML: insert, append() {}, replaceChildren() {}, setAttribute() {},
    };
  }
  const nodes = new Map<string, ReturnType<typeof node>>();
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  function insert(_position: string, html: string) { for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); }
  stubDocument({ getElementById: get, createElement: node });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  return { get, root: node() as unknown as HTMLElement };
}

describe('Settings tilt calibration', () => {
  it.each(['de', 'en'] as const)('calls the injected calibration action once and announces the result in %s', lang => {
    setLang(lang);
    const d = dom(), recalibrateTilt = vi.fn();
    const ctx = { hasTilt: true, session: {}, query: { tiltReady: true }, actions: { recalibrateTilt } } as unknown as UiContext;
    mountSettings(d.root, ctx);
    expect(recalibrateTilt).not.toHaveBeenCalled();
    d.get('settings-tilt-calibrate').fire('click');
    expect(recalibrateTilt).toHaveBeenCalledOnce();
    expect(d.get('settings-tilt-status').textContent).toBe(lang === 'de' ? 'Neigung neu ausgerichtet.' : 'Tilt recalibrated.');
  });

  it.each([[false, true], [true, false]])('rechecks sensor availability %s and permission %s before calling the action', (hasTilt, tiltReady) => {
    const d = dom(), recalibrateTilt = vi.fn();
    mountSettings(d.root, { hasTilt, session: {}, query: { tiltReady }, actions: { recalibrateTilt } } as unknown as UiContext);
    d.get('settings-tilt-calibrate').fire('click');
    expect(recalibrateTilt).not.toHaveBeenCalled();
    expect(d.get('settings-tilt-status').textContent).toBe('');
  });
});

describe('tilt permission HUD', () => {
  it('shows only a needed permission prompt, retaining its click action', () => {
    const d = dom(), request = vi.fn();
    const hud = mountTiltHud(request);
    for (const [show, needed, hudHidden, permissionHidden] of [
      [false, false, true, true], [false, true, true, false],
      [true, false, true, true], [true, true, false, false],
    ]) {
      hud.update(show, needed);
      expect(d.get('tilthud').hidden).toBe(hudHidden);
      expect(d.get('tiltperm').hidden).toBe(permissionHidden);
    }
    d.get('tiltperm').fire('click'); expect(request).toHaveBeenCalledOnce();
  });
});

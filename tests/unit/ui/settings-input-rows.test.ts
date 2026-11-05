import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { UiContext } from '../../../src/ui/context';

afterEach(() => { vi.unstubAllGlobals(); });

function dom() {
  const nodes = new Map<string, Record<string, unknown>>();
  function node(): Record<string, unknown> {
    return {
      hidden: true, disabled: false, textContent: '', innerHTML: '', style: {}, className: '', id: '',
      addEventListener() {}, setAttribute() {}, append() {}, appendChild() {}, replaceChildren() {},
      querySelectorAll: () => [], querySelector: (s: string) => get(s.slice(1)),
      insertAdjacentHTML(_p: string, html: string) { for (const m of html.matchAll(/id="([^"]+)"/g)) get(m[1]); },
      isConnected: true, closest: () => null, classList: { toggle() {}, add() {}, remove() {} }, focus() {},
    };
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { getElementById: get, createElement: node, createTextNode: () => node(), activeElement: null });
  vi.stubGlobal('navigator', {});
  return { get, root: node() as unknown as HTMLElement };
}

function render(inputs: string[], caps: { hasTilt: boolean; hasCoarse: boolean }) {
  const d = dom();
  const ctx = {
    ...caps, hasFine: true, session: { tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null },
    query: { tiltReady: true, tiltDenied: false, inputSelection: () => inputs },
    actions: {}, profileActions: {}, router: { show() {} },
  } as unknown as UiContext;
  mountSettings(d.root, ctx).render();
  return d;
}

describe('Settings input-dependent rows', () => {
  it.each([
    [['tilt'], true, true], [['mouse'], true, false], [['tilt', 'touch'], true, true],
  ])('tilt rows for %j: visible=%s', (inputs, hasTilt, visible) => {
    const d = render(inputs, { hasTilt, hasCoarse: true });
    expect(d.get('settings-tilt').hidden).toBe(!visible);
    expect(d.get('settings-tilt-calibration').hidden).toBe(!visible);
  });

  it('never shows tilt rows without tilt support', () => {
    const d = render(['tilt'], { hasTilt: false, hasCoarse: true });
    expect(d.get('settings-tilt').hidden).toBe(true);
    expect(d.get('settings-tilt-calibration').hidden).toBe(true);
  });

  it.each([[['touch'], true, ''], [['mouse'], true, 'none'], [['touch'], false, 'none']])(
    'touch jump row for %j (coarse=%s) display=%j', (inputs, hasCoarse, display) => {
      const d = render(inputs, { hasTilt: true, hasCoarse });
      expect((d.get('r-tj').style as { display: string }).display).toBe(display);
    });
});

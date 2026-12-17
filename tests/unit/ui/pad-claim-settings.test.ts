import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings, type SettingsPorts } from '../../../src/ui/screens/settings';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));

afterEach(() => { vi.unstubAllGlobals(); });

/** A claim made in Settings (#2571) is saved: the control starts it, the report writes `padClaims` and saves. */
function mount(pads: number, saved?: [string, string]) {
  const clicks: (() => void)[] = [];
  const d = fakeDom({
    hidden: true,
    extend: id => {
      const children: unknown[] = []; let html = '';
      return {
        children, prepend: (...items: unknown[]) => { children.unshift(...items); }, contains: (c: unknown) => children.includes(c),
        get innerHTML() { return html; }, set innerHTML(v: string) { html = v; children.length = 0; },
        appendChild<T>(c: T) { children.push(c); return c; }, isConnected: true,
        ...(id === 'r-pad-claim' ? { querySelector: (sel: string) => sel === '.pad-claim-start' ? { addEventListener: (_e: string, h: () => void) => { clicks.length = 0; clicks.push(h); } } : null } : {}),
      };
    },
    document: { createTextNode: () => document.createElement('span') },
  });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  vi.stubGlobal('navigator', {});
  const s = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: {}, profile: null, purist: false, padClaims: saved } as unknown as SettingsPorts['session'];
  const savedAt: unknown[] = [];
  const claim = vi.fn<SettingsPorts['padClaim']['claim']>(() => () => {});
  const ctx = fakePorts<SettingsPorts>({
    hasTilt: false, hasCoarse: false, hasFine: true, hasGamepadApi: true, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: pads }),
    session: s, query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => ['gamepad'] },
    padClaim: { fallback: () => null, state: () => ({ needed: false, sides: saved ?? [null, null] }), claim },
    actions: { saveSettings: () => { savedAt.push(structuredClone(s.padClaims)); } }, profileActions: {}, router: { show() {} },
  });
  mountSettings(d.root, ctx).render();
  return { d, s, claim, savedAt, click: () => clicks[0]!() };
}

describe('pad side claim in Settings (#2571)', () => {
  it('the control starts a claim; the reported models are written to padClaims and saved', () => {
    const m = mount(2);
    expect(m.d.get('r-pad-claim').hidden).toBe(false);
    m.click();
    expect(m.claim).toHaveBeenCalledTimes(1);
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('capture');
    const [side, onClaimed] = m.claim.mock.calls[0];
    expect(side).toBe(0);
    onClaimed(['Pad B', 'Pad A']);
    expect(m.s.padClaims).toEqual(['Pad B', 'Pad A']);
    expect(m.savedAt).toEqual([['Pad B', 'Pad A']]);
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('idle');
    expect(m.d.get('r-pad-claim').innerHTML).toContain('Pad B');
  });
  it('two pads of one model are not saved and keep the older claim', () => {
    const m = mount(2, ['Pad A', 'Pad B']);
    m.click();
    m.claim.mock.calls[0][1](['Pad C', 'Pad C']);
    expect(m.s.padClaims).toEqual(['Pad A', 'Pad B']);
    expect(m.savedAt).toEqual([]);
  });
  it('B ends the claim without a write', () => {
    const m = mount(2);
    m.click();
    m.claim.mock.calls[0][2]();
    expect(m.s.padClaims).toBeUndefined();
    expect(m.savedAt).toEqual([]);
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('idle');
  });
});

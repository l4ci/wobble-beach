import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAppControls } from '../../../src/ui/components/app-controls';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';

type AppControlsCtx = Parameters<typeof mountAppControls>[1];

afterEach(() => vi.unstubAllGlobals());

/** Minimal DOM: the toolbar reports a settable box; the observers hand their callbacks back so a test can fire them. */
function mount() {
  const box = { offsetLeft: 12, offsetTop: 8, offsetWidth: 96, offsetHeight: 40 };
  const observers: Array<() => void> = [];
  const el = () => ({ hidden: false, disabled: false, title: '', textContent: '', id: '', addEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, prepend() {} });
  const nodes: Record<string, object> = { 'app-controls': Object.assign(el(), box), 'settings-button': el(), 'settings-unavailable': el(), menubtn: el() };
  stubDocument({ addEventListener() {}, getElementById: (id: string) => nodes[id] });
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { observers.push(cb); } observe() {} });
  vi.stubGlobal('MutationObserver', class { constructor(cb: () => void) { observers.push(cb); } observe() {} });
  const controls = mountAppControls({ insertAdjacentHTML() {} } as unknown as HTMLElement, fakePorts<AppControlsCtx>({ actions: { showSettings() {} } }));
  return { controls, box: nodes['app-controls'] as typeof box, invalidate: () => observers.forEach(cb => cb()) };
}

describe('toolbar obstruction bounds during a match', () => {
  it('reports the toolbar box padded by 4 px below, so the ball and blobs clear it', () => {
    const { controls } = mount();
    expect(controls.bounds()).toEqual({ x: 12, y: 8, right: 108, bottom: 52 });
  });
  it('reports nothing while the toolbar has no width (hidden or not laid out)', () => {
    const { controls, box } = mount();
    box.offsetWidth = 0;
    expect(controls.bounds()).toBeUndefined();
  });
  it('serves the cached box until an observer reports a geometry change', () => {
    const { controls, box, invalidate } = mount();
    const first = controls.bounds();
    box.offsetLeft = 40; box.offsetWidth = 120;
    expect(controls.bounds()).toBe(first);
    invalidate();
    expect(controls.bounds()).toEqual({ x: 40, y: 8, right: 160, bottom: 52 });
  });
});

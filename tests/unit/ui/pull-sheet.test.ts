import { afterEach, expect, it, vi } from 'vitest';
import { bindPullSheet } from '../../../src/ui/components/pull-sheet';
import { fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

/** The sheet's edge with its arrow; `drag` runs one pointer from the edge over `dy` pixels. */
function sheet(enabled = true, inPanel = false) {
  const windowListeners = new Map<string, (e: unknown) => void>();
  vi.stubGlobal('window', { addEventListener: (type: string, run: (e: unknown) => void) => windowListeners.set(type, run), removeEventListener: (type: string) => windowListeners.delete(type) });
  vi.stubGlobal('getComputedStyle', () => ({ zoom: '1' }));
  const { get } = fakeDom({ extend: () => ({ getBoundingClientRect: () => ({ height: 500 }) }) });
  let tall = false;
  const set = vi.fn((on: boolean) => { tall = on; });
  bindPullSheet({ edge: get('edge') as never, button: get('arrow') as never, sheet: get('sheet') as never, enabled: () => enabled, tall: () => tall, set });
  const at = (y: number, more = {}) => ({ pointerId: 1, isPrimary: true, button: 0, clientY: y, timeStamp: 0, ...more });
  const drag = (dy: number, end = 'pointerup') => {
    get('edge').fire('pointerdown', at(300, { target: { closest: (selector: string) => inPanel && selector.includes('.helppanel') ? {} : null } }));
    windowListeners.get('pointermove')?.(at(300 + dy));
    const during = get('sheet').style['--pull-h'];
    windowListeners.get(end)?.(at(300 + dy, { type: end }));
    return during;
  };
  return { get, set, drag, listeners: windowListeners };
}

it('the arrow raises and lowers the sheet', () => {
  const s = sheet();
  s.get('arrow').fire('click'); s.get('arrow').fire('click');
  expect(s.set.mock.calls).toEqual([[true], [false]]);
});
it('a drag moves the edge with the finger; the release decides by its direction', () => {
  const s = sheet();
  expect(s.drag(-120)).toBe('620px');
  expect(s.set).toHaveBeenLastCalledWith(true);
  expect(s.get('sheet').style['--pull-h'], 'the release hands the height back to the stylesheet').toBeUndefined();
  s.drag(90);
  expect(s.set).toHaveBeenLastCalledWith(false);
  expect(s.listeners.size, 'no listener stays behind').toBe(0);
});
it.each([['a short drag', -20, 'pointerup'], ['a cancelled drag', -200, 'pointercancel']])('%s keeps the position', (_name, dy, end) => {
  const s = sheet();
  s.drag(dy, end);
  expect(s.set).not.toHaveBeenCalled();
  expect(s.get('sheet').style['--pull-h']).toBeUndefined();
});
it('the click at the end of a drag does not turn the arrow', () => {
  const s = sheet(), stop = vi.fn();
  s.drag(-120);
  s.get('edge').fire('click', { detail: 1, timeStamp: 100, stopPropagation: stop, preventDefault() {} });
  expect(stop).toHaveBeenCalledOnce();
  s.get('edge').fire('click', { detail: 0, timeStamp: 120, stopPropagation: stop, preventDefault() {} });
  expect(stop, 'Enter is never dropped').toHaveBeenCalledOnce();
});
it('nothing happens where the sheet does not pull', () => {
  const s = sheet(false);
  expect(s.drag(-120)).toBeUndefined();
  expect(s.set).not.toHaveBeenCalled();
});
it('a drag that starts in a panel hanging from the edge does not pull', () => {
  const s = sheet(true, true);
  expect(s.drag(-120)).toBeUndefined();
  expect(s.set).not.toHaveBeenCalled();
});

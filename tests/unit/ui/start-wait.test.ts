import { afterEach, expect, it, vi } from 'vitest';
import { mountStartWait } from '../../../src/ui/components/start-wait';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/ui/components/spinner', () => ({ mountSpinner: () => ({ start: vi.fn(), stop: vi.fn() }) }));
vi.mock('../../../src/i18n', () => ({ t: () => 'Cancel' }));

function setup() {
  const nodes: Array<EventTarget & { hidden: boolean; focus: ReturnType<typeof vi.fn>; append: ReturnType<typeof vi.fn>; textContent: string; setAttribute: ReturnType<typeof vi.fn> }> = [];
  const opener = { focus: vi.fn(), isConnected: true };
  const keys = new EventTarget();
  vi.stubGlobal('addEventListener', keys.addEventListener.bind(keys));
  vi.stubGlobal('removeEventListener', keys.removeEventListener.bind(keys));
  stubDocument({ activeElement: opener, createElement: () => {
    const node = Object.assign(new EventTarget(), { hidden: false, focus: vi.fn(), append: vi.fn(), textContent: '', setAttribute: vi.fn() });
    nodes.push(node); return node;
  } });
  const cancel = vi.fn();
  const wait = mountStartWait({ append: vi.fn() } as unknown as HTMLElement, cancel);
  return { wait, cancel, nodes, keys, opener };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('reveals and focuses Cancel at 1000ms; hiding restores focus and resets the reveal timer', () => {
  vi.useFakeTimers(); const f = setup(); f.wait.show();
  const button = f.nodes.find(n => n.textContent === 'Cancel');
  expect(button, 'the wait contains a Cancel control').toBeDefined();
  expect(button!.hidden).toBe(true);
  vi.advanceTimersByTime(999); expect(button!.hidden).toBe(true);
  vi.advanceTimersByTime(1); expect(button!.hidden).toBe(false); expect(button!.focus).toHaveBeenCalledOnce();
  f.wait.hide(); expect(f.opener.focus).toHaveBeenCalledOnce();
  f.wait.show(); expect(button!.hidden).toBe(true);
  f.wait.hide(); vi.advanceTimersByTime(1000); expect(button!.hidden).toBe(true);
});

it.each(['Escape', 'Enter', ' '])('%s cancels after reveal and cannot reach underlying handlers', key => {
  vi.useFakeTimers(); const f = setup(); f.wait.show(); vi.advanceTimersByTime(1000);
  const below = vi.fn(); f.keys.addEventListener('keydown', below);
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
  f.keys.dispatchEvent(event);
  expect(f.cancel).toHaveBeenCalledOnce(); expect(below).not.toHaveBeenCalled(); expect(event.defaultPrevented).toBe(true);
  f.wait.hide();
});

it('Escape cancels before the delayed control appears; other early keys stay blocked', () => {
  vi.useFakeTimers(); const f = setup(); f.wait.show();
  for (const key of ['Enter', ' ', 'Tab']) f.keys.dispatchEvent(Object.assign(new Event('keydown'), { key }));
  expect(f.cancel).not.toHaveBeenCalled();
  f.keys.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  expect(f.cancel).toHaveBeenCalledOnce();
  f.wait.hide();
});

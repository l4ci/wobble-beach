import { afterEach, expect, it, vi } from 'vitest';
import { choiceStrip } from '../../../src/ui/components/choice-strip';
import { fakeDom } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());

it('draws one pressed button per value, named by its row, and reports every pick', () => {
  const { get } = fakeDom({ extend: () => {
    const children: unknown[] = [];
    return { children, appendChild<T>(child: T) { children.push(child); return child; } };
  } });
  const host = get('host') as unknown as HTMLElement, onPick = vi.fn();
  const buttons = () => host.children as unknown as { textContent: string; getAttribute(k: string): string | null; click(): void }[];
  const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] as const;
  choiceStrip(host, options, 'b', onPick, 'l-host');
  expect(host.getAttribute('role')).toBe('group');
  expect(host.getAttribute('aria-labelledby')).toBe('l-host');
  expect(buttons().map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['A', 'false'], ['B', 'true']]);
  buttons()[0].click(); buttons()[1].click();
  expect(onPick.mock.calls).toEqual([['a'], ['b']]);   // the chosen option reports too: the point sound plays its preview again
});

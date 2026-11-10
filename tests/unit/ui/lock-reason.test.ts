import { describe, expect, it } from 'vitest';
import { describeLock } from '../../../src/ui/components/lock-reason';

function fake(id = '') {
  const attrs = new Map<string, string>();
  const writes: string[] = [];
  let text = '';
  return {
    id, attrs, writes,
    get textContent() { return text; },
    set textContent(v: string) { text = v; writes.push(v); },
    setAttribute: (n: string, v: string) => { attrs.set(n, v); },
    removeAttribute: (n: string) => { attrs.delete(n); },
  };
}

describe('locked control description (#833)', () => {
  it('links the control to its reason while locked and clears it when unlocked', () => {
    const control = fake(), reason = fake('reason');
    describeLock(control as unknown as HTMLElement, reason as unknown as HTMLElement, 'Inventory: create a profile first');
    expect(control.attrs.get('aria-describedby')).toBe('reason');
    expect(reason.textContent).toBe('Inventory: create a profile first');
    describeLock(control as unknown as HTMLElement, reason as unknown as HTMLElement, null);
    expect(control.attrs.has('aria-describedby')).toBe(false);
    expect(reason.textContent).toBe('');
  });

  it('does not rewrite an unchanged reason', () => {
    const control = fake(), reason = fake('reason');
    for (let i = 0; i < 3; i++) describeLock(control as unknown as HTMLElement, reason as unknown as HTMLElement, 'x');
    expect(reason.writes).toEqual(['x']);
  });
});

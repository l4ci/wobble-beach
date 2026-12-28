import { describe, expect, it, vi } from 'vitest';
import { createDismissStack } from '../../../src/ui/dismiss-stack';

describe('createDismissStack: Back closes the topmost layer first (#2221 AC-1)', () => {
  it('Back closes only the top layer and reports it', () => {
    const stack = createDismissStack(), order: string[] = [];
    stack.push({ close: () => { order.push('popup'); return true; } });
    stack.push({ close: () => { order.push('tip'); return true; } });
    expect(stack.back()).toBe(true);
    expect(order).toEqual(['tip']);
    expect(stack.back()).toBe(true);
    expect(order).toEqual(['tip', 'popup']);
  });
  it('counts the layers the player sees, not a label or a panel of a closed screen', () => {
    const stack = createDismissStack(); let open = true;
    const off = stack.push({ close: () => true });
    stack.push({ close: () => false, seen: () => false }); stack.push({ close: () => open, seen: () => open });
    expect(stack.seen).toBe(2); open = false; expect(stack.seen).toBe(1); off(); expect(stack.seen).toBe(0);
  });
  it('an empty stack leaves Back to the screen', () => {
    expect(createDismissStack().back()).toBe(false);
  });
  it('a layer that closes nothing visible passes Back on to the next one', () => {
    const stack = createDismissStack(), popup = vi.fn(() => true), gone = vi.fn(() => false);
    stack.push({ close: popup });
    stack.push({ close: gone });
    expect(stack.back()).toBe(true);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(popup).toHaveBeenCalledTimes(1);
    expect(stack.back()).toBe(false);
  });
  it('a removed layer no longer takes Back; removing twice leaves the other layers', () => {
    const stack = createDismissStack(), popup = vi.fn(() => true), tip = vi.fn(() => true);
    stack.push({ close: popup });
    const remove = stack.push({ close: tip });
    remove(); remove();
    expect(stack.back()).toBe(true);
    expect(tip).not.toHaveBeenCalled();
    expect(popup).toHaveBeenCalledTimes(1);
  });
  it('pushing a layer of a kind closes the open one of that kind, not the others', () => {
    const stack = createDismissStack(), popup = vi.fn(() => true), first = vi.fn(() => true), second = vi.fn(() => true);
    stack.push({ close: popup });
    stack.push({ kind: 'help-tip', close: first });
    stack.push({ kind: 'help-tip', close: second });
    expect(first).toHaveBeenCalledTimes(1);
    expect(popup).not.toHaveBeenCalled();
    stack.back(); stack.back();
    expect(second).toHaveBeenCalledTimes(1);
    expect(popup).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });
});

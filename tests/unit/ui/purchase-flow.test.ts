import { describe, expect, it, vi } from 'vitest';
import { runPurchase } from '../../../src/ui/purchase-flow';

// #2099: one helper owns the sync-or-async answer of a buy port; screens only say what pending and done do.
describe('runPurchase', () => {
  const steps = () => ({ pending: vi.fn<() => void>(), done: vi.fn<(bought: boolean) => void>() });

  it.each([true, false])('a local answer (%s) finishes at once, with no pending step', bought => {
    const on = steps();
    runPurchase(bought, on);
    expect(on.pending).not.toHaveBeenCalled();
    expect(on.done).toHaveBeenCalledExactlyOnceWith(bought);
  });

  it.each([true, false])('a live answer shows pending first, then finishes with %s', async bought => {
    const on = steps();
    let answer!: (v: boolean) => void;
    runPurchase(new Promise<boolean>(r => { answer = r; }), on);
    expect(on.pending).toHaveBeenCalledOnce();
    expect(on.done).not.toHaveBeenCalled();
    answer(bought);
    await Promise.resolve();
    expect(on.done).toHaveBeenCalledExactlyOnceWith(bought);
    expect(on.pending).toHaveBeenCalledOnce();
  });
});

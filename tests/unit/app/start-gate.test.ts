import { describe, expect, it, vi } from 'vitest';
import { startGate } from '../../../src/app/start-gate';

/** A wait whose settle the test decides, and the three outcomes it can reach. */
function waitFor<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const until = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  const w = { run: vi.fn<(v: T | null) => void>(), failed: vi.fn<(e: unknown) => void>(), superseded: vi.fn<() => void>() };
  return { until, resolve, reject, w };
}
const flush = () => new Promise<void>(r => { setTimeout(r, 0); });

describe('startGate: one wait and one staleness rule for every start (#2203)', () => {
  it('runs a current start with what the wait settled to', async () => {
    const { until, resolve, w } = waitFor<string>();
    startGate(() => true)(until, w);
    expect(w.run).not.toHaveBeenCalled();
    resolve('cert'); await flush();
    expect(w.run).toHaveBeenCalledExactlyOnceWith('cert');
    expect(w.failed).not.toHaveBeenCalled();
    expect(w.superseded).not.toHaveBeenCalled();
  });

  it('reports a failed load of a current start', async () => {
    const { until, reject, w } = waitFor<void>();
    const error = new TypeError('Importing a module script failed.');
    startGate(() => true)(until, w);
    reject(error); await flush();
    expect(w.failed).toHaveBeenCalledExactlyOnceWith(error);
    expect(w.run).not.toHaveBeenCalled();
  });

  it.each(['resolves', 'rejects'] as const)('a start superseded while waiting does not proceed when its load %s', async how => {
    const { until, resolve, reject, w } = waitFor<void>();
    let current = true;
    startGate(() => current)(until, w);
    current = false;
    if (how === 'resolves') resolve(); else reject(new Error('gone'));
    await flush();
    expect(w.superseded).toHaveBeenCalledOnce();
    expect(w.run).not.toHaveBeenCalled();
    expect(w.failed).not.toHaveBeenCalled();
  });

  it('decides at once when there is nothing to wait for', () => {
    const w = { run: vi.fn(), superseded: vi.fn() };
    startGate(() => true)(null, w);
    expect(w.run).toHaveBeenCalledExactlyOnceWith(null);
    startGate(() => false)(null, w);
    expect(w.superseded).toHaveBeenCalledOnce();
    expect(w.run).toHaveBeenCalledOnce();
  });
});

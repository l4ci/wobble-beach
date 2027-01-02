import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCodeLoader } from '../../../src/ui/late-code';

afterEach(() => { vi.unstubAllGlobals(); });

describe('the one loader for late code (#3287)', () => {
  it('fetches once for every caller and then answers at once', async () => {
    const module = vi.fn(async () => 'view'), loader = createCodeLoader(module);
    expect(loader.current()).toBeNull();
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect([a, b]).toEqual(['view', 'view']);
    expect(loader.current()).toBe('view');
    const then = vi.fn();
    await loader.use(then);
    expect(then).toHaveBeenCalledWith('view');
    expect(module).toHaveBeenCalledOnce();
  });

  it('answers current() only once the steps of the module function ran, an install among them', async () => {
    const loader = createCodeLoader(async () => { expect(loader.current()).toBeNull(); return 'code'; });
    await loader.load();
    expect(loader.current()).toBe('code');
  });

  it('forgets a failed fetch: load rejects, the next call tries again', async () => {
    const module = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('view');
    const loader = createCodeLoader(module);
    await expect(loader.load()).rejects.toThrow('offline');
    expect(loader.current()).toBeNull();
    await expect(loader.load()).resolves.toBe('view');
    expect(module).toHaveBeenCalledTimes(2);
  });

  it('use never rejects, runs nothing on a failed fetch and hands the failure to its handler', async () => {
    const loader = createCodeLoader(() => Promise.reject(new Error('offline'))), then = vi.fn(), failed = vi.fn();
    await expect(loader.warm()).resolves.toBeUndefined();
    await expect(loader.use(then, failed)).resolves.toBeUndefined();
    expect(then).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith(new Error('offline'));
  });

  it('asks WebKit for a new address after a failure, for a loader that names its chunk', async () => {
    const querySelector = vi.fn(() => null);
    vi.stubGlobal('document', { querySelector });
    const module = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('medal');
    const loader = createCodeLoader(module, { webkitChunk: 'weekend-medal' });
    await loader.warm();
    expect(querySelector).not.toHaveBeenCalled();
    await expect(loader.load()).resolves.toBe('medal');   // no preload link: the normal import is the way left
    expect(querySelector).toHaveBeenCalledWith('link[rel="modulepreload"][href*="/weekend-medal-"]');
  });

  it('a throwing setup is loud for load and use, is no failed load, and runs once', async () => {
    const bug = new Error('mount'), module = vi.fn(async () => 'module'), failed = vi.fn(), then = vi.fn();
    const setup = vi.fn((): string => { throw bug; });
    const loader = createCodeLoader(module, { setup });
    await expect(loader.load()).rejects.toBe(bug);
    await expect(loader.use(then, failed)).rejects.toBe(bug);
    await expect(loader.warm()).resolves.toBeUndefined();
    const first = loader.once(then, failed);
    await expect(first).rejects.toBe(bug);
    expect(loader.once(then, failed)).toBe(first);   // a redraw gets the same promise: no second report
    expect(loader.current()).toBeNull();
    expect([module.mock.calls.length, setup.mock.calls.length]).toEqual([1, 1]);
    expect(failed).not.toHaveBeenCalled();
    expect(then).not.toHaveBeenCalled();
  });

  it('once adds one callback however often a redraw asks, and asks again after a failed fetch', async () => {
    const module = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('view');
    const loader = createCodeLoader(module), then = vi.fn(), failed = vi.fn();
    const redraw = () => loader.once(then, failed);
    await Promise.all([redraw(), redraw(), redraw()]);
    expect(failed).toHaveBeenCalledOnce();
    await Promise.all([redraw(), redraw(), redraw()]);
    expect(then).toHaveBeenCalledExactlyOnceWith('view');
    expect(module).toHaveBeenCalledTimes(2);
  });
});

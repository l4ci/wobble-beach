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
    await expect(loader.use()).resolves.toBeUndefined();
    await expect(loader.use(then, failed)).resolves.toBeUndefined();
    expect(then).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith(new Error('offline'));
  });

  it('asks WebKit for a new address after a failure, for a loader that names its chunk', async () => {
    const querySelector = vi.fn(() => null);
    vi.stubGlobal('document', { querySelector });
    const module = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('medal');
    const loader = createCodeLoader(module, 'weekend-medal');
    await loader.use();
    expect(querySelector).not.toHaveBeenCalled();
    await expect(loader.load()).resolves.toBe('medal');   // no preload link: the normal import is the way left
    expect(querySelector).toHaveBeenCalledWith('link[rel="modulepreload"][href*="/weekend-medal-"]');
  });
});

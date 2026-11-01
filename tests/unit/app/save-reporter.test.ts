import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/app/host', () => ({ repo: {}, app: {}, S: {}, tour: {} }));
vi.mock('../../../src/game/settings-store', () => ({ collectSettings: vi.fn() }));
vi.mock('../../../src/audio/context', () => ({ audio: {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));

import { createSaveReporter } from '../../../src/app/persistence';

const FAIL = Promise.resolve({ ok: false as const, reason: 'local' as const });
const flush = () => new Promise(r => setTimeout(r, 0));

describe('createSaveReporter', () => {
  it('stays silent on success', async () => {
    const notify = vi.fn();
    createSaveReporter(() => 0, notify)(Promise.resolve({ ok: true }));
    await flush();
    expect(notify).not.toHaveBeenCalled();
  });
  it('notifies once per 10 s window', async () => {
    let t = 1000; const notify = vi.fn();
    const report = createSaveReporter(() => t, notify);
    report(FAIL); report(FAIL); await flush();
    expect(notify).toHaveBeenCalledTimes(1);
    t += 9999; report(FAIL); await flush();
    expect(notify).toHaveBeenCalledTimes(1);
    t += 1; report(FAIL); await flush();
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

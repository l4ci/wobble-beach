import { afterEach, describe, expect, it, vi } from 'vitest';

// A decode that never settles (a stalled image load) must not keep the start menu closed (#1107 review).
vi.mock('../../../src/render/icons/canvas', () => ({
  prepareCanvasIcon: (id: string) => id === 'flag:DE' ? new Promise(() => {}) : Promise.resolve({ id }),
}));

afterEach(() => { vi.useRealTimers(); vi.resetModules(); });

describe('prepareParticipantMarks', () => {
  it('settles after the timeout when one decode never settles; that mark draws as reserved space', async () => {
    vi.useFakeTimers();
    const { prepareParticipantMarks, labelMark, MARKS_TIMEOUT_MS } = await import('../../../src/render/participant-marks');
    let done = false;
    void prepareParticipantMarks().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(MARKS_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(labelMark({ kind: 'flag', code: 'DE' })?.image).toBeNull();
    expect(labelMark({ kind: 'flag', code: 'FR' })?.image).not.toBeNull();
    expect(labelMark({ kind: 'bot' })?.image).not.toBeNull();
  });
});

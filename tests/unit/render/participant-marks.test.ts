import { afterEach, describe, expect, it, vi } from 'vitest';

// Records every decode; flag:DE never settles (a stalled image load, #1107 review), flag:CN fails.
const decoded: string[] = [];
vi.mock('../../../src/render/icons/canvas', async importOriginal => ({
  ...await importOriginal<typeof import('../../../src/render/icons/canvas')>(),
  prepareCanvasIcon: (id: string) => {
    decoded.push(id);
    if (id === 'flag:DE') return new Promise(() => {});
    if (id === 'flag:CN') return Promise.reject(new Error('decode failed'));
    return Promise.resolve({ id });
  },
}));

afterEach(() => { vi.useRealTimers(); vi.resetModules(); decoded.length = 0; });

const load = () => import('../../../src/render/participant-marks');

describe('prepareParticipantMarks', () => {
  // Every decoded SVG image stays a live SVG document, and each one costs every main-thread task time (#1460).
  it('decodes only the requested marks, each once', async () => {
    const { prepareParticipantMarks, requestParticipantMarks, labelMark } = await load();
    await prepareParticipantMarks([{ kind: 'flag', code: 'FR' }, { kind: 'bot' }, null, { kind: 'flag', code: 'FR' }]);
    expect(decoded).toEqual(['flag:FR', 'achievement:robot']);
    requestParticipantMarks([{ kind: 'flag', code: 'FR' }, { kind: 'bot' }]);
    expect(decoded).toEqual(['flag:FR', 'achievement:robot']);
    expect(labelMark({ kind: 'flag', code: 'FR' })?.image).not.toBeNull();
    expect(labelMark({ kind: 'bot' })?.image).not.toBeNull();
    expect(labelMark({ kind: 'flag', code: 'GB' })?.image).toBeNull();
  });

  it('settles after the timeout when one decode never settles; that mark draws as reserved space', async () => {
    vi.useFakeTimers();
    const { prepareParticipantMarks, labelMark, MARKS_TIMEOUT_MS } = await load();
    let done = false;
    void prepareParticipantMarks([{ kind: 'flag', code: 'DE' }, { kind: 'flag', code: 'FR' }, { kind: 'bot' }]).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(MARKS_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(labelMark({ kind: 'flag', code: 'DE' })?.image).toBeNull();
    expect(labelMark({ kind: 'flag', code: 'FR' })?.image).not.toBeNull();
    expect(labelMark({ kind: 'bot' })?.image).not.toBeNull();
  });
});

describe('markHeld', () => {
  it('holds a requested mark until it is decoded, so no frame draws its name without it', async () => {
    const { requestParticipantMarks, markHeld } = await load();
    const fr = { kind: 'flag', code: 'FR' } as const;
    expect(markHeld(fr)).toBe(false);   // never requested: draws as reserved space, as before
    requestParticipantMarks([fr]);
    expect(markHeld(fr)).toBe(true);
    await vi.waitFor(() => { expect(markHeld(fr)).toBe(false); });
    expect(markHeld(null)).toBe(false);
  });

  it('releases a mark whose decode fails or stalls, at the latest after the timeout', async () => {
    vi.useFakeTimers();
    const { requestParticipantMarks, markHeld, MARKS_TIMEOUT_MS } = await load();
    const de = { kind: 'flag', code: 'DE' } as const, cn = { kind: 'flag', code: 'CN' } as const;
    requestParticipantMarks([de, cn]);
    await vi.advanceTimersByTimeAsync(0);
    expect(markHeld(cn)).toBe(false);
    expect(markHeld(de)).toBe(true);
    await vi.advanceTimersByTimeAsync(MARKS_TIMEOUT_MS);
    expect(markHeld(de)).toBe(false);
  });
});

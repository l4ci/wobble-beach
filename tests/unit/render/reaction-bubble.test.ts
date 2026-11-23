import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeFakeCtx } from './fake-ctx';

// #1107 slice 5: the bubble draws the reaction's drawing, decoded once at boot, never an emoji in a system font.
vi.mock('../../../src/render/icons/canvas', async importOriginal => ({
  ...await importOriginal<typeof import('../../../src/render/icons/canvas')>(),
  prepareCanvasIcon: (id: string) => id === 'reaction:sad' ? new Promise(() => {}) : Promise.resolve({ id }),
}));

afterEach(() => { vi.useRealTimers(); vi.resetModules(); });

const BLOB = { x: 200, y: 300 };

describe('reaction bubble', () => {
  it('draws the decoded drawing of its reaction and writes no text', async () => {
    const { prepareReactionBubbles, drawReactionBubble } = await import('../../../src/render/reaction-bubble');
    await prepareReactionBubbles();
    const f = makeFakeCtx(400, 400);
    drawReactionBubble(f.ctx, BLOB, { id: 'thumbs', alpha: 1 });
    drawReactionBubble(f.ctx, BLOB, { id: 'target', alpha: 1 });
    expect(f.images.map(i => i.src)).toEqual([{ id: 'reaction:thumbs' }, { id: 'achievement:target' }]);
    expect(f.calls.filter(c => c.startsWith('fillText'))).toEqual([]);
  });
  it('settles after the timeout when a decode stalls; that bubble stays empty', async () => {
    vi.useFakeTimers();
    const { prepareReactionBubbles, drawReactionBubble, BUBBLES_TIMEOUT_MS } = await import('../../../src/render/reaction-bubble');
    let done = false;
    void prepareReactionBubbles().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(BUBBLES_TIMEOUT_MS);
    expect(done).toBe(true);
    const f = makeFakeCtx(400, 400);
    drawReactionBubble(f.ctx, BLOB, { id: 'sad', alpha: 1 });
    expect(f.images).toEqual([]);
    drawReactionBubble(f.ctx, BLOB, { id: 'wave', alpha: 1 });
    expect(f.images.map(i => i.src)).toEqual([{ id: 'reaction:wave' }]);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeFakeCtx } from '../fx/recording-canvas';

// #1107 slice 5: the bubble draws the reaction's drawing, never an emoji in a system font.
// #1460: a drawing decodes on first request only; each decoded SVG image costs every main-thread task time.
const decoded: string[] = [];
vi.mock('../../../src/render/icons/canvas', async importOriginal => ({
  ...await importOriginal<typeof import('../../../src/render/icons/canvas')>(),
  prepareCanvasIcon: (id: string) => { decoded.push(id); return id === 'reaction:sad' ? new Promise(() => {}) : Promise.resolve({ id }); },
}));

afterEach(() => { vi.useRealTimers(); vi.resetModules(); decoded.length = 0; });

const BLOB = { x: 200, y: 300 };
const load = () => import('../../../src/render/reaction-bubble');

describe('reaction bubble', () => {
  it('draws the decoded drawing of its reaction and writes no text', async () => {
    const { prepareReactionBubbles, drawReactionBubble } = await load();
    await prepareReactionBubbles(['thumbs', 'target']);
    const f = makeFakeCtx(400, 400);
    drawReactionBubble(f.ctx, BLOB, { id: 'thumbs', alpha: 1 });
    drawReactionBubble(f.ctx, BLOB, { id: 'target', alpha: 1 });
    expect(f.images.map(i => i.src)).toEqual([{ id: 'reaction:thumbs' }, { id: 'achievement:target' }]);
    expect(f.calls.filter(c => c.startsWith('fillText'))).toEqual([]);
  });

  it('decodes only the requested drawings, each once', async () => {
    const { prepareReactionBubbles, requestReactionBubbles } = await load();
    await prepareReactionBubbles(['thumbs', 'thumbs']);
    expect(decoded).toEqual(['reaction:thumbs']);
    requestReactionBubbles(['thumbs', 'wave']);
    expect(decoded).toEqual(['reaction:thumbs', 'reaction:wave']);
  });

  it('draws no bubble at all while its drawing decodes, so no frame shows an empty bubble', async () => {
    vi.useFakeTimers();
    const { requestReactionBubbles, drawReactionBubble } = await load();
    requestReactionBubbles(['sad']);
    const f = makeFakeCtx(400, 400);
    drawReactionBubble(f.ctx, BLOB, { id: 'sad', alpha: 1 });
    expect(f.calls).toEqual([]);
  });

  it('a stalled decode stops holding its bubble after the timeout; that bubble stays empty', async () => {
    vi.useFakeTimers();
    const { prepareReactionBubbles, drawReactionBubble, BUBBLES_TIMEOUT_MS } = await load();
    let done = false;
    void prepareReactionBubbles(['sad', 'wave']).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(BUBBLES_TIMEOUT_MS);
    expect(done).toBe(true);
    const f = makeFakeCtx(400, 400);
    drawReactionBubble(f.ctx, BLOB, { id: 'sad', alpha: 1 });
    expect(f.images).toEqual([]);
    expect(f.calls.length).toBeGreaterThan(0);
    drawReactionBubble(f.ctx, BLOB, { id: 'wave', alpha: 1 });
    expect(f.images.map(i => i.src)).toEqual([{ id: 'reaction:wave' }]);
  });
});

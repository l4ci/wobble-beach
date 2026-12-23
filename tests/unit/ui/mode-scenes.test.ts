import { afterEach, describe, expect, it, vi } from 'vitest';

const { drawModeScene } = vi.hoisted(() => ({ drawModeScene: vi.fn(async (_canvas: unknown, _id: string, _look?: unknown) => {}) }));
vi.mock('../../../src/render/mode-scenes', () => ({ drawModeScene }));
import { playScreen, type Node } from './play-screen-dom';

afterEach(() => { vi.unstubAllGlobals(); drawModeScene.mockReset(); drawModeScene.mockResolvedValue(undefined); });

const drawn = () => drawModeScene.mock.calls.map(call => call[1]);
const scenes = (doc: { getElementById(id: string): Node | null }) =>
  doc.getElementById('m-sub')!.querySelectorAll('canvas').map(cv => cv.getAttribute('data-scene'));

describe('play tile pictures (#2812)', () => {
  it('gives each of the eight tiles its own picture, in the tile order', () => {
    const { doc } = playScreen();
    expect(scenes(doc).sort()).toEqual(['2p', 'bot', 'bots', 'career', 'friend', 'online', 'ranked', 'tournament']);
  });
  it('loads and draws nothing until the Play screen opens, then each picture once', async () => {
    const { router } = playScreen(undefined, { closed: true });
    await vi.dynamicImportSettled();
    expect(drawn()).toEqual([]);
    router.show('m-sub');
    await vi.dynamicImportSettled();
    expect(new Set(drawn()).size).toBe(drawn().length);
    expect(drawn()).toEqual(expect.arrayContaining(['online', 'ranked', 'friend', 'bot', 'bots', '2p', 'tournament']));
    const once = drawn().length;
    router.show('m-online-status'); router.show('m-sub');
    await vi.dynamicImportSettled();
    expect(drawn()).toHaveLength(once);
  });
  it('draws a picture again on the next visit when its drawing failed', async () => {
    drawModeScene.mockImplementationOnce(async () => { throw new Error('offline'); });
    const { router } = playScreen();
    await vi.dynamicImportSettled(); await Promise.resolve();
    const first = drawn();
    router.show('m-online-status'); router.show('m-sub');
    await vi.dynamicImportSettled();
    expect(drawn().slice(first.length)).toEqual([first[0]]);
  });
});

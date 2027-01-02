import { afterEach, describe, expect, it, vi } from 'vitest';

const { drawModeScene } = vi.hoisted(() => ({ drawModeScene: vi.fn(async (_canvas: unknown, _id: string, _look?: unknown, _current?: () => boolean) => {}) }));
vi.mock('../../../src/render/mode-scenes', () => ({ drawModeScene }));
import { paintModeScenes } from '../../../src/ui/components/mode-icons';
import { playScreen, type Node } from './play-screen-dom';

afterEach(() => { vi.unstubAllGlobals(); drawModeScene.mockReset(); drawModeScene.mockResolvedValue(undefined); });

const drawn = () => drawModeScene.mock.calls.map(call => call[1]);
const scenes = (doc: { getElementById(id: string): Node | null }) =>
  doc.getElementById('m-sub')!.querySelectorAll('canvas').map(cv => cv.getAttribute('data-scene'));

describe('play tile pictures (#2812)', () => {
  it('gives each of the thirteen tiles its own picture, in the tile order, and the playtest its five', () => {
    const { doc } = playScreen();
    expect(scenes(doc)).toEqual(['online', 'ranked', 'friend', '2v2-room', 'cup', 'bot', 'career', 'run', '2v2-solo', 'bots', '2p', '2v2', 'tournament', 'bot', '2v2-solo', 'online', 'friend', 'spike']);
  });
  it('draws the pictures of the playtest when its tab opens (#3084)', async () => {
    const { doc } = playScreen(undefined, { playtest: { online: true } });
    await vi.dynamicImportSettled();
    expect(drawn()).not.toContain('spike');
    doc.getElementById('play-tab-playtest')!.click();
    await vi.dynamicImportSettled();
    expect(drawn().slice(-5)).toEqual(['bot', '2v2-solo', 'online', 'friend', 'spike']);
  });
  it('loads and draws nothing until the Play screen opens, then each picture once', async () => {
    const { router } = playScreen(undefined, { closed: true });
    await vi.dynamicImportSettled();
    expect(drawn()).toEqual([]);
    router.show('m-sub');
    await vi.dynamicImportSettled();
    expect(new Set(drawn()).size).toBe(drawn().length);
    expect(drawn()).toEqual(expect.arrayContaining(['online', 'ranked', 'friend', '2v2-room', 'cup', 'bot', 'bots', '2p', '2v2', 'tournament']));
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
  it('draws the career picture again for a new opponent, and the last request wins when the older one loads last', async () => {
    const finish: Record<string, () => void> = {}, painted: string[] = [];
    drawModeScene.mockImplementation(async (_canvas, _id, look, current = () => true) => {
      const { item } = look as { item: string };
      await new Promise<void>(resolve => { finish[item] = resolve; });
      if (current()) painted.push(item);
    });
    const canvas = { dataset: {} as Record<string, string>, getAttribute: () => 'career' };
    const root = { querySelectorAll: () => [canvas] } as unknown as ParentNode;
    const settle = () => new Promise(resolve => setTimeout(resolve));
    paintModeScenes(root, { item: 'first', fill: '#fff' });
    paintModeScenes(root, { item: 'second', fill: '#fff' });
    await vi.dynamicImportSettled();
    finish.second!(); await settle();
    expect(canvas.dataset).toEqual({ drawn: 'career second', ready: '' });
    finish.first!(); await settle();
    expect(painted).toEqual(['second']);
    paintModeScenes(root, { item: 'third', fill: '#fff' });
    expect(canvas.dataset, 'not ready while the next opponent loads').toEqual({ drawn: 'career third' });
    await vi.dynamicImportSettled();
    finish.third!(); await settle();
    expect(painted).toEqual(['second', 'third']);
    expect(canvas.dataset).toEqual({ drawn: 'career third', ready: '' });
  });
});

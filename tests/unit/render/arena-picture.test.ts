import { describe, expect, it, vi } from 'vitest';

const calls: unknown[][] = [];
vi.mock('../../../src/render/arenas/illustration', () => ({
  createIllustration: (_ctx: unknown, id: string, daytime: string, fx: { gimmicks: boolean }, width: number) => {
    calls.push(['create', id, daytime, fx.gimmicks, width]);
    return {
      paintBack: (seconds: number, still: boolean) => calls.push(['back', seconds, still]),
      paintHeadlands: () => calls.push(['headlands']),
      paintFront: (_y0: number, _y1: number, actors: unknown[]) => calls.push(['front', actors.length]),
    };
  },
}));

describe('arena picture (#2815)', () => {
  it('paints one still of the game art at the size of the canvas, back to front', async () => {
    const arenas = await import('../../../src/render/arenas');
    expect(arenas).toHaveProperty('paintArenaPicture');
    const scale = vi.fn();
    const ctx = { save() {}, restore() {}, scale };
    const canvas = { width: 480, height: 288, getContext: () => ctx } as unknown as HTMLCanvasElement;
    arenas.paintArenaPicture(canvas, 'cove', 'dusk');
    expect(scale).toHaveBeenCalledWith(0.48, 0.48);
    expect(calls).toEqual([['create', 'cove', 'dusk', true, 480], ['back', 0, true], ['headlands'], ['front', 0]]);
  });
});

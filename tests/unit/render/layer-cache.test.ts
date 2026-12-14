import { describe, expect, it, vi } from 'vitest';
import { bandRect, LayerCache } from '../../../src/render/layer-cache';
import { makeFakeCtx, type FakeCtx } from '../fx/recording-canvas';

type Args = Parameters<LayerCache['draw']>;
const draw = (cache: LayerCache, t: FakeCtx, key: Args[1], rect: Args[2], paint: Args[3]) => cache.draw(t.ctx, key, rect, paint, t.transform);

function setup() {
  const target = makeFakeCtx(1000, 800);
  target.transform = { a: 1.25, b: 0, c: 0, d: 1.25, e: 10.5, f: 20.25 } as DOMMatrix;
  const off = makeFakeCtx(0, 0);
  const created: unknown[] = [];
  const cache = new LayerCache(() => { created.push(off); return off.canvas as unknown as HTMLCanvasElement; });
  const rect = { x: 0, y: 100, w: 1000, h: 50 };
  return { target, off, created, cache, rect };
}

describe('bandRect', () => {
  const m = { a: 2, d: 2, e: 0, f: 10.4 };
  it('rounds the band outwards to whole device pixels', () => {
    expect(bandRect(m, { width: 640, height: 900 }, 100, 200.4)).toStrictEqual({ x: 0, y: 210, w: 640, h: 202 });
  });
  it('clips to the canvas', () => {
    expect(bandRect(m, { width: 640, height: 300 }, -50, 500)).toStrictEqual({ x: 0, y: 0, w: 640, h: 300 });
  });
  it('is null when the band lies outside the canvas', () => {
    expect(bandRect(m, { width: 640, height: 300 }, 400, 500)).toBeNull();
  });
});

describe('LayerCache', () => {
  it('draws directly every frame where no offscreen canvas can be made', () => {
    const target = makeFakeCtx(1000, 800);
    const cache = new LayerCache(() => null);
    const paint = vi.fn();
    for (let i = 0; i < 4; i++) draw(cache, target, ['a'], { x: 0, y: 0, w: 10, h: 10 }, paint);
    expect(paint).toHaveBeenCalledTimes(4);
    expect(paint.mock.calls.every(c => c[0] === target.ctx)).toBe(true);
    expect(target.images).toHaveLength(0);
  });

  it('draws directly on the first frame and builds on the second frame with the same key', () => {
    const { target, off, cache, rect } = setup();
    const paint = vi.fn();
    draw(cache, target, ['a'], rect, paint);
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint.mock.calls[0]![0]).toBe(target.ctx);
    expect(cache.builds).toBe(0);
    draw(cache, target, ['a'], rect, paint);
    expect(cache.builds).toBe(1);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(paint.mock.calls[1]![0]).toBe(off.ctx);
    expect(target.images).toStrictEqual([{ src: off.canvas, x: 0, y: 100 }]);
  });

  it('hit: further frames with the same key only blit', () => {
    const { target, cache, rect } = setup();
    const paint = vi.fn();
    for (let i = 0; i < 6; i++) draw(cache, target, ['a', 1], rect, paint);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(cache.builds).toBe(1);
    expect(target.images).toHaveLength(5);
  });

  it('paints offscreen with the target transform shifted by the rectangle origin', () => {
    const { target, off, cache, rect } = setup();
    draw(cache, target, ['a'], { ...rect, x: 4 }, vi.fn());
    let seen: unknown = null;
    draw(cache, target, ['a'], { ...rect, x: 4 }, () => { seen = { ...off.transform }; });
    expect(seen).toMatchObject({ a: 1.25, d: 1.25, e: 10.5 - 4, f: 20.25 - 100 });
    expect(off.canvas.width).toBe(1000);
    expect(off.canvas.height).toBe(50);
  });

  it('blits with an identity transform and restores the target state', () => {
    const { target, cache, rect } = setup();
    const before = target.transform;
    const orig = target.ctx.drawImage;
    let during: unknown = null;
    target.ctx.drawImage = ((...a: unknown[]) => { during = { ...target.transform }; (orig as (...x: unknown[]) => void)(...a); }) as never;
    draw(cache, target, ['a'], rect, vi.fn());
    draw(cache, target, ['a'], rect, vi.fn());
    expect(during).toMatchObject({ a: 1, d: 1, e: 0, f: 0 });
    expect(target.transform).toBe(before);
  });

  it.each([
    ['a changed number', ['a', 1], ['a', 2]],
    ['a changed string', ['noon', true], ['night', true]],
    ['a changed flag', ['noon', true], ['noon', false]],
    ['another object', [{}], [{}]],
    ['a longer key', ['a'], ['a', 1]],
  ])('invalidates on %s and rebuilds once the new key is stable', (_n, k1, k2) => {
    const { target, cache, rect } = setup();
    const paint = vi.fn();
    draw(cache, target, k1, rect, paint);
    draw(cache, target, k1, rect, paint);
    expect(cache.builds).toBe(1);
    paint.mockClear();
    draw(cache, target, k2, rect, paint);   // new key: direct
    expect(paint.mock.calls[0]![0]).toBe(target.ctx);
    expect(cache.builds).toBe(1);
    draw(cache, target, k2, rect, paint);   // stable: rebuild
    expect(cache.builds).toBe(2);
  });

  it('treats the same object as a hit', () => {
    const { target, cache, rect } = setup();
    const tex = {};
    for (let i = 0; i < 3; i++) draw(cache, target, [tex], rect, vi.fn());
    expect(cache.builds).toBe(1);
  });

  it('never builds while the key changes every frame (camera tween, resize)', () => {
    const { target, cache, rect } = setup();
    const paint = vi.fn();
    for (let i = 0; i < 10; i++) draw(cache, target, [i], rect, paint);
    expect(cache.builds).toBe(0);
    expect(target.images).toHaveLength(0);
    expect(paint).toHaveBeenCalledTimes(10);
  });

  it('resizes the offscreen canvas when the rectangle changes and reuses the canvas', () => {
    const { target, off, created, cache } = setup();
    for (let i = 0; i < 2; i++) draw(cache, target, ['s1'], { x: 0, y: 0, w: 300, h: 40 }, vi.fn());
    expect([off.canvas.width, off.canvas.height]).toStrictEqual([300, 40]);
    for (let i = 0; i < 2; i++) draw(cache, target, ['s2'], { x: 0, y: 0, w: 500, h: 60 }, vi.fn());
    expect([off.canvas.width, off.canvas.height]).toStrictEqual([500, 60]);
    expect(created).toHaveLength(1);
    expect(cache.builds).toBe(2);
  });

  it('draws directly when there is no rectangle', () => {
    const { target, cache } = setup();
    const paint = vi.fn();
    for (let i = 0; i < 3; i++) draw(cache, target, ['a'], null, paint);
    expect(paint).toHaveBeenCalledTimes(3);
    expect(cache.builds).toBe(0);
  });
});

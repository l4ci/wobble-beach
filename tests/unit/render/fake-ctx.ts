/** Minimal recording 2D context for render unit tests (node has no canvas). */
export interface FakeCanvas { width: number; height: number; getContext(): CanvasRenderingContext2D }
export interface FakeCtx {
  ctx: CanvasRenderingContext2D;
  calls: string[];
  images: { src: unknown; x: number; y: number }[];
  transform: DOMMatrix;
  canvas: FakeCanvas;
}

export function makeFakeCtx(width: number, height: number): FakeCtx {
  const calls: string[] = [], images: FakeCtx['images'] = [];
  const self = { calls, images, transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } as DOMMatrix } as FakeCtx;
  self.canvas = { width, height, getContext: () => self.ctx };
  const stack: DOMMatrix[] = [];
  const gradient = { addColorStop: () => undefined };
  const handlers: Record<string, (...a: unknown[]) => unknown> = {
    setTransform: (a, b, c, d, e, f) => { self.transform = { a, b, c, d, e, f } as DOMMatrix; },
    getTransform: () => self.transform,
    save: () => { stack.push(self.transform); },
    restore: () => { self.transform = stack.pop() ?? self.transform; },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    drawImage: (src, x, y) => { images.push({ src, x: x as number, y: y as number }); },
  };
  const state: Record<string, unknown> = {};
  self.ctx = new Proxy(state, {
    get(t, p: string) {
      if (p === 'canvas') return self.canvas;
      if (p in t) return t[p];
      return (...a: unknown[]) => { calls.push(p); return (handlers[p] ?? (() => undefined))(...a); };
    },
    set(t, p: string, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return self;
}

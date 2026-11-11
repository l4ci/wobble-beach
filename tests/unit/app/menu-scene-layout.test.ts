import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMenuSceneLayout } from '../../../src/app/menu-scene-layout';

/** Records observers so a test can fire a resize by hand. */
class FakeResizeObserver {
  static all: FakeResizeObserver[] = [];
  targets = new Set<unknown>();
  constructor(private cb: () => void) { FakeResizeObserver.all.push(this); }
  observe(el: unknown): void { this.targets.add(el); }
  disconnect(): void { this.targets.clear(); }
  fire(): void { this.cb(); }
}

let reads: number;
let box: { width: number; height: number; left: number; top: number };
let canvas: HTMLCanvasElement;
const makeCanvas = () => ({ getBoundingClientRect: () => { reads++; return { ...box }; } }) as unknown as HTMLCanvasElement;

beforeEach(() => {
  reads = 0;
  box = { width: 800, height: 600, left: 0, top: 0 };
  FakeResizeObserver.all = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  const empty = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0 }), getAnimations: () => [] };
  vi.stubGlobal('document', { querySelector: () => empty });
  canvas = makeCanvas();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('menu scene layout canvas rect', () => {
  it('reads the canvas rect once for repeated frames', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    for (let i = 0; i < 5; i++) layout.ball('m-step1', 100);
    expect(reads).toBe(1);
  });

  it('reads again after a resize of the canvas', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    box = { width: 400, height: 700, left: 0, top: 0 };
    FakeResizeObserver.all.forEach(o => { if (o.targets.has(canvas)) o.fire(); });
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });

  it('reads again after invalidate (window resize or pixel ratio change)', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    layout.invalidate();
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });

  it('reads again when the canvas element is replaced', () => {
    const layout = createMenuSceneLayout(() => canvas, () => {});
    layout.ball('m-step1', 100);
    canvas = makeCanvas();
    layout.ball('m-step1', 100);
    expect(reads).toBe(2);
  });
});

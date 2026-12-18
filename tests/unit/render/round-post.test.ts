import { describe, expect, it } from 'vitest';
import { roundPostGradient } from '../../../src/render/net';

describe('roundPostGradient', () => {
  it('spans the post width with light left of centre', () => {
    const stops: [number, string][] = [];
    let line: number[] = [];
    const ctx = { createLinearGradient: (...a: number[]) => { line = a; return { addColorStop: (o: number, c: string) => stops.push([o, c]) }; } };
    roundPostGradient(ctx as unknown as CanvasRenderingContext2D, 100, 4, ['a', 'b', 'c', 'd']);
    expect(line).toEqual([96, 0, 104, 0]);
    expect(stops).toEqual([[0, 'a'], [0.35, 'b'], [0.6, 'c'], [1, 'd']]);
  });
});

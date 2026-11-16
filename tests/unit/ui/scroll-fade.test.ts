import { describe, expect, it } from 'vitest';
import { fadeEdges, SCROLL_FADE_SLACK } from '../../../src/ui/components/scroll-fade';

describe('fadeEdges', () => {
  it('shows no edge when the content fits', () => {
    expect(fadeEdges(0, 300, 300)).toEqual({ start: false, end: false });
  });
  it('treats overflow within the slack as fitting', () => {
    expect(fadeEdges(0, 300 + SCROLL_FADE_SLACK, 300)).toEqual({ start: false, end: false });
  });
  it('shows only the end at the start, only the start at the end, both in the middle', () => {
    expect(fadeEdges(0, 600, 300)).toEqual({ start: false, end: true });
    expect(fadeEdges(150, 600, 300)).toEqual({ start: true, end: true });
    expect(fadeEdges(300, 600, 300)).toEqual({ start: true, end: false });
  });
  it('counts a position within the slack of an edge as being at it', () => {
    expect(fadeEdges(SCROLL_FADE_SLACK, 600, 300)).toEqual({ start: false, end: true });
    expect(fadeEdges(SCROLL_FADE_SLACK + 0.5, 600, 300).start).toBe(true);
    expect(fadeEdges(300 - SCROLL_FADE_SLACK, 600, 300)).toEqual({ start: true, end: false });
    expect(fadeEdges(300 - SCROLL_FADE_SLACK - 0.5, 600, 300).end).toBe(true);
  });
});

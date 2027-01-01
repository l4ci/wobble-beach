import type { Box, Screen } from '../../config/touch-layout';

/** Between the button and the picker, and least room to the safe edge: an aimed slot is drawn 5px larger. */
const GAP = 8, EDGE = 6;

const hit = (a: Box, b: Box): boolean => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/**
 * Top left corner of the picker's grid beside the touch button (#3247), which may stand anywhere: down and left as at
 * the standard place, else the next side with room, on the screen and clear of the safe areas and `avoid`.
 */
export function placeReactionGrid(button: Box, { width, height }: { width: number; height: number }, { w, h, inset }: Screen, avoid: readonly Box[]): { left: number; top: number } {
  const minX = inset.l + EDGE, maxX = w - inset.r - EDGE - width, minY = inset.t + EDGE, maxY = h - inset.b - EDGE - height;
  const x = (v: number): number => Math.max(minX, Math.min(maxX, v)), y = (v: number): number => Math.max(minY, Math.min(maxY, v));
  const right = button.left + button.width - width, below = button.top + button.height + GAP, above = button.top - GAP - height;
  const middle = y(button.top + button.height / 2 - height / 2);
  const places = [
    ...[below, above].flatMap(top => [right, button.left, x(right)].map(left => ({ left, top }))),
    { left: button.left - GAP - width, top: middle }, { left: button.left + button.width + GAP, top: middle },
  ];
  return places.find(p => p.left >= minX && p.left <= maxX && p.top >= minY && p.top <= maxY && !avoid.some(a => hit({ ...p, width, height }, a)))
    ?? { left: x(right), top: y(below) };
}

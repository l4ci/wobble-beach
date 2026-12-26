import type { Call } from '../fx/recording-canvas';

export interface Bounds { left: number; top: number; right: number; bottom: number }
/** The box around everything the recorded calls paint, in canvas units: follows save, restore and the transform; curves count with their control points. */
export function paintedBounds(calls: readonly Call[], from: readonly number[] = [1, 0, 0, 1, 0, 0]): Bounds {
  const box: Bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let m = [...from];
  const stack: number[][] = [];
  const mul = (n: number[]) => { m = [m[0]! * n[0]! + m[2]! * n[1]!, m[1]! * n[0]! + m[3]! * n[1]!, m[0]! * n[2]! + m[2]! * n[3]!, m[1]! * n[2]! + m[3]! * n[3]!, m[0]! * n[4]! + m[2]! * n[5]! + m[4]!, m[1]! * n[4]! + m[3]! * n[5]! + m[5]!]; };
  const at = (x: number, y: number) => {
    const X = m[0]! * x + m[2]! * y + m[4]!, Y = m[1]! * x + m[3]! * y + m[5]!;
    box.left = Math.min(box.left, X); box.right = Math.max(box.right, X); box.top = Math.min(box.top, Y); box.bottom = Math.max(box.bottom, Y);
  };
  for (const [op, ...args] of calls) {
    const a = args as number[];
    if (op === 'save') stack.push(m);
    else if (op === 'restore') m = stack.pop() ?? m;
    else if (op === 'translate') mul([1, 0, 0, 1, a[0]!, a[1]!]);
    else if (op === 'scale') mul([a[0]!, 0, 0, a[1]!, 0, 0]);
    else if (op === 'rotate') mul([Math.cos(a[0]!), Math.sin(a[0]!), -Math.sin(a[0]!), Math.cos(a[0]!), 0, 0]);
    else if (op === 'transform') mul(a);
    else if (op === 'fillRect' || op === 'roundRect') { at(a[0]!, a[1]!); at(a[0]! + a[2]!, a[1]! + a[3]!); }
    else if (op === 'ellipse') { at(a[0]! - a[2]!, a[1]! - a[3]!); at(a[0]! + a[2]!, a[1]! + a[3]!); }
    else if (op === 'moveTo' || op === 'lineTo' || op === 'quadraticCurveTo' || op === 'bezierCurveTo') for (let i = 0; i < a.length; i += 2) at(a[i]!, a[i + 1]!);
  }
  return box;
}

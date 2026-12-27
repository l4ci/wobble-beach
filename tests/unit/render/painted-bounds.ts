import type { Call } from '../fx/recording-canvas';

export interface Bounds { left: number; top: number; right: number; bottom: number }
/** The box around everything the recorded calls paint, in canvas units: follows save, restore and the transform; curves count where they run, sampled in 16 steps. */
export function paintedBounds(calls: readonly Call[], from: readonly number[] = [1, 0, 0, 1, 0, 0]): Bounds {
  const box: Bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let m = [...from], pen = [0, 0];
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
    else if (op === 'arc') { at(a[0]! - a[2]!, a[1]! - a[2]!); at(a[0]! + a[2]!, a[1]! + a[2]!); }
    else if (op === 'moveTo' || op === 'lineTo') { at(a[0]!, a[1]!); pen = [a[0]!, a[1]!]; }
    else if (op === 'quadraticCurveTo' || op === 'bezierCurveTo') {
      const points = [pen, ...Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i]!, a[2 * i + 1]!])];
      for (let step = 1; step <= 16; step++) {
        let row = points;
        while (row.length > 1) row = row.slice(1).map((p, i) => [0, 1].map(n => row[i]![n]! + (p[n]! - row[i]![n]!) * (step / 16)));
        at(row[0]![0]!, row[0]![1]!);
      }
      pen = points.at(-1)!;
    }
  }
  return box;
}

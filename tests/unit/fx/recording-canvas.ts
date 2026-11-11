export type Call = [op: string, ...args: unknown[]];

/** Record the canvas boundary, including state writes and gradient stops. */
export function recordingCanvas(name = 'canvas') {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  let gradientCount = 0;
  const normalize = (value: unknown): unknown => {
    if (typeof value === 'number') return Number(value.toFixed(6));
    if (value && typeof value === 'object' && 'recordingName' in value) return value.recordingName;
    return value;
  };
  const canvas = { recordingName: name, width: 800, height: 600 };
  const ctx = new Proxy({}, {
    get(_target, op: string) {
      if (op === 'canvas') return canvas;
      if (op in props) return props[op];
      return (...args: unknown[]) => {
        calls.push([op, ...args.map(normalize)]);
        if (op === 'createLinearGradient' || op === 'createRadialGradient') {
          const recordingName = `gradient-${gradientCount++}`;
          return { recordingName, addColorStop: (...stops: unknown[]) => calls.push([`${recordingName}.addColorStop`, ...stops]) };
        }
        return undefined;
      };
    },
    set(_target, op: string, value: unknown) {
      props[op] = value;
      calls.push([op, normalize(value)]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, canvas: Object.assign(canvas, { getContext: () => ctx }) as unknown as HTMLCanvasElement };
}

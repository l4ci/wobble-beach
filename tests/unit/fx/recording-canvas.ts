/** The one canvas recorder for unit tests (node has no canvas): ui, render and fx tests build their 2D contexts here. */
export type Call = [op: string, ...args: unknown[]];
/** One method call with its raw, unnormalized arguments. */
export interface MethodCall { op: string; args: unknown[] }

export interface RecorderOptions {
  /** Name the canvas carries in `calls`. */
  name?: string;
  width?: number;
  height?: number;
  /** Per-method behaviour: gets the raw arguments with `this` bound to the context; its return value is the call's result. */
  handlers?: Record<string, (this: CanvasRenderingContext2D, ...args: any[]) => unknown>;   // legacy: handlers take each canvas method's own argument types
  /** Context state, used as the store itself: reads return its values as they are (methods included, not recorded), writes land in it. */
  state?: Record<string, unknown>;
  /** Sees each method call (raw arguments) before its handler runs. */
  onCall?: (op: string, args: unknown[]) => void;
  /** Sees each property write before it is stored; may throw. */
  onSet?: (prop: string, value: unknown) => void;
  /** False: writes are not stored, so reads of written properties still return a recording method. */
  keepState?: boolean;
  /** True: a method with neither a handler nor a `state` entry throws when called, as on a hand-written context literal. */
  strict?: boolean;
}

/**
 * Record the canvas boundary, including state writes and gradient stops.
 * `calls` holds normalized calls and writes; `methods` and `ops` hold the method calls only, with raw arguments;
 * `raw` holds calls and writes with raw values.
 */
export function recordingCanvas(options: string | RecorderOptions = 'canvas') {
  const opts: RecorderOptions = typeof options === 'string' ? { name: options } : options;
  const { name = 'canvas', width = 800, height = 600, handlers = {}, state = {}, onCall, onSet, keepState = true, strict = false } = opts;
  const calls: Call[] = [], raw: Call[] = [], methods: MethodCall[] = [], ops: string[] = [];
  const props = state;
  let gradientCount = 0;
  const normalize = (value: unknown): unknown => {
    if (typeof value === 'number') return Number(value.toFixed(6));
    if (value && typeof value === 'object' && 'recordingName' in value) return value.recordingName;
    return value;
  };
  const canvas = { recordingName: name, width, height };
  const ctx: CanvasRenderingContext2D = new Proxy({}, {
    get(_target, op: string) {
      if (op === 'canvas') return canvas;
      if (op in props) return props[op];
      if (strict && !Object.hasOwn(handlers, op)) return () => { throw new TypeError(`unexpected canvas call: ${String(op)}`); };
      return (...args: unknown[]) => {
        calls.push([op, ...args.map(normalize)]);
        raw.push([op, ...args]);
        methods.push({ op, args });
        ops.push(op);
        onCall?.(op, args);
        const handler = Object.hasOwn(handlers, op) ? handlers[op] : undefined;
        if (handler) return handler.apply(ctx, args);
        if (op === 'createLinearGradient' || op === 'createRadialGradient') {
          const recordingName = `gradient-${gradientCount++}`;
          return { recordingName, addColorStop: (...stops: unknown[]) => calls.push([`${recordingName}.addColorStop`, ...stops]) };
        }
        return undefined;
      };
    },
    set(_target, op: string, value: unknown) {
      onSet?.(op, value);
      if (keepState) props[op] = value;
      calls.push([op, normalize(value)]);
      raw.push([op, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, raw, methods, ops, canvas: Object.assign(canvas, { getContext: () => ctx }) as unknown as HTMLCanvasElement };
}

/** A canvas as the render tests see it. */
export interface FakeCanvas { width: number; height: number; getContext(): CanvasRenderingContext2D }
/** The recorder preset that tracks the transform and drawn images; `calls` lists method names in call order. */
export interface FakeCtx {
  ctx: CanvasRenderingContext2D;
  calls: string[];
  images: { src: unknown; x: number; y: number }[];
  transform: DOMMatrix;
  canvas: FakeCanvas;
}

export function makeFakeCtx(width: number, height: number, onSet?: RecorderOptions['onSet']): FakeCtx {
  const images: FakeCtx['images'] = [], stack: DOMMatrix[] = [];
  const gradient = { addColorStop: () => undefined };
  const self = { images, transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } as DOMMatrix } as FakeCtx;
  const rec = recordingCanvas({ width, height, onSet, handlers: {
    setTransform: (a, b, c, d, e, f) => { self.transform = { a, b, c, d, e, f } as DOMMatrix; },
    getTransform: () => self.transform,
    save: () => { stack.push(self.transform); },
    restore: () => { self.transform = stack.pop() ?? self.transform; },
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    drawImage: (src, x, y) => { images.push({ src, x: x as number, y: y as number }); },
  } });
  return Object.assign(self, { ctx: rec.ctx, calls: rec.ops, canvas: rec.canvas as unknown as FakeCanvas });
}

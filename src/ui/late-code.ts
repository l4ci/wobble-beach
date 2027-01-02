/**
 * The one loader for code that comes after the first load, in two steps. The fetch is shared by every caller, and a failed one is
 * forgotten, so the next call tries again. The `setup` that follows runs once: its throw is a bug, not a failed load, so it stays
 * and rejects every `load` and `use`. Callers pass a function with a literal `import()`, so Vite keeps the chunks.
 */
export interface CodeLoader<T> {
  /** The set-up code, or null before it arrived. */
  current(): T | null;
  load(): Promise<T>;
  /** The prefetch ahead of any need: never rejects. */
  warm(): Promise<void>;
  /** `then` on arrival, `failed` on a failed fetch. A throw of `setup` or `then` rejects. */
  use(then?: (code: T) => void, failed?: (error: unknown) => void): Promise<void>;
  /** `use` for a caller that runs on each redraw: while one waits, further calls add nothing. */
  once(then?: (code: T) => void, failed?: (error: unknown) => void): Promise<void>;
}

export interface CodeLoaderOptions<M, T> {
  /** Builds on the fetched module, for example mounts it. */
  setup?: (module: M) => T;
  /**
   * WebKit keeps a failed import of an address until the page loads again (#3061), so each try after a failure asks for a new
   * address of the named chunk; the build names the first one in the preload link it adds. Only for a chunk whose failed copy
   * never ran and that imports nothing but first-load code: else shared state gets a second copy.
   */
  webkitChunk?: string;
}

const skip = (): void => {};

export function createCodeLoader<M, T = M>(module: () => Promise<M>, { setup = m => m as unknown as T, webkitChunk }: CodeLoaderOptions<M, T> = {}): CodeLoader<T> {
  let loaded: T | null = null, loading: Promise<T> | null = null, waiting: Promise<void> | null = null, failures = 0, broken = false;
  const fetch = (): Promise<M> => {
    const link = webkitChunk && failures ? document.querySelector<HTMLLinkElement>(`link[rel="modulepreload"][href*="/${webkitChunk}-"]`) : null;
    return link ? import(/* @vite-ignore */ `${link.href}?again=${failures}`) as Promise<M> : module();
  };
  const load = (): Promise<T> => loading ??= fetch().then(
    code => {
      broken = true;   // stays set when `setup` throws
      loaded = setup(code);
      broken = false;
      return loaded;
    },
    (error: unknown) => { loading = null; failures++; throw error; },
  );
  const use: CodeLoader<T>['use'] = (then = skip, failed = skip) => load().then(then, (error: unknown) => {
    if (broken) throw error;
    failed(error);
  });
  return {
    current: () => loaded,
    load,
    warm: () => load().then(skip, skip),
    use,
    // A rejected one is kept: a broken setup is reported once, not on every redraw.
    once: (then, failed) => waiting ??= use(then, failed).then(() => { waiting = null; }),
  };
}

// Code that more than one place asks for.
/** The illustrated courts: the match, the menu scenes and the arena pictures. */
export const arenaCode = createCodeLoader(() => import('../render/arenas'));

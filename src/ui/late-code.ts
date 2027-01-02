/**
 * The one loader for code that comes after the first load: one fetch per loader, shared by every caller; a failed fetch is
 * forgotten, so the next call tries again. Callers pass a function with a literal `import()`, so Vite keeps the chunks.
 */
export interface CodeLoader<T> {
  /** The loaded code, or null before it arrived. */
  current(): T | null;
  /** Fetches the code once; rejects when the fetch fails. */
  load(): Promise<T>;
  /** `load` that never rejects by itself: `then` on arrival, `failed` on failure. Without both it is the idle prefetch. */
  use(then?: (code: T) => void, failed?: (error: unknown) => void): Promise<void>;
}

/**
 * `webkitChunk`: WebKit keeps a failed import of an address until the page loads again (#3061), so each try after a failure asks
 * for a new address of the named chunk; the build names the first one in the preload link it adds. Only for a chunk whose failed
 * copy never ran and that imports nothing but first-load code: else shared state gets a second copy.
 */
export function createCodeLoader<T>(module: () => Promise<T>, webkitChunk?: string): CodeLoader<T> {
  let loaded: T | null = null, loading: Promise<T> | null = null, failures = 0;
  const fetch = (): Promise<T> => {
    const link = webkitChunk && failures ? document.querySelector<HTMLLinkElement>(`link[rel="modulepreload"][href*="/${webkitChunk}-"]`) : null;
    return link ? import(/* @vite-ignore */ `${link.href}?again=${failures}`) as Promise<T> : module();
  };
  const load = (): Promise<T> => loading ??= fetch().then(
    code => loaded = code,
    (error: unknown) => { loading = null; failures++; throw error; },
  );
  return {
    current: () => loaded,
    load,
    use: (then = () => {}, failed = () => {}) => load().then(then, failed),
  };
}

// Code that more than one place asks for.
/** The illustrated courts: the match, the menu scenes and the arena pictures. */
export const arenaCode = createCodeLoader(() => import('../render/arenas'));

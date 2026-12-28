import type { ScreenId } from '../config/screens';
import type { HiddenHost, ScreenDef } from '../ui/router';
import type { LazyPart, ScreenHandle } from '../ui/screens/types';

type Method = (...args: never[]) => unknown;
type IdleKeys<H> = { [K in keyof H]-?: NonNullable<H[K]> extends Method ? (ReturnType<NonNullable<H[K]>> extends void ? never : K) : K }[keyof H];
type ActionKeys<H> = Exclude<keyof H, IdleKeys<H>>;

/**
 * What a screen answers before its module arrived: every value and every method that returns something, except the
 * `el` and `def` the group supplies. Action methods (returning nothing) wait for the module unless listed here too:
 * list one whose call on a closed screen must not load it (a `leave`, a hidden re-render).
 */
export type Idle<H extends ScreenHandle> = Omit<Pick<H, IdleKeys<H>>, 'el' | 'def'> & Partial<Pick<H, ActionKeys<H>>>;

export interface LazyScreen<H extends ScreenHandle> {
  /** Stands in for the screen wherever the wiring keeps its handle: answers from `idle` until mounted, then forwards. */
  readonly handle: H;
  /** Mounts the screen once; a failed load is retried by the next call. */
  load(): Promise<H>;
}

export interface LazyScreensDeps {
  /** The screen on show: an action waiting for its module is dropped when the player moved on meanwhile. */
  visible(): ScreenId | null;
  /** The module did not arrive; `retry` repeats the action that wanted it. `repeated`: a retry failed too. */
  failed(retry: () => void, repeated: boolean): void;
  /** The late screens' texts (#2951) and styles (#3046): part of what a screen waits for, so none ever shows a key or stands unstyled. */
  texts(): Promise<void>;
  /** A screen just mounted, before any waiting action runs on it. */
  mounted(screen: ScreenHandle): void;
}

/** `onOpen`: the code loads on the screen's first open only, never by `warm` or `preload` (the admin screen, #2163). */
export interface LazyScreenOptions { readonly onOpen?: boolean }

export interface LazyScreens {
  /** `module` fetches the screen's code and answers with its mount, called once. */
  screen<H extends ScreenHandle>(def: ScreenDef, module: () => Promise<() => H>, idle: NoInfer<Idle<H>>, options?: LazyScreenOptions): LazyScreen<H>;
  /** Runs `then` at once for a mounted or eager screen, else after its module arrived (same rules as a waiting action). */
  when(id: ScreenId, then: () => void): void;
  /**
   * Code that is not a screen itself (a hidden tab's panel, the news posts): fetched on first use, by `warm` and by `preload`.
   * `arrived` runs once when the module first arrives, whatever fetched it.
   */
  part<T>(module: () => Promise<T>, arrived?: (module: T) => void): LazyPart<T>;
  /** Mounts one screen ahead of its first open; settles without it when the fetch fails, which then waits for that open. */
  ready(id: ScreenId): Promise<void>;
  /** Starts loading the code of every screen not mounted yet, all at once; mounts nothing. A failure waits for `preload` or the first open. */
  warm(): void;
  /** Fetches every screen's code at once, then mounts the screens not mounted yet in declaration order; a failed one is left for its first open. */
  preload(): Promise<void>;
}

/** Router host of a lazy handle (hidden until mounted), else the handle's own element. */
export function screenHost(handle: ScreenHandle): HiddenHost {
  return hosts.get(handle) ?? handle.el;
}
const hosts = new WeakMap<object, HiddenHost>();
/** The tournament overlay is hidden through a host of its own, every other screen through its element. */
const ownHost = (screen: ScreenHandle & { host?: HiddenHost }): HiddenHost => screen.host ?? screen.el;

/**
 * Screens a new visitor does not need for the menu or the first match, fetched when first opened (#1878).
 * Until then the old screen stays on show, so the player never sees a blank card; the newest action wins.
 */
export function createLazyScreens(d: LazyScreensDeps): LazyScreens {
  const loaders = new Map<ScreenId, { load(): Promise<unknown>; warm(): void; ready(): boolean; onOpen: boolean }>();
  /** Screens and parts `warm` and `preload` fetch: every one but the on-open screens. */
  const ahead = () => [...[...loaders.values()].filter(lazy => !lazy.onOpen), ...parts];
  /** Hidden-tab content: no router entry, so not reachable by `when`; `warm` and `preload` fetch it after the screens. */
  const parts: { load(): Promise<unknown>; warm(): void }[] = [];
  let latest = 0;

  /** Runs `then` once `load` settles, unless a newer action came or the visible screen changed while waiting. */
  function after(load: () => Promise<unknown>, then: () => void): void {
    const ticket = ++latest, from = d.visible();
    let tries = 0;
    const attempt = (): void => {
      tries++;
      load().then(() => { if (ticket === latest && d.visible() === from) then(); }, () => { if (ticket === latest) d.failed(attempt, tries > 1); });
    };
    attempt();
  }

  function screen<H extends ScreenHandle>(def: ScreenDef, module: () => Promise<() => H>, idle: Idle<H>, options: LazyScreenOptions = {}): LazyScreen<H> {
    let mounted: H | null = null;
    let loading: Promise<H> | null = null;
    const assigned = new Map<PropertyKey, unknown>();
    const placeholder = document.createElement('section');
    placeholder.hidden = true;
    let warming: Promise<() => H> | null = null;
    const warm = (): Promise<() => H> => warming ??= Promise.all([module(), d.texts()]).then(([mount]) => mount).catch((error: unknown) => { warming = null; throw error; });
    const load = (): Promise<H> => loading ??= warm().then(mount => {
      const h = mount();
      d.mounted(h);
      for (const [key, value] of assigned) Reflect.set(h, key, value);
      mounted = h;
      return h;
    }, (error: unknown) => { loading = null; throw error; });
    const handle = new Proxy({} as H, {
      get(_, key) {
        if (mounted) {
          const value: unknown = Reflect.get(mounted, key);
          return typeof value === 'function' ? (value as Method).bind(mounted) : value;
        }
        if (key === 'def') return def;
        if (key === 'el') return placeholder;
        if (assigned.has(key)) return assigned.get(key);
        if (key in idle) return (idle as Record<PropertyKey, unknown>)[key];
        if (key === 'render') return () => {};
        if (typeof key === 'symbol' || key === 'then') return undefined;
        return (...args: unknown[]) => { after(load, () => { (Reflect.get(mounted!, key) as (...a: unknown[]) => void).apply(mounted, args); }); };
      },
      set(_, key, value) {
        if (mounted) return Reflect.set(mounted, key, value);
        assigned.set(key, value);
        return true;
      },
    });
    hosts.set(handle, {
      get hidden() { return mounted ? ownHost(mounted).hidden : true; },
      set hidden(value) { if (mounted) ownHost(mounted).hidden = value; },
    });
    loaders.set(def.id, { load, warm: () => { if (!mounted) warm().catch(() => undefined); }, ready: () => mounted !== null, onOpen: options.onOpen === true });
    return { handle, load };
  }

  return {
    screen,
    part<T>(module: () => Promise<T>, onArrive?: (module: T) => void): LazyPart<T> {
      let arrived: { module: T } | null = null;
      let loading: Promise<T> | null = null;
      const load = (): Promise<T> => loading ??= module().then(m => { arrived = { module: m }; onArrive?.(m); return m; }, (error: unknown) => { loading = null; throw error; });
      parts.push({ load, warm: () => { load().catch(() => undefined); } });
      return {
        ready: () => arrived?.module ?? null,
        use(then) {
          if (arrived) then(arrived.module);
          else after(load, () => { then(arrived!.module); });
        },
      };
    },
    when(id, then) {
      const lazy = loaders.get(id);
      if (!lazy || lazy.ready()) then();
      else after(lazy.load, then);
    },
    async ready(id) { await loaders.get(id)?.load().catch(() => undefined); },
    warm() {
      for (const lazy of ahead()) lazy.warm();
    },
    async preload() {
      const all = ahead();
      for (const lazy of all) lazy.warm();
      for (const lazy of all) await lazy.load().catch(() => undefined);
    },
  };
}

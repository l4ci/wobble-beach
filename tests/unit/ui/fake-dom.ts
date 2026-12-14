import { vi } from 'vitest';

/** The one DOM double for unit tests (node has no DOM): ui, render and fx tests replace `document` only through here. */

/** Stub the global `document` with the given members and return them. Tests keep their own element fakes and pass only what the code under test reads. */
export function stubDocument<T extends object>(doc: T): T {
  vi.stubGlobal('document', doc);
  return doc;
}

/** Minimal id-keyed DOM double for mount tests: nodes exist once their id appears in inserted markup (or on first lookup). */
export function fakeDom() {
  type Fire = (event: string, ev?: unknown) => void;
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners = new Map<string, (ev?: unknown) => void>();
    const classes = new Set<string>();
    const self = {
      hidden: false, textContent: '', innerHTML: '', value: '', title: '', className: '', onclick: null as null | (() => void),
      style: { setProperty(name: string, value: string) { (this as Record<string, unknown>)[name] = value; } } as Record<string, string> & { setProperty(name: string, value: string): void },
      dataset: {} as Record<string, string>,
      classList: {
        toggle: (c: string, on?: boolean) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); },
        contains: (c: string) => classes.has(c), add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); },
      },
      setAttribute() {}, removeAttribute() {}, focus() {}, select() {}, disabled: false,
      addEventListener: (event: string, handler: (ev?: unknown) => void) => { listeners.set(event, handler); },
      fire: ((event: string, ev?: unknown) => listeners.get(event)?.(ev)) as Fire,
      querySelector: (selector: string) => selector.startsWith('#') ? get(selector.slice(1)) : null,
      querySelectorAll: () => [] as never[],
      insertAdjacentHTML: (_position: string, html: string) => { for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); },
    };
    return self;
  }
  function get(id: string) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  stubDocument({ getElementById: get, querySelector: () => null, createElement: node, documentElement: get(':root') });
  return { get, root: node() as unknown as HTMLElement };
}

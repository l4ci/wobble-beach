import { vi } from 'vitest';

type Listener = (e?: Record<string, unknown>) => void;
export interface StubNode {
  hidden: boolean; disabled: boolean; textContent: string; innerHTML: string; title: string; value: string;
  style: Record<string, string>; dataset: Record<string, string>; classList: { toggle(): void; add(): void; remove(): void };
  addEventListener(name: string, fn: Listener): void; fire(name: string, e?: Record<string, unknown>): void;
}

/** Minimal id-keyed DOM for screen tests: `insertAdjacentHTML` registers every `id="…"` as a node. Undo with `vi.unstubAllGlobals()`. */
export function stubDom() {
  const nodes = new Map<string, StubNode>();
  const inserted: string[] = [];
  function node(): StubNode {
    const listeners = new Map<string, Listener>();
    return { hidden: true, disabled: false, textContent: '', innerHTML: '', title: '', value: '', style: {}, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} },
      addEventListener: (name, fn) => { listeners.set(name, fn); }, fire: (name, e) => listeners.get(name)?.(e),
      ...({ append() {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, querySelectorAll: () => [], querySelector: () => null,
        insertAdjacentHTML(_where: string, html: string) { inserted.push(html); for (const m of html.matchAll(/id="([^"]+)"/g)) get(m[1]); } } as object) };
  }
  function get(id: string): StubNode { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; }
  vi.stubGlobal('document', { createElement: node, getElementById: get, querySelector: () => null });
  return { get, nodes, inserted, root: node() as unknown as HTMLElement };
}

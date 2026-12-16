import { vi } from 'vitest';

/** The one DOM double for unit tests (node has no DOM): ui, render and fx tests replace `document` only through here. */

/** Stub the global `document` with the given members and return them. Tests that need neither double below pass only what the code under test reads. */
export function stubDocument<T extends object>(doc: T): T {
  vi.stubGlobal('document', doc);
  return doc;
}

/** A handler of any event shape: `fire` passes the event the test gives. */
type Handler = (ev: never) => void;

export interface FakeDomOptions<X extends object> {
  /** Starting `hidden` of every node (default `false`). */
  hidden?: boolean;
  /** Keep every listener per event. Default: the last one wins, as in the copies this replaced. */
  listenerList?: boolean;
  /** Ids of removed controls: looking one up throws, so the test fails instead of getting an invented node. */
  absent?: readonly (string | RegExp)[];
  /** Extra or replaced members per node (getters and `this` work); `id` is undefined for `createElement` and `root`. */
  extend?: (id: string | undefined) => X;
  /** Extra or replaced members of the stubbed `document`. */
  document?: Record<string, unknown>;
}

/**
 * Id-keyed DOM double for mount tests. A node exists once its id appears in inserted markup or on
 * first lookup, except the ids declared `absent`. `html()` returns all markup inserted so far.
 */
// `{}` is the empty extension when a test adds no members.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export function fakeDom<X extends object = {}>(opts: FakeDomOptions<X> = {}) {
  const nodes = new Map<string, ReturnType<typeof node>>();
  let markup = '';
  const isAbsent = (id: string) => (opts.absent ?? []).some(a => typeof a === 'string' ? a === id : a.test(id));
  function node(id?: string) {
    const listeners = new Map<string, Handler[]>();
    const classes = new Set<string>(), attrs = new Map<string, string>();
    const self = {
      id: id ?? '', hidden: opts.hidden ?? false, disabled: false, textContent: '', innerHTML: '', value: '', title: '', className: '',
      onclick: null as null | (() => void),
      style: { setProperty(name: string, value: string) { (this as Record<string, unknown>)[name] = value; }, removeProperty(name: string) { delete (this as Record<string, unknown>)[name]; } } as Record<string, string> & { setProperty(name: string, value: string): void; removeProperty(name: string): void },
      dataset: {} as Record<string, string>,
      classes, attrs,
      classList: {
        toggle: (c: string, on?: boolean) => { if (on ?? !classes.has(c)) classes.add(c); else classes.delete(c); },
        contains: (c: string) => classes.has(c), add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); },
      },
      setAttribute: (k: string, v: string) => { attrs.set(k, String(v)); }, getAttribute: (k: string) => attrs.get(k) ?? null,
      removeAttribute: (k: string) => { attrs.delete(k); }, hasAttribute: (k: string) => attrs.has(k),
      focus() {}, blur() {}, select() {}, remove() {}, after() {}, append() {}, prepend() {}, replaceChildren() {},
      appendChild<T>(child: T) { return child; },
      contains: () => false, closest: () => null,
      addEventListener: (event: string, handler: Handler) => { listeners.set(event, opts.listenerList ? [...listeners.get(event) ?? [], handler] : [handler]); },
      removeEventListener: (event: string, handler: Handler) => { listeners.set(event, (listeners.get(event) ?? []).filter(h => h !== handler)); },
      fire: (event: string, ev?: unknown) => { for (const handler of listeners.get(event) ?? []) handler(ev as never); },
      click: () => self.fire('click'),
      querySelector: (selector: string) => selector.startsWith('#') ? get(selector.slice(1)) : null,
      querySelectorAll: () => [] as never[],
      insertAdjacentHTML: (_position: string, html: string) => { markup += html; for (const match of html.matchAll(/id="([^"]+)"/g)) get(match[1]); },
    };
    if (opts.extend) Object.defineProperties(self, Object.getOwnPropertyDescriptors(opts.extend(id)));
    return self as typeof self & X;
  }
  function get(id: string) {
    if (isAbsent(id)) throw new Error(`absent element looked up: #${id}`);
    if (!nodes.has(id)) nodes.set(id, node(id));
    return nodes.get(id)!;
  }
  const document = stubDocument({
    getElementById: get, querySelector: () => null, querySelectorAll: () => [] as never[], createElement: () => node(),
    addEventListener() {}, removeEventListener() {}, activeElement: null as unknown, documentElement: get(':root'),
    ...opts.document,
  });
  return { get, has: (id: string) => nodes.has(id), html: () => markup, document, root: node() as unknown as HTMLElement };
}

/** Parent/child element double for screens that build their own subtrees (match and tournament setup, online lobby). */
export class ElementFake {
  children: ElementFake[] = [];
  parentElement: ElementFake | null = null;
  id = ''; value = ''; className = '';
  style: Record<string, string> = {};
  classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  hidden = false;
  disabled = false;
  title = '';
  textContent = '';
  /** The last markup written to `innerHTML`; a write drops the children. */
  html = '';
  listeners = new Map<string, (event?: unknown) => void>();
  set innerHTML(html: string) { this.html = html; this.children = []; }
  get innerHTML() { return this.html; }
  addEventListener(name: string, callback: (event?: unknown) => void) { this.listeners.set(name, callback); }
  click() { if (!this.disabled) this.listeners.get('click')?.(); }
  appendChild(child: ElementFake) { child.parentElement = this; this.children.push(child); return child; }
  prepend(...children: ElementFake[]) { children.forEach(child => child.parentElement = this); this.children.unshift(...children); }
  append(...children: ElementFake[]) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children: ElementFake[]) { this.children = []; this.append(...children); }
  insertAdjacentHTML(_position: string, _html: string) {}
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  after() {}
  querySelectorAll(_selector: string): ElementFake[] { return []; }
  querySelector(selector: string): ElementFake | null { return selector === '.rl' ? new ElementFake() : null; }
  /** Every element below this one, depth first. */
  descendants(): ElementFake[] { return this.children.flatMap(c => [c, ...c.descendants()]); }
}

/**
 * Setup-screen DOM of `ElementFake`s: each id in markup inserted into `root` gets a node inside a row inside a
 * section (the screens read `parentElement`), `ids` exist from the start, and any other lookup finds nothing.
 */
export function elementDom(opts: { ids?: readonly string[]; document?: Record<string, unknown> } = {}) {
  const nodes = new Map((opts.ids ?? ['m-title']).map(id => [id, new ElementFake()]));
  let markup = '';
  const root = Object.assign(new ElementFake(), {
    insertAdjacentHTML(_position: string, html: string) {
      markup += html;
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        const node = new ElementFake(), row = new ElementFake(), section = new ElementFake();
        section.appendChild(row); row.appendChild(node); nodes.set(id, node);
      }
    },
  });
  const document = stubDocument({
    getElementById: (id: string) => nodes.get(id),
    createElement: () => new ElementFake(), createTextNode: () => new ElementFake(),
    querySelectorAll: () => [],
    ...opts.document,
  });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { root: root as unknown as HTMLElement, document, get: (id: string) => nodes.get(id)!, markup: () => markup };
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODE_SELECT_DEF, mountModeSelect } from '../../../src/ui/screens/mode-select';
import { onlineCardModel } from '../../../src/ui/components/online-card';
import { ONLINE_STATUS_DEF } from '../../../src/ui/screens/online-status';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { ScreenRouter } from '../../../src/ui/router';
import type { ScreenId } from '../../../src/config/screens';
import type { UiContext } from '../../../src/ui/context';
import type { OnlineView } from '../../../src/config/online-view';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A small tree DOM: ids, classes, tags, `data-mode`, capture listeners and focus, enough for mode-select, the card and keyboard-nav. */
class Node {
  id = ''; className = ''; hidden = false; disabled = false; title = ''; textContent = '';
  dataset: Record<string, string | undefined> = {};
  style = {}; parent: Node | null = null; children: Node[] = [];
  private listeners: { type: string; fn: (e: unknown) => void; capture: boolean }[] = [];
  constructor(readonly tagName: string, private readonly doc: FakeDoc) {}
  get classList() {
    const set = new Set(this.className.split(' ').filter(Boolean));
    return { contains: (c: string) => set.has(c), toggle: (c: string, on?: boolean) => { if (on ?? !set.has(c)) set.add(c); else set.delete(c); this.className = [...set].join(' '); }, add: (c: string) => { set.add(c); this.className = [...set].join(' '); }, remove: (c: string) => { set.delete(c); this.className = [...set].join(' '); } };
  }
  set innerHTML(html: string) { this.parse(html); }
  insertAdjacentHTML(_where: string, html: string) { this.parse(html); }
  /** Every tag becomes a child of the innermost open element; self-closing tags open nothing. The markup here has no void tags. */
  private parse(html: string) {
    const stack: Node[] = [this];
    for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/g)) {
      if (m[1]) { stack.pop(); continue; }
      const node = this.doc.createElement(m[2].toUpperCase());
      const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(m[3])?.[1];
      node.id = attr('id') ?? ''; node.className = attr('class') ?? '';
      if (attr('data-mode')) node.dataset.mode = attr('data-mode');
      if (/\shidden(\s|$)/.test(m[3])) node.hidden = true;
      stack[stack.length - 1].append(node);
      if (!m[3].trim().endsWith('/')) stack.push(node);
    }
  }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); this.doc.index(n); } }
  prepend(n: Node) { this.append(n); }
  private all(): Node[] { return this.children.flatMap(c => [c, ...c.all()]); }
  private matches(sel: string): boolean {
    return sel.split(',').map(s => s.trim()).some(s => {
      const m = /^([a-z]*)(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[data-mode="(\w+)"\])?$/.exec(s);
      if (!m) return false;
      return (!m[1] || this.tagName === m[1].toUpperCase()) && (!m[2] || this.id === m[2])
        && m[3].split('.').filter(Boolean).every(c => this.classList.contains(c)) && (!m[4] || this.dataset.mode === m[4]);
    });
  }
  querySelectorAll(sel: string): Node[] { return this.all().filter(n => n.matches(sel)); }
  querySelector(sel: string): Node | null { return this.querySelectorAll(sel)[0] ?? null; }
  closest(sel: string): Node | null {
    for (let n: Node | null = this; n; n = n.parent) if (sel === '[hidden], [inert]' ? n.hidden : n.matches(sel)) return n;
    return null;
  }
  contains(n: unknown): boolean { return n === this || this.all().includes(n as Node); }
  addEventListener(type: string, fn: (e: unknown) => void, capture = false) { this.listeners.push({ type, fn, capture }); }
  click() {
    const path: Node[] = []; for (let n: Node | null = this; n; n = n.parent) path.push(n);
    for (const n of [...path].reverse()) for (const l of n.listeners) if (l.type === 'click' && l.capture) l.fn({ target: this });
    for (const n of path) for (const l of n.listeners) if (l.type === 'click' && !l.capture) l.fn({ target: this });
  }
  focus() { if (!this.closest('[hidden], [inert]')) this.doc.activeElement = this; }
  setAttribute() {} removeAttribute() {} getAttribute() { return null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 44, bottom: 44, width: 44, height: 44 }; }
  scrollIntoView() {}
}
class FakeDoc {
  activeElement: Node | null = null;
  private ids = new Map<string, Node>();
  createElement = (tag: string) => new Node(tag.toUpperCase(), this);
  index(n: Node) { if (n.id) this.ids.set(n.id, n); for (const c of n.children) this.index(c); }
  getElementById = (id: string) => this.ids.get(id) ?? null;
}

function setup() {
  const doc = new FakeDoc();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  const menu = doc.createElement('div'); menu.id = 'menu'; doc.index(menu);
  const status = doc.createElement('div'); status.id = 'm-online-status'; status.hidden = true;
  status.innerHTML = '<button id="os-back"></button>'; menu.append(status);
  menu.insertAdjacentHTML('beforeend', '<div id="m-online" hidden></div>');
  const router = new ScreenRouter();
  const quick = vi.fn(), statusRender = vi.fn(), openFrom = vi.fn();
  const env = { coarseOnly: false, shortSide: 800, gamepads: 0 };
  const ctx = {
    session: { mode: 'bot', tour: { players: [] } }, query: { online: {} }, router, deviceEnv: () => env,
    actions: { applyModeDefaults: vi.fn(), saveSettings: vi.fn(), online: { quick } },
    screens: { matchSetup: { render: vi.fn() }, onlineLobby: { render: vi.fn() }, tournamentSetup: { render: vi.fn() }, onlineStatus: { render: statusRender, openFrom } },
  } as unknown as UiContext;
  const modes = mountModeSelect(menu as unknown as HTMLElement, ctx);
  router.register(MODE_SELECT_DEF, modes.el);
  router.register(ONLINE_STATUS_DEF, status);
  router.show('m-sub');
  const menuEl = { classList: { contains: () => false, add() {}, remove() {} } } as unknown as HTMLElement;
  const keyboard = createMenuKeyboard(menuEl, router);
  /** What the app does when Back pops the history entry of the search: the route `/play` shows `m-sub` and renders it. */
  const popTo = (id: ScreenId) => { router.show(id); modes.render(); };
  const $ = (id: string) => doc.getElementById(id)!;
  const enter = () => keyboard.menuKey({ code: 'Enter', preventDefault() {} } as KeyboardEvent);
  return { doc, $, modes, router, keyboard, quick, statusRender, openFrom, popTo, enter };
}

describe('online card model', () => {
  it('shows Quick-Match and Freund einladen, both enabled, in the default state', () => {
    expect(onlineCardModel({} as OnlineView, null, 'ok')).toEqual({
      state: 'default', quick: { shown: true, disabled: false }, friend: { shown: true, disabled: false },
    });
  });
});

describe('online card: Quick-Match and cancel (#1426)', () => {
  it('starts the search from the card and records the play screen as its origin', () => {
    const t = setup();
    t.$('oc-quick').click();
    expect(t.quick).toHaveBeenCalledTimes(1);
    expect(t.openFrom).toHaveBeenCalledWith('play');
    expect(t.router.visible()).toBe('m-online-status');
    expect(t.statusRender).toHaveBeenCalled();
  });

  it('Enter on Cancel returns to m-sub with the focus on #oc-quick, after the delayed Enter refocus', () => {
    vi.useFakeTimers();
    const t = setup();
    t.keyboard.noteInput('other');
    t.$('oc-quick').click();
    t.$('os-back').focus();
    t.enter();           // keyboard-nav schedules its 30 ms refocus; the native click pops the history entry
    t.popTo('m-sub');
    vi.advanceTimersByTime(30);
    expect(t.doc.activeElement?.id, "expected '#oc-quick' to be the active element").toBe('oc-quick');
  });

  it('a touch cancel also lands on #oc-quick; the target is one-shot and the next return falls back to the first tile', () => {
    vi.useFakeTimers();
    const t = setup();
    t.$('oc-quick').click();
    t.popTo('m-sub');
    expect(t.doc.activeElement?.id, "expected '#oc-quick' to be the active element").toBe('oc-quick');
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.id).toBe('oc-quick');
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.dataset.mode).toBe('bot');
  });

  it('a later click on the play screen drops a pending return target', () => {
    const t = setup();
    t.modes.returnFocus('oc-quick');
    t.$('oc-friend').click();
    expect(MODE_SELECT_DEF.primary instanceof Function && MODE_SELECT_DEF.primary(t.modes.el)?.dataset.mode).toBe('bot');
  });
});

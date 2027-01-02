import { vi } from 'vitest';
import { MATCH_SETUP_DEF, TEAM_DEF, TOURNAMENT_SETUP_DEF } from '../../../src/ui/screens/defs';
import { MAIN_MENU_DEF } from '../../../src/ui/screens/main-menu';
import { MODE_SELECT_DEF, mountModeSelect } from '../../../src/ui/screens/mode-select';
import { ONLINE_STATUS_DEF } from '../../../src/ui/screens/online-status';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { ScreenRouter } from '../../../src/ui/router';
import type { ScreenId } from '../../../src/config/screens';
import type { AccountView } from '../../../src/ui/contracts/account';
import type { OnlineReach } from '../../../src/config/online-view';
import type { LeaderboardReply } from '@wobble/shared/protocol';
import { stubDocument } from './fake-dom';
import { DEFAULT_SKIN_REF } from '../../../src/render/skins/registry';
import type { OnlineConnPhase } from '../../../src/config/online-view';
import { fakePorts } from './fake-ports';
import type { PlayTile } from '../../../src/config/play-tiles';
import type { ModeSelectPorts } from '../../../src/ui/screens/mode-select';

/** A small tree DOM: ids, classes, tags, `data-mode`, capture listeners and focus, enough for mode-select, the card and keyboard-nav. */
export class Node {
  id = ''; className = ''; hidden = false; disabled = false; title = ''; textContent = '';
  dataset: Record<string, string | undefined> = {};
  /** Every other attribute, from the markup or `setAttribute` (role, aria-labelledby, …). */
  private attrs = new Map<string, string>();
  style = {}; parent: Node | null = null; children: Node[] = [];
  private listeners: { type: string; fn: (e: unknown) => void; capture: boolean }[] = [];
  constructor(readonly tagName: string, private readonly doc: FakeDoc) {}
  get parentElement() { return this.parent; }
  get ownerDocument(): FakeDoc { return this.doc; }
  get classList() {
    const set = new Set(this.className.split(' ').filter(Boolean));
    return { contains: (c: string) => set.has(c), toggle: (c: string, on?: boolean) => { if (on ?? !set.has(c)) set.add(c); else set.delete(c); this.className = [...set].join(' '); }, add: (c: string) => { set.add(c); this.className = [...set].join(' '); }, remove: (c: string) => { set.delete(c); this.className = [...set].join(' '); } };
  }
  set innerHTML(html: string) { this.children = []; this.parse(html); }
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
      for (const [, name, value] of m[3].matchAll(/\s([\w-]+)="([^"]*)"/g)) if (name !== 'id' && name !== 'class') node.attrs.set(name, value);
      stack[stack.length - 1].append(node);
      if (!m[3].trim().endsWith('/')) stack.push(node);
    }
  }
  appendChild(n: Node) { this.append(n); return n; }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); this.doc.index(n); } }
  get nextElementSibling(): Node | null { const all = this.parent?.children ?? []; return all[all.indexOf(this) + 1] ?? null; }
  /** Moves the node, as the DOM does; `ref` null: to the end. */
  insertBefore(n: Node, ref: Node | null) {
    if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
    n.parent = this; this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, n); return n;
  }
  prepend(n: Node) { this.append(n); this.children.unshift(this.children.pop()!); }
  private all(): Node[] { return this.children.flatMap(c => [c, ...c.all()]); }
  private matches(sel: string): boolean {
    return sel.split(',').map(s => s.trim()).some(s => {
      const m = /^([a-z]*)(?:#([\w-]+))?((?:\.[\w-]+)*)(?:\[(data-mode|role)="(\w+)"\])?$/.exec(s);
      if (!m) return false;
      return (!m[1] || this.tagName === m[1].toUpperCase()) && (!m[2] || this.id === m[2])
        && m[3].split('.').filter(Boolean).every(c => this.classList.contains(c)) && (!m[4] || (m[4] === 'role' ? this.getAttribute('role') : this.dataset.mode) === m[5]);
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
  /** A pointer goes down on this node, as before every real click. */
  press() { for (let n: Node | null = this; n; n = n.parent) for (const l of n.listeners) if (l.type === 'pointerdown') l.fn({ target: this }); }
  focus() { if (!this.closest('[hidden], [inert]')) this.doc.activeElement = this; }
  setAttribute(name: string, value: string) { this.attrs.set(name, String(value)); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 44, bottom: 44, width: 44, height: 44 }; }
  scrollIntoView() {}
}
export class FakeDoc {
  activeElement: Node | null = null;
  private ids = new Map<string, Node>();
  createElement = (tag: string) => new Node(tag.toUpperCase(), this);
  index(n: Node) { if (n.id) this.ids.set(n.id, n); for (const c of n.children) this.index(c); }
  getElementById = (id: string) => this.ids.get(id) ?? null;
  /** The page's 1-second tickers, run by hand with `tick()`. */
  private intervals: (() => void)[] = [];
  readonly defaultView = { setInterval: (fn: () => void) => this.intervals.push(fn) };
  tick() { for (const fn of this.intervals) fn(); }
  visibilityState: 'visible' | 'hidden' = 'visible';
  private docListeners: { type: string; fn: () => void }[] = [];
  addEventListener(type: string, fn: () => void) { this.docListeners.push({ type, fn }); }
  /** The tab becomes visible or hidden again. */
  setVisibility(state: 'visible' | 'hidden') {
    this.visibilityState = state;
    for (const l of this.docListeners) if (l.type === 'visibilitychange') l.fn();
  }
}

/** The account the play screen sees: `null` stands for no account service at all. */
export type PlayAccount = Pick<AccountView, 'enabled' | 'session'> | null;
export const SIGNED_IN: PlayAccount = { enabled: true, session: { accountId: 'a1', isAdmin: false, csrfToken: 'x' } };
export const SIGNED_OUT: PlayAccount = { enabled: true, session: null };

/** What the card reads of the online view; `ready: false` is an account lookup that has not settled yet. */
export interface PlayOptions { readonly reach?: OnlineReach; readonly connPhase?: OnlineConnPhase; readonly ready?: boolean; readonly weeklyEvent?: boolean; /** A playtest runs; `online`: the server pairs its players, null while its code has not loaded. */ readonly playtest?: { online: boolean | null }; /** Holds the tournament back until its screens are loaded. */ readonly whenTournament?: (then: () => void) => void; /** Holds the match setup back the same way. */ readonly whenMatchSetup?: (then: () => void) => void; /** Leaves the play screen mounted but not shown. */ readonly closed?: boolean; /** The leaderboard reply the card reads for the player's place; absent = the board was never read. */ readonly board?: { readonly me: unknown; readonly modes?: unknown; readonly boardProfileId?: string | null }; readonly eventNow?: () => number; /** What this player played last (#3084). */ readonly last?: PlayTile; /** With the career and the Bonus Run, as in the app. */ readonly career?: boolean; /** The ranked mode played last on this device (#2926). */ readonly lastMode?: 'classic' | 'turbo' }

/** The play screen (`m-sub`) with its Online card in the tree DOM, a router, keyboard-nav and spies on every action the card reaches. */
export function playScreen(account: PlayAccount = SIGNED_IN, opts: PlayOptions = {}) {
  const doc = new FakeDoc();
  stubDocument(doc);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  const menu = doc.createElement('div'); menu.id = 'menu'; doc.index(menu);
  const status = doc.createElement('div'); status.id = 'm-online-status'; status.hidden = true;
  status.innerHTML = '<button id="os-back"></button>'; menu.append(status);
  menu.insertAdjacentHTML('beforeend', '<div id="m-online" hidden></div>');
  const router = new ScreenRouter();
  const openTeam = vi.fn((_from: 'solo' | 'local') => { router.show('m-team'); }), hostTeam = vi.fn(), quick = vi.fn(), ranked = vi.fn(), signIn = vi.fn(), refreshPlace = vi.fn(), openRankedChoice = vi.fn();
  const leaderboard = { reply: (opts.board ? { top: [], asOf: 0, regional: [], me: opts.board.me, activeDays: 30, ...(opts.board.modes ? { mode: 'classic', modes: opts.board.modes } : {}) } : null) as LeaderboardReply | null };
  /** The status board's open entry (tested on its own in online-status-entry.test.ts): here it only shows the board. */
  const open = vi.fn(() => { router.show('m-online-status'); });
  const online = { reach: opts.reach ?? 'ok', conn: { phase: opts.connPhase ?? 'idle' } };
  /** The app's Retry: the flag clears (the browser is online here). */
  const retryReach = vi.fn(() => { online.reach = 'ok'; });
  const openCareer = vi.fn(), openRun = vi.fn();
  /** The running playtest (#3084); a test may take it away. */
  const playtestCalls: string[] = [], openPlaytest = vi.fn();
  const feedback = () => ({ playsOnline: () => opts.playtest?.online !== false, refresh: () => Promise.resolve() });
  const playtest = opts.playtest && {
    load: vi.fn(() => { playtest!.feedback = feedback(); return Promise.resolve(); }), level: () => 2, pickLevel() {},
    startBot: (level: number) => { playtestCalls.push(`bot ${level}`); },
    startTeam: (level: number) => { playtestCalls.push(`team ${level}`); },
    online: { quick: () => { playtestCalls.push('quick'); }, friend: () => { playtestCalls.push('friend'); } },
    feedback: opts.playtest.online === null ? undefined : feedback() as ReturnType<typeof feedback> | undefined,
  };
  const env = { coarseOnly: false, shortSide: 800, gamepads: 0 };
  /** Every render of the screen reads the device once (the 2-player lock), so its calls count renders. */
  const deviceEnv = vi.fn(() => env);
  const ctx = fakePorts<ModeSelectPorts>({
    session: { mode: 'bot', stats: {}, lastPlayedMode: null, ...(opts.last ? { lastPlayTile: opts.last } : {}), tour: { players: [] }, profile: { id: 'p1', color: 'Orange', skin: DEFAULT_SKIN_REF } }, query: { online, ...(opts.career ? { features: { career: true } } : {}) }, router, deviceEnv,
    ...(opts.career ? { career: { open: openCareer }, bonusRun: { open: openRun } } : {}), home: { to: (id: ScreenId) => router.show(id) },
    ...(playtest ? { playtest: playtest as never } : {}),
    actions: { applyModeDefaults: vi.fn(), saveSettings: vi.fn(), openRankedChoice, openPlaytest, openTeam, online: { hostTeam, quick, ranked, retryReach, eventNow: () => Date.UTC(2026, 10, 12, 12) } },
    screens: { matchSetup: { render: vi.fn(), prepare: vi.fn() }, onlineLobby: { render: vi.fn() }, tournamentSetup: { render: vi.fn(), profilePlayer: vi.fn(), addPlayer: vi.fn() }, onlineStatus: { render: vi.fn(), open }, ...(opts.whenTournament ? { whenTournament: opts.whenTournament } : {}), ...(opts.whenMatchSetup ? { whenMatchSetup: opts.whenMatchSetup } : {}) },
    ...(opts.weeklyEvent ? { weeklyEvent: { now: opts.eventNow ?? (() => Date.UTC(2026, 10, 12, 12)) } } : {}),
    cloud: account ? { account: { ready: opts.ready ?? true, view: account, open: signIn }, leaderboard: { view: () => ({ status: 'ready', reply: leaderboard.reply }), refreshPlace, lastMode: () => opts.lastMode ?? null }, board: { view: () => ({ status: 'ready', visibility: 'public', saving: false, countryChangeAt: null, boardProfileId: opts.board?.boardProfileId ?? 'p1' }) } } : null,
  });
  const modes = mountModeSelect(menu as unknown as HTMLElement, ctx);
  router.register(MODE_SELECT_DEF, modes.el);
  const home = doc.createElement('div'); home.id = 'm-step1'; home.hidden = true; doc.index(home);
  router.register(MAIN_MENU_DEF, home as unknown as HTMLElement);
  router.register(ONLINE_STATUS_DEF, status);
  const tournament = doc.createElement('div'); tournament.id = 'm-tour'; tournament.hidden = true; doc.index(tournament);
  router.register(TOURNAMENT_SETUP_DEF, tournament);
  const team = doc.createElement('div'); team.id = 'm-team'; team.hidden = true; doc.index(team);
  router.register(TEAM_DEF, team);
  const matchSetup = doc.createElement('div'); matchSetup.id = 'm-step2'; matchSetup.hidden = true; doc.index(matchSetup);
  router.register(MATCH_SETUP_DEF, matchSetup);
  if (!opts.closed) router.show('m-sub');
  const menuEl = { classList: { contains: () => false, add() {}, remove() {} } } as unknown as HTMLElement;
  const keyboard = createMenuKeyboard(menuEl, router);
  /** What the app does when Back pops a history entry onto `/play`: the route shows `m-sub` and renders it. */
  const popTo = (id: ScreenId) => { router.show(id); modes.render(); };
  const $ = (id: string) => doc.getElementById(id)!;
  const enter = () => keyboard.menuKey({ code: 'Enter', preventDefault() {} } as KeyboardEvent);
  /** The board answers with a new reply, as after a refresh; the app then renders the screen (`LeaderboardDeps.changed`). */
  const setBoard = (me: unknown): void => { leaderboard.reply = { top: [], asOf: 0, regional: [], me, activeDays: 30 } as LeaderboardReply; modes.render(); };
  const endPlaytest = (): void => { (ctx as { playtest?: unknown }).playtest = undefined; };
  return { hostTeam, openTeam, playtest, playtestCalls, openPlaytest, endPlaytest, openCareer, openRun, env, home, session: ctx.session, applyModeDefaults: ctx.actions.applyModeDefaults, tournament, doc, $, modes, router, deviceEnv, keyboard, online, quick, ranked, retryReach, signIn, open, popTo, enter, setBoard, refreshPlace, openRankedChoice };
}

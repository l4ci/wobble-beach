import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { createMenu as CreateMenu, Menu, MenuDeps } from '../../../src/app/menu';

vi.mock('../../../src/ui/components/scroll-fade', () => ({ installScrollFade() {} }));
vi.mock('../../../src/ui/components/text-fit', () => ({ installTextFit() {} }));
vi.mock('../../../src/ui/menu-nav', () => ({ bindOutsideTap() {}, menuBack() {} }));
vi.mock('../../../src/ui/keyboard-nav', () => ({ createMenuKeyboard: () => ({}) }));

/** The parts of an element the menu adapter touches. */
function element(...initial: string[]) {
  const classes = new Set(initial), attributes = new Map<string, string>();
  return {
    title: '', style: {}, addEventListener() {}, querySelector: () => null,
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    classList: {
      add: (name: string) => { classes.add(name); }, remove: (name: string) => { classes.delete(name); },
      contains: (name: string) => classes.has(name),
      toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); },
    },
  };
}

const nodes: Record<string, ReturnType<typeof element>> = { menu: element(), menubtn: element(), help: element() };
let createMenu: typeof CreateMenu;
beforeAll(async () => {
  vi.stubGlobal('document', { addEventListener() {}, getElementById: (id: string) => nodes[id] ?? null });
  ({ createMenu } = await import('../../../src/app/menu'));
});

const match = { phase: 'menu' }, session: { attract: object | null } = { attract: null };
let menu: Menu;
const shows = (name: string) => nodes.menubtn.classList.contains(name);
beforeEach(() => {
  match.phase = 'menu'; session.attract = null;
  menu = createMenu({ core: { host: { app: {}, S: session, match }, profiles: {} }, router: { visible: () => null } } as unknown as MenuDeps);
  menu.closeMenu();
});

it('keeps the icon from the last point until the player leaves the result', () => {
  match.phase = 'play'; menu.syncButton();
  expect(shows('in-match')).toBe(true);
  match.phase = 'over'; menu.syncButton();
  expect(shows('in-match')).toBe(true);
  expect(shows('is-close')).toBe(false);
  expect(shows('hidden')).toBe(false);
  match.phase = 'menu'; menu.syncButton();
  expect(shows('in-match')).toBe(false);
});

it('marks the result apart from the live match, so toasts and the help line keep their size there', () => {
  for (const [phase, atResult] of [['play', false], ['paused', false], ['over', true], ['menu', false]] as const) {
    match.phase = phase; menu.syncButton();
    expect(shows('at-result'), phase).toBe(atResult);
  }
});

it('has the icon again after a pause over the result', () => {
  match.phase = 'paused'; menu.showContainer();
  expect(shows('is-close')).toBe(true);
  match.phase = 'over'; menu.closeMenu();
  expect(shows('in-match')).toBe(true);
  expect(shows('is-close')).toBe(false);
});

it.each(['menu', 'tourney'])('has no icon in the phase %s', phase => {
  match.phase = phase; menu.syncButton();
  expect(shows('in-match')).toBe(false);
});

it.each(['play', 'over'])('has no icon in the attract match behind onboarding (%s)', phase => {
  session.attract = {}; match.phase = phase; menu.syncButton();
  expect(shows('in-match')).toBe(false);
});

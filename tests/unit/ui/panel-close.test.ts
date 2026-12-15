import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubDocument } from './fake-dom';

vi.mock('../../../src/audio/ui-sounds', () => ({ uiSound: vi.fn() }));
const { withPanelClose } = await import('../../../src/ui/panel-close');

/** Style double: plain properties plus the custom-property calls the close makes. */
const style = () => ({ setProperty() {}, removeProperty() {} });

/** A card panel double (#cardwrap) with one card that a change opens or closes; its close animation keeps running until ended. */
function fakePanel() {
  const classes = new Set<string>();
  const card = { id: 'm-sub', open: true, style: style() };
  const panel = {
    offsetLeft: 100, offsetTop: 50, offsetWidth: 400, offsetHeight: 300, inert: false,
    style: style(), dataset: {} as Record<string, string>,
    classList: { add: (c: string) => { classes.add(c); }, remove: (c: string) => { classes.delete(c); }, contains: (c: string) => classes.has(c) },
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {},
    getAnimations: () => [{}],
    querySelector: () => card.open ? card : null,
    closing: () => classes.has('is-closing'),
  };
  return { panel, card };
}

let nodes: Record<string, unknown>;
beforeEach(() => {
  const menu = { classList: { contains: () => false }, querySelector: () => null, style: style(), addEventListener() {}, removeEventListener() {} };
  nodes = { menu, 'm-title': { textContent: 'Play' } };
  stubDocument({ getElementById: (id: string) => nodes[id] ?? null, getAnimations: () => [] });
  vi.stubGlobal('getComputedStyle', () => ({ opacity: '1', translate: 'none', scale: 'none', display: 'block', content: 'none', backgroundColor: 'rgba(0, 0, 0, 0.5)', getPropertyValue: () => '' }));
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('window', { setTimeout: () => 1 });
});
afterEach(() => vi.unstubAllGlobals());

describe('withPanelClose: each card panel owns its close (#2221 AC-2)', () => {
  it('a card opening on the same panel ends the close still playing there', () => {
    const { panel, card } = fakePanel();
    nodes.cardwrap = panel;
    withPanelClose(() => { card.open = false; });
    expect(panel.closing()).toBe(true);
    withPanelClose(() => { card.open = true; });
    expect(panel.closing()).toBe(false);
  });

  it('a card opening on another panel leaves the first panel\'s close playing', () => {
    const first = fakePanel(), second = fakePanel();
    nodes.cardwrap = first.panel;
    withPanelClose(() => { first.card.open = false; });
    expect(first.panel.closing()).toBe(true);
    second.card.open = false;
    nodes.cardwrap = second.panel;
    withPanelClose(() => { second.card.open = true; });
    expect(first.panel.closing()).toBe(true);
  });
});

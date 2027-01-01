import { describe, expect, it } from 'vitest';
import { screenDef } from '../../../src/ui/screens/defs';

describe('canonical screen definitions', () => {
  it('reuses Back for primary focus and preserves distinct primary controls', () => {
    expect(screenDef('m-quests-screen')).toEqual({ id: 'm-quests-screen', group: 'menu', primary: 'quest-close' });
    expect(screenDef('m-replay-viewer')).toEqual({ id: 'm-replay-viewer', group: 'menu', primary: 'replay-toggle' });
    expect(screenDef('m-me')).toEqual({ id: 'm-me', group: 'menu', primary: 'me-edit' });
    expect(screenDef('online-pause')).toEqual({ id: 'online-pause', group: 'overlay' });
  });

  it('consumes Play return focus once, then selects the yellow tile, else the first enabled visible one', () => {
    const plain = { classList: { contains: () => false } }, opener = {}, enabled = { ...plain }, hidden = { hidden: true }, disabled = { disabled: true };
    const root = {
      dataset: { returnFocus: 'mode-online' },
      querySelector: (selector: string) => selector === '#mode-online' ? opener : null,
      querySelectorAll: () => [hidden, disabled, enabled],
    } as unknown as HTMLElement;
    const primary = screenDef('m-sub').primary;
    expect(typeof primary).toBe('function');
    if (typeof primary !== 'function') throw new Error('Play must resolve its primary control');
    expect(primary(root)).toBe(opener);
    expect(root.dataset.returnFocus).toBeUndefined();
    expect(primary(root)).toBe(enabled);
    const yellow = { classList: { contains: (name: string) => name === 'on' } };
    expect(primary({ ...root, dataset: {}, querySelectorAll: () => [hidden, enabled, yellow] } as unknown as HTMLElement)).toBe(yellow);
  });

  // #3257: "Create room" is hidden on the "Enter code" tab, so it cannot be the main button there.
  it('resolves the main button of the open lobby tab', () => {
    const primary = screenDef('m-online').primary;
    if (typeof primary !== 'function') throw new Error('The lobby must resolve its primary control');
    const at = (...shown: string[]) => primary({ querySelector: (q: string) => (shown.includes(q) ? q : null) } as unknown as HTMLElement);
    const create = '#ol-go:not([hidden]) #ol-create', join = '#ol-join:not(:disabled)', code = '#ol-code';
    expect(at(create, join, code)).toBe(create);
    expect(at(join, code)).toBe(join);
    expect(at(code)).toBe(code);
  });
  it('focuses the next career match, with Back as the fallback', () => {
    const next = {}, back = {};
    let hasNext = true;
    const root = {
      querySelector: (selector: string) => selector === '#career-back' ? back : selector === '[data-state="next"] button[data-career]' && hasNext ? next : null,
    } as unknown as HTMLElement;
    const primary = screenDef('m-career').primary;
    expect(typeof primary).toBe('function');
    if (typeof primary !== 'function') throw new Error('Career must resolve its primary control');
    expect(primary(root)).toBe(next);
    hasNext = false;
    expect(primary(root)).toBe(back);
  });
});

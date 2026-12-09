import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountRotateHint } from '../../../src/ui/components/rotate-hint';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const d = fakeDom();
  const hint = mountRotateHint(d.root);
  const close = d.get('rotate-hint-close');
  return { hint, el: d.get('rotate-hint'), close };
}

describe('rotate hint (#2164)', () => {
  it('mounts hidden as #rotate-hint', () => {
    const { hint, el } = setup();
    expect(hint.el).toBe(el);
    expect(el.hidden).toBe(true);
  });

  it('shows in a match on a phone in portrait', () => {
    const { hint, el } = setup();
    hint.update(true, true);
    expect(el.hidden).toBe(false);
  });

  it.each([
    ['outside a match', false, true],
    ['in landscape or not on a phone', true, false],
    ['outside a match in landscape', false, false],
  ])('stays hidden %s', (_name, inMatch, portraitPhone) => {
    const { hint, el } = setup();
    hint.update(inMatch, portraitPhone);
    expect(el.hidden).toBe(true);
  });

  it('hides when the match leaves the screen and shows again when it comes back', () => {
    const { hint, el } = setup();
    hint.update(true, true);
    hint.update(false, true);
    expect(el.hidden).toBe(true);
    hint.update(true, true);
    expect(el.hidden).toBe(false);
  });

  it('hides on close and never returns in the session', () => {
    const { hint, el, close } = setup();
    hint.update(true, true);
    close.fire('click');
    expect(el.hidden).toBe(true);
    hint.update(false, true);
    hint.update(true, true);
    expect(el.hidden).toBe(true);
  });

  it('retires when the player rotates to landscape while it shows', () => {
    const { hint, el } = setup();
    hint.update(true, true);
    hint.update(true, false);
    expect(el.hidden).toBe(true);
    hint.update(true, true);
    expect(el.hidden).toBe(true);
  });

  it('does not retire on landscape while it never showed', () => {
    const { hint, el } = setup();
    hint.update(true, false);
    hint.update(false, true);
    hint.update(true, true);
    expect(el.hidden).toBe(false);
  });

  it('writes the DOM only on change', () => {
    const { hint, el } = setup();
    hint.update(true, true);
    let writes = 0;
    let hidden = el.hidden;
    Object.defineProperty(el, 'hidden', { get: () => hidden, set: (v: boolean) => { writes++; hidden = v; } });
    for (let tick = 0; tick < 5; tick++) hint.update(true, true);
    expect(writes).toBe(0);
  });
});

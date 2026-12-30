import { describe, expect, it, vi } from 'vitest';
import { createHomeReturn, ScreenRouter } from '../../../src/ui/router';

const fake = () => ({ hidden: true });

function build() {
  const r = new ScreenRouter();
  const el = { a: fake(), b: fake(), c: fake(), o: fake() };
  r.register({ id: 'm-step1', group: 'menu', primary: 'a-go' }, el.a);
  r.register({ id: 'm-sub', group: 'menu' }, el.b);
  r.register({ id: 'm-step2', group: 'menu' }, el.c);
  r.register({ id: 'tour', group: 'overlay' }, el.o);
  return { r, el };
}

describe('ScreenRouter', () => {
  it('show hides siblings in same group only', () => {
    const { r, el } = build();
    el.a.hidden = false; el.o.hidden = false;
    r.show('m-sub');
    expect([el.a.hidden, el.b.hidden, el.c.hidden]).toEqual([true, false, true]);
    expect(el.o.hidden).toBe(false);
  });

  it('visible returns the first non-hidden in registration order', () => {
    const { r, el } = build();
    expect(r.visible()).toBeNull();
    el.c.hidden = false; el.b.hidden = false;
    expect(r.visible()).toBe('m-sub');
    el.a.hidden = false;
    expect(r.visible()).toBe('m-step1');
  });

  it('visible honours registration precedence across groups (overlay registered first wins)', () => {
    const r = new ScreenRouter();
    // adapter mapping to a class flag, like #tour
    const cls = new Set<string>(['hidden']);
    const tour = { get hidden() { return cls.has('hidden'); }, set hidden(v: boolean) { if (v) cls.add('hidden'); else cls.delete('hidden'); } };
    const panel = fake();
    r.register({ id: 'tour', group: 'overlay' }, tour);
    r.register({ id: 'm-step1', group: 'menu' }, panel);
    panel.hidden = false; tour.hidden = false;
    expect(r.visible()).toBe('tour');
    r.hide('tour');
    expect(cls.has('hidden')).toBe(true);
    expect(r.visible()).toBe('m-step1');
  });

  it('hideAll(group) hides only that group, hideAll() hides everything', () => {
    const { r, el } = build();
    el.a.hidden = false; el.o.hidden = false;
    r.hideAll('menu');
    expect(el.a.hidden).toBe(true);
    expect(el.o.hidden).toBe(false);
    r.hideAll();
    expect(el.o.hidden).toBe(true);
  });

  it('primaryOf returns the registered primary or null', () => {
    const { r } = build();
    expect(r.primaryOf('m-step1')).toBe('a-go');
    expect(r.primaryOf('m-sub')).toBeNull();
  });

  it('runs show, hide and hideAll inside the transition wrapper, which sees the state before the change', () => {
    const { r, el } = build();
    const seen: string[] = [];
    r.transition = change => { seen.push(`before:${r.visible()}`); change(); seen.push(`after:${r.visible()}`); };
    r.show('m-sub');
    r.hide('m-sub');
    el.a.hidden = false;
    r.hideAll();
    expect(seen).toEqual(['before:null', 'after:m-sub', 'before:m-sub', 'after:null', 'before:m-step1', 'after:null']);
  });

  it('changes screens without a wrapper', () => {
    const { r, el } = build();
    r.show('m-sub');
    expect(el.b.hidden).toBe(false);
  });

  describe('a screen that stands on another one (#3084)', () => {
    const over = () => {
      const r = new ScreenRouter(), home = fake(), panel = fake(), card = fake();
      r.register({ id: 'm-step1', group: 'menu' }, home);   // registered first: the screen on top still wins
      r.register({ id: 'm-sub', group: 'menu', over: 'm-step1' }, panel);
      r.register({ id: 'm-step2', group: 'menu' }, card);
      return { r, shown: () => [home, panel, card].map(h => !h.hidden) };
    };
    it('keeps the screen below in view and is the visible one', () => {
      const { r, shown } = over();
      r.show('m-step1'); r.show('m-sub');
      expect(shown()).toEqual([true, true, false]);
      expect(r.visible()).toBe('m-sub');
    });
    it('brings the screen below back from a card, and an address opens both', () => {
      const { r, shown } = over();
      r.show('m-step2'); expect(shown()).toEqual([false, false, true]);
      r.show('m-sub');
      expect(shown()).toEqual([true, true, false]);
      expect(r.visible()).toBe('m-sub');
    });
    it('goes when the screen below is shown alone', () => {
      const { r, shown } = over();
      r.show('m-sub'); r.show('m-step1');
      expect(shown()).toEqual([true, false, false]);
      expect(r.visible()).toBe('m-step1');
    });
    it('a Back onto the screen below does not let it enter a second time', () => {
      const { r } = over(), replay = vi.fn();
      const home = createHomeReturn({ router: r, render() {}, setTitle() {}, replay });
      r.show('m-sub'); home.to('m-step1');
      expect(replay).not.toHaveBeenCalled();
      r.show('m-step2'); home.to('m-step1');
      expect(replay).toHaveBeenCalledExactlyOnceWith('m-step1');
    });
  });
});
